import { afterAll, beforeAll, describe, expect, it, spyOn } from "bun:test";
import { randomUUID } from "node:crypto";

import { asc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as Xlsx from "xlsx";

import type { AuthSession } from "@/lib/auth/shared";
import * as schema from "@/lib/db/schema";
import {
	importInstallationCableBaseFromFormData,
	importInstallationWorkbookFromFormData,
} from "@/lib/installation/import.server";
import { importInstallationProgressFromFormData } from "@/lib/installation/progress-import.server";
import {
	getActiveInstallationBoardData,
	getActiveInstallationImportSnapshot,
} from "@/lib/installation/queries.server";
import * as uploads from "@/lib/uploads.server";

const testUrl = process.env.APP_TEST_DATABASE_URL;

function workbookFile(name: string, rows: string[][]) {
	const workbook = Xlsx.utils.book_new();
	Xlsx.utils.book_append_sheet(workbook, Xlsx.utils.aoa_to_sheet(rows), "Лист1");
	const data = Xlsx.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
	return new File([data], name, {
		type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	});
}

describe.skipIf(!testUrl)("installation workbook intake with PostgreSQL", () => {
	let client: ReturnType<typeof postgres>;
	let db: ReturnType<typeof drizzle<typeof schema>>;
	let archive: ReturnType<typeof spyOn<typeof uploads, "archiveUpload">>;
	const editor: AuthSession = {
		id: randomUUID(),
		login: "installation-editor",
		role: "super-admin",
		department: "skm",
	};

	beforeAll(async () => {
		if (!testUrl || testUrl === process.env.DATABASE_URL || !/test/i.test(new URL(testUrl).pathname))
			throw new Error("Use a separate disposable test database.");

		client = postgres(testUrl, { prepare: false, onnotice: () => undefined });
		db = drizzle(client, { schema });
		globalThis.__spiderViewerDb__ = db;
		archive = spyOn(uploads, "archiveUpload").mockResolvedValue(null);
		await db.execute(sql`truncate table users cascade`);
		await db.insert(schema.users).values({ ...editor, passwordHash: "unused" });
	});

	afterAll(async () => {
		archive?.mockRestore();
		globalThis.__spiderViewerDb__ = undefined;
		await client?.end();
	});

	it("applies both supplemental workbooks on first import and keeps the snapshot on bad input", async () => {
		const primary = workbookFile("cards.xlsx", [
			["Группа KKS", "KKS"],
			["ИК", "1HX98K176"],
			["ИК", "1HX98K177"],
			["ИК", "1HX98K178"],
			["ИК", "1HX98K179"],
		]);
		const initial = new FormData();
		initial.set("file", primary);
		initial.set(
			"baseFile",
			workbookFile("base.xlsx", [
				["Монтажная марка", "Проложено"],
				["1HX98K176", "17"],
			])
		);
		initial.append("progressFiles", workbookFile("progress.xlsx", [["1HX98K177"], ["1HX98K199"]]));
		initial.set("importComment", "  Первая смена  ");
		const imported = await importInstallationWorkbookFromFormData(initial, editor);
		expect(imported.baseDoneCount).toBe(1);
		expect(archive.mock.calls.map((call) => call[2])).toEqual([
			"installation",
			"installation-base",
			"installation-progress",
		]);

		const items = () =>
			db
				.select({
					name: schema.installationKksItems.name,
					isDone: schema.installationKksItems.isDone,
					inBase: schema.installationKksItems.matchedInCableBase,
				})
				.from(schema.installationKksItems)
				.where(eq(schema.installationKksItems.snapshotId, imported.snapshotId))
				.orderBy(asc(schema.installationKksItems.name));

		expect(await items()).toEqual([
			{ name: "1HX98K176", isDone: true, inBase: true },
			{ name: "1HX98K177", isDone: true, inBase: false },
			{ name: "1HX98K178", isDone: false, inBase: false },
			{ name: "1HX98K179", isDone: false, inBase: false },
		]);

		const invalid = new FormData();
		invalid.set("file", primary);
		invalid.append("progressFiles", workbookFile("invalid.xlsx", [["Без кабелей"]]));
		await expect(importInstallationWorkbookFromFormData(invalid, editor)).rejects.toThrow("invalid.xlsx");
		expect(
			await db
				.select({ id: schema.installationSnapshots.id })
				.from(schema.installationSnapshots)
				.where(eq(schema.installationSnapshots.isActive, true))
		).toEqual([{ id: imported.snapshotId }]);

		const base = new FormData();
		base.set(
			"file",
			workbookFile("another-base.xlsx", [
				["Монтажная марка", "Проложено"],
				["1HX98K178", "9"],
			])
		);
		expect((await importInstallationCableBaseFromFormData(base, editor)).changedCableCount).toBe(1);
		const progress = new FormData();
		progress.append("files", workbookFile("another-progress.xlsx", [["1HX98K179"]]));
		progress.set("importComment", "Вторая смена");
		expect((await importInstallationProgressFromFormData(progress, editor)).changedCableCount).toBe(1);
		expect((await items()).map((item) => item.isDone)).toEqual([true, true, true, true]);
		expect((await getActiveInstallationBoardData()).snapshot).not.toHaveProperty("importComments");
		const notes = (await getActiveInstallationImportSnapshot())?.importComments;
		expect(notes).toMatchObject([
			{ content: "Первая смена", author: editor.login, fileNames: ["progress.xlsx"] },
			{ content: "Вторая смена", author: editor.login, fileNames: ["another-progress.xlsx"] },
		]);
	});
});
