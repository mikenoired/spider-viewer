import { afterAll, beforeAll, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { createHash, randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import type { AuthSession } from "@/lib/auth/shared";
import * as schema from "@/lib/db/schema";
import * as uploads from "@/lib/uploads.server";

import { clearHistory } from "../../scripts/clear-history";
import * as storage from "../../scripts/storage";
const { getRemarkDetails, getRemarksData } = await import("@/lib/cable-map/remarks.server");
const { addTaskAttachment, getTaskAttachments, downloadTaskAttachment } =
	await import("@/lib/cable-map/task-attachments.server");
const {
	analyzeCableTaskListFromFormData,
	createKanbanRemark,
	createTaskComment,
	getKanbanTaskData,
	getMyNotifications,
	importCableTaskListFromFormData,
	transitionKanbanTask,
} = await import("@/lib/cable-map/task-workflow.server");
const testUrl = process.env.APP_TEST_DATABASE_URL;

describe.skipIf(!testUrl)("PDF and scan Kanban operations with PostgreSQL", () => {
	let archive: ReturnType<typeof spyOn<typeof uploads, "archiveUpload">>;
	let client: ReturnType<typeof postgres>;
	let db: ReturnType<typeof drizzle<typeof schema>>;
	const oldUploads = process.env.S3_UPLOADS_ENABLED;
	const master: AuthSession = {
		id: randomUUID(),
		login: "documents-master",
		role: "super-admin",
		department: "tai",
	};
	const mounting: AuthSession = {
		id: randomUUID(),
		login: "documents-mounting",
		role: "user",
		department: "skm",
	};
	const commissioning: AuthSession = {
		id: randomUUID(),
		login: "documents-commissioning",
		role: "user",
		department: "commissioning",
	};
	beforeAll(() => {
		if (!testUrl || testUrl === process.env.DATABASE_URL || !/test/i.test(new URL(testUrl).pathname))
			throw new Error("Use a separate disposable test database.");
		archive = spyOn(uploads, "archiveUpload");
		client = postgres(testUrl, { prepare: false, onnotice: () => undefined });
		db = drizzle(client, { schema });
		globalThis.__spiderViewerDb__ = db;
		process.env.S3_UPLOADS_ENABLED = "true";
	});
	async function saveMockArchive(file: File, userId: string, purpose: string) {
		const checksum = createHash("sha256")
			.update(new Uint8Array(await file.arrayBuffer()))
			.digest("hex");
		await db.insert(schema.uploadedFiles).values({
			objectKey: "uploads/test/original",
			fileName: file.name,
			contentType: file.type,
			sizeBytes: file.size,
			checksum,
			purpose,
			uploadedByUserId: userId,
		});
		return "uploads/test/original";
	}
	beforeEach(async () => {
		archive.mockReset();
		archive.mockImplementation(saveMockArchive);
		await db.execute(sql`truncate table users cascade`);
		await db
			.insert(schema.users)
			.values([master, mounting, commissioning].map((session) => ({ ...session, passwordHash: "unused" })));
	});
	afterAll(async () => {
		archive?.mockRestore();
		globalThis.__spiderViewerDb__ = undefined;
		if (oldUploads === undefined) delete process.env.S3_UPLOADS_ENABLED;
		else process.env.S3_UPLOADS_ENABLED = oldUploads;
		await client?.end();
	});
	async function task(status: "formed" | "in_progress" | "adjustment" = "in_progress") {
		const [list] = await db
			.insert(schema.priorityRoomLists)
			.values({
				authorName: master.login,
				fileName: "task.pdf",
				fileType: "pdf",
				status,
				importedByUserId: master.id,
			})
			.returning();
		return list!;
	}
	function data(listId?: string) {
		const form = new FormData();
		form.set("file", new File(["%PDF-1.7 original"], "task.pdf", { type: "application/pdf" }));
		if (listId) form.set("listId", listId);
		return form;
	}
	it("rejects attachments in another department's column even for MASTER, before archiving", async () => {
		const list = await task();
		for (const session of [master, commissioning])
			await expect(addTaskAttachment(data(list.id), session)).rejects.toThrow("свой столбец");
		expect(archive).not.toHaveBeenCalled();
		expect(await getTaskAttachments(list.id)).toHaveLength(0);
	});
	it("shows only the addressed remark, its comment and selected positions in direct and older notifications", async () => {
		const list = await task();
		const content = "Сверить монтажную отметку второй смены";
		const comment = "Проверить отметки возле разъёмов";
		const [firstCable, excludedCable, lastCable] = await db
			.insert(schema.cables)
			.values([
				{
					externalKey: "remark-cable-a",
					cableLabel: "1HX98K176",
					cableJournal: "Журнал А",
					cableNumber: "12",
				},
				{ externalKey: "remark-cable-b", cableLabel: "1HX98K177" },
				{ externalKey: "remark-cable-c", cableLabel: "1HX98K178" },
			])
			.returning();
		await db
			.insert(schema.cableListItems)
			.values(
				[firstCable, excludedCable, lastCable].map((cable) => ({ listId: list.id, cableId: cable.id }))
			);
		const remark = await createKanbanRemark(
			{
				listId: list.id,
				content,
				comment,
				cableIds: [firstCable.id, lastCable.id],
				assignedDepartment: "skm",
				assignedUserId: mounting.id,
			},
			master
		);
		await createTaskComment({ listId: list.id, content: "Данные об импорте второй смены" }, master);
		const current = await getMyNotifications(mounting);
		expect(current).toHaveLength(2);
		const expected = {
			content,
			comment,
			positions: [
				{ id: firstCable.id, label: "1HX98K176", journal: "Журнал А", number: "12" },
				{ id: lastCable.id, label: "1HX98K178", journal: "", number: "" },
			],
		};
		for (const notification of current) {
			expect(notification.remarkId).toBe(remark.id);
			expect(await getRemarkDetails(notification.remarkId!, mounting)).toEqual(expected);
		}

		await db
			.update(schema.notifications)
			.set({ remarkId: null })
			.where(sql`${schema.notifications.dedupeKey} like 'remark-event:%'`);
		const older = await getMyNotifications(mounting);
		expect(older).toHaveLength(2);
		expect(older.every((row) => row.remarkId === remark.id)).toBe(true);
		expect(await getRemarkDetails(remark.id, master)).toEqual(expected);
		expect(await getMyNotifications(commissioning)).toEqual([]);
		await expect(getRemarkDetails(remark.id, commissioning)).rejects.toThrow("Замечание недоступно");
		expect((await getRemarksData(commissioning)).remarks.some((row) => row.id === remark.id)).toBe(false);
		expect((await getKanbanTaskData(list.id, commissioning)).remarks).toEqual([]);
		const taskData = await getKanbanTaskData(list.id, mounting);
		expect(taskData.comments[0]?.content).toBe("Данные об импорте второй смены");
	});
	it("opens a legacy single-cable remark and handles a remark without positions", async () => {
		const list = await task();
		const [cable] = await db
			.insert(schema.cables)
			.values({ externalKey: "legacy-remark-cable", cableLabel: "1HX98K180" })
			.returning();
		const [legacy] = await db
			.insert(schema.remarks)
			.values({
				targetType: "cable",
				targetId: cable.id,
				listId: list.id,
				content: "Старое замечание по кабелю",
				createdByUserId: master.id,
				assignedDepartment: "skm",
			})
			.returning();
		expect(await getRemarkDetails(legacy.id, mounting)).toEqual({
			content: legacy.content,
			comment: null,
			positions: [{ id: cable.id, label: "1HX98K180", journal: "", number: "" }],
		});
		const remark = await createKanbanRemark(
			{ listId: list.id, content: "Замечание к списку", assignedUserId: mounting.id },
			master
		);
		expect(await getRemarkDetails(remark.id, mounting)).toEqual({
			content: "Замечание к списку",
			comment: null,
			positions: [],
		});
	});
	it("attaches the original once and leaves cables and completion unchanged", async () => {
		const list = await task();
		const result = await addTaskAttachment(data(list.id.toUpperCase()), mounting);
		expect(result.reused).toBe(false);
		expect(await addTaskAttachment(data(list.id), mounting)).toEqual({
			id: result.id,
			reused: true,
			report: null,
		});
		const attachments = await getTaskAttachments(list.id);
		expect(attachments).toHaveLength(1);
		expect(attachments[0]).not.toHaveProperty("objectKey");
		expect(await db.select().from(schema.cableListItems)).toHaveLength(0);
		expect((await db.select().from(schema.priorityRoomLists))[0]?.status).toBe("in_progress");
	});
	it("rechecks the locked current column after the archive upload", async () => {
		const list = await task();
		archive.mockImplementationOnce(async (file, userId, purpose) => {
			await db
				.update(schema.priorityRoomLists)
				.set({ status: "adjustment" })
				.where(eq(schema.priorityRoomLists.id, list.id));
			return saveMockArchive(file, userId, purpose);
		});
		await expect(addTaskAttachment(data(list.id), mounting)).rejects.toThrow("свой столбец");
		expect(await getTaskAttachments(list.id)).toHaveLength(0);
	});
	it("archive failure leaves no attachment event", async () => {
		const list = await task();
		archive.mockRejectedValueOnce(new Error("archive unavailable"));
		await expect(addTaskAttachment(data(list.id), mounting)).rejects.toThrow("archive unavailable");
		expect(await getTaskAttachments(list.id)).toHaveLength(0);
	});
	it("analyzes reviewed scan rows and creates a list only in the mounting column without changing progress", async () => {
		const [cable] = await db
			.insert(schema.cables)
			.values({
				externalKey: "test-cable",
				cableLabel: "1HX98K176",
				cableMarking: "1HX98K176",
				fromRoom: "A101",
				toRoom: "A102",
				progress: 30,
			})
			.returning();
		const form = data();
		form.set("reviewedRows", JSON.stringify([{ page: 1, cableLabel: "1HX98K176", progress: 100 }]));
		const analysis = await analyzeCableTaskListFromFormData(form, mounting);
		expect(analysis.allowedStages).toEqual(["in_progress"]);
		expect(analysis.matchedCount).toBe(1);
		form.set("stage", "formed");
		await expect(importCableTaskListFromFormData(form, mounting)).rejects.toThrow("выбранный этап");
		form.set("stage", "in_progress");
		const result = await importCableTaskListFromFormData(form, mounting);
		expect(await getTaskAttachments(result.id)).toHaveLength(1);
		expect(
			(await db.select().from(schema.priorityRoomLists).where(eq(schema.priorityRoomLists.id, result.id)))[0]
				?.responsibleUserId
		).toBe(mounting.id);
		expect((await db.select().from(schema.cables).where(eq(schema.cables.id, cable!.id)))[0]?.progress).toBe(
			30
		);
		expect((await db.select().from(schema.cableListItems))[0]?.importedProgress).toBeNull();
		expect((await importCableTaskListFromFormData(form, mounting)).id).toBe(result.id);
	});
	it("analyzes scans for several allowed columns and keeps repeated imports in their selected column", async () => {
		const [cable] = await db
			.insert(schema.cables)
			.values({
				externalKey: "multi-column-cable",
				cableLabel: "1HX98K176",
				fromRoom: "A101",
				toRoom: "A102",
				progress: 30,
			})
			.returning();
		const tai = { ...master, role: "user" as const };
		const form = data();
		form.set("reviewedRows", JSON.stringify([{ page: 1, cableLabel: "1HX98K176", completed: false }]));
		expect((await analyzeCableTaskListFromFormData(form, master)).allowedStages).toEqual([
			"formed",
			"in_progress",
			"curator_review",
			"adjustment",
			"done",
		]);
		expect((await analyzeCableTaskListFromFormData(form, tai)).allowedStages).toEqual([
			"formed",
			"curator_review",
		]);
		form.set("stage", "adjustment");
		await expect(importCableTaskListFromFormData(form, tai)).rejects.toThrow("выбранный");
		expect(archive).not.toHaveBeenCalled();

		form.set("stage", "formed");
		const formed = await importCableTaskListFromFormData(form, tai);
		form.set("stage", "curator_review");
		form.set("importComment", "  Кабели второй смены  ");
		const review = await importCableTaskListFromFormData(form, tai);
		expect(review.id).not.toBe(formed.id);
		form.set("reviewedRows", JSON.stringify([{ page: 1, cableLabel: "1HX98K176", completed: true }]));
		const repeated = await importCableTaskListFromFormData(form, tai);
		expect(repeated).toMatchObject({ id: review.id, reused: true });
		expect(await getTaskAttachments(review.id)).toHaveLength(1);
		const [comment] = await db
			.select()
			.from(schema.taskComments)
			.where(eq(schema.taskComments.listId, review.id));
		expect(comment?.content).toBe("Кабели второй смены");
		form.set("importComment", "Уточнение к журналу");
		await importCableTaskListFromFormData(form, tai);
		const comments = await db
			.select()
			.from(schema.taskComments)
			.where(eq(schema.taskComments.listId, review.id));
		expect(comments.map(({ content }) => content).sort()).toEqual([
			"Кабели второй смены",
			"Уточнение к журналу",
		]);
		const [reviewItem] = await db
			.select()
			.from(schema.cableListItems)
			.where(eq(schema.cableListItems.listId, review.id));
		expect(reviewItem?.isCompleted).toBe(true);
		const [row] = await db
			.select()
			.from(schema.priorityRoomLists)
			.where(eq(schema.priorityRoomLists.id, review.id));
		expect(row?.status).toBe("curator_review");
		expect((await db.select().from(schema.cables).where(eq(schema.cables.id, cable!.id)))[0]?.progress).toBe(
			30
		);

		await db
			.update(schema.priorityRoomLists)
			.set({ status: "done" })
			.where(eq(schema.priorityRoomLists.id, review.id));
		await expect(importCableTaskListFromFormData(form, master)).rejects.toThrow("перемещена");
	});
	it("records mounting separately from canonical progress and applies 100% after acceptance", async () => {
		const inserted = await db
			.insert(schema.cables)
			.values(
				["1HX98K176", "1HX98K177"].map((label, i) => ({
					externalKey: `completion-${i}`,
					cableLabel: label,
					cableMarking: label,
					fromRoom: "A101",
					toRoom: "A102",
					progress: 30,
				}))
			)
			.returning();
		const form = data();
		form.set("stage", "in_progress");
		form.set(
			"reviewedRows",
			JSON.stringify(
				inserted.map((cable) => ({
					page: 1,
					cableLabel: cable.cableLabel,
					completed: cable.cableLabel === "1HX98K176",
				}))
			)
		);
		const created = await importCableTaskListFromFormData(form, mounting);
		let items = await db.select().from(schema.cableListItems);
		expect(items.filter((item) => item.isCompleted)).toHaveLength(1);
		expect((await db.select().from(schema.cables)).map((cable) => cable.progress).sort()).toEqual([30, 30]);
		form.set("listId", created.id);
		form.set("reviewedRows", JSON.stringify([{ page: 1, cableLabel: "1HX98K177", completed: true }]));
		await addTaskAttachment(form, mounting);
		items = await db.select().from(schema.cableListItems);
		expect(items.every((item) => item.isCompleted)).toBe(true);
		expect((await db.select().from(schema.cables)).every((cable) => cable.progress === 30)).toBe(true);
		expect(await getTaskAttachments(created.id)).toHaveLength(1);
		// Reimport the same original with updated review reuses the card.
		expect((await importCableTaskListFromFormData(form, mounting)).id).toBe(created.id);
		expect(await db.select().from(schema.priorityRoomLists)).toHaveLength(1);
		await transitionKanbanTask({ listId: created.id, action: "complete" }, mounting);
		await transitionKanbanTask({ listId: created.id, action: "confirm" }, master);
		expect((await db.select().from(schema.cables)).every((cable) => cable.progress === 100)).toBe(true);
	});
	it("hands off only mounted cables and retains original and pending cable", async () => {
		const [ready, pending] = await db
			.insert(schema.cables)
			.values([
				{ externalKey: "ready", cableLabel: "1HX98K181", fromRoom: "A101", toRoom: "", progress: 30 },
				{ externalKey: "pending", cableLabel: "1HX98K182", fromRoom: "A102", toRoom: "", progress: 20 },
			])
			.returning();
		const form = data();
		form.set("stage", "in_progress");
		form.set(
			"reviewedRows",
			JSON.stringify([
				{ page: 1, cableLabel: "1HX98K181", completed: true },
				{ page: 1, cableLabel: "1HX98K182" },
			])
		);
		const original = await importCableTaskListFromFormData(form, mounting);
		const child = await transitionKanbanTask({ listId: original.id, action: "complete" }, mounting);
		expect(child.id).not.toBe(original.id);
		expect(child.status).toBe("curator_review");
		expect(
			(
				await db.select().from(schema.cableListItems).where(eq(schema.cableListItems.listId, original.id))
			).map((i) => i.cableId)
		).toEqual([pending.id]);
		expect(
			(await db.select().from(schema.cableListItems).where(eq(schema.cableListItems.listId, child.id))).map(
				(i) => i.cableId
			)
		).toEqual([ready.id]);
		expect((await db.select().from(schema.cables).where(eq(schema.cables.id, ready.id)))[0]?.progress).toBe(
			30
		);
		await transitionKanbanTask({ listId: child.id, action: "confirm" }, master);
		expect((await db.select().from(schema.cables).where(eq(schema.cables.id, ready.id)))[0]?.progress).toBe(
			100
		);
		expect((await db.select().from(schema.cables).where(eq(schema.cables.id, pending.id)))[0]?.progress).toBe(
			20
		);
	});

	it("reports unmatched attachment rows and applies only exact matches", async () => {
		const [cable, uncertain] = await db
			.insert(schema.cables)
			.values([
				{ externalKey: "atomic", cableLabel: "1HX98K176", fromRoom: "A", toRoom: "B", progress: 30 },
				{ externalKey: "uncertain", cableLabel: "1HX98K177", fromRoom: "A", toRoom: "B", progress: 30 },
			])
			.returning();
		const list = await task();
		await db
			.insert(schema.cableListItems)
			.values([cable, uncertain].map((item) => ({ listId: list.id, cableId: item.id })));
		const form = data(list.id);
		form.set(
			"reviewedRows",
			JSON.stringify([
				{ page: 1, cableLabel: "1HX98K176", completed: true },
				{ page: 1, sourceRow: 7, cableLabel: "1HX98K999", completed: true },
				{
					page: 1,
					sourceRow: 8,
					cableLabel: "1HX98K177",
					completed: true,
					markIssue: "Плюс на границе строк",
				},
			])
		);
		const result = await addTaskAttachment(form, mounting);
		expect(result.report).toMatchObject({
			recognized: 2,
			errors: [
				{ rowIndex: 7, sheetName: "Страница 1", kind: "identity" },
				{ rowIndex: 8, sheetName: "Страница 1", kind: "mark" },
			],
		});
		expect((await db.select().from(schema.cables))[0]?.progress).toBe(30);
		expect(
			(await db.select().from(schema.cableListItems))
				.filter((row) => row.isCompleted)
				.map((row) => row.cableId)
		).toEqual([cable.id]);
		expect(await getTaskAttachments(list.id)).toHaveLength(1);
	});

	it("rejects oversized row collections before schema error expansion and archiving", async () => {
		const form = data();
		form.set("reviewedRows", JSON.stringify(Array(5001).fill(null)));
		await expect(analyzeCableTaskListFromFormData(form, mounting)).rejects.toThrow("5000");
		expect(archive).not.toHaveBeenCalled();
	});
	it("concurrent confirmations create one card and one original attachment", async () => {
		await db.insert(schema.cables).values({
			externalKey: "parallel-test",
			cableLabel: "1HX98K176",
			cableMarking: "1HX98K176",
			fromRoom: "A101",
			toRoom: "A102",
		});
		function form() {
			const result = data();
			result.set("stage", "in_progress");
			result.set("reviewedRows", JSON.stringify([{ page: 1, cableLabel: "1HX98K176" }]));
			return result;
		}
		const result = await Promise.all([
			importCableTaskListFromFormData(form(), mounting),
			importCableTaskListFromFormData(form(), mounting),
		]);
		expect(result[0]!.id).toBe(result[1]!.id);
		expect(result.filter((item) => item.reused)).toHaveLength(1);
		expect(await db.select().from(schema.priorityRoomLists)).toHaveLength(1);
		expect(await getTaskAttachments(result[0]!.id)).toHaveLength(1);
	});
	it("downloads only the stored attachment with private response headers", async () => {
		const list = await task();
		const { id } = await addTaskAttachment(data(list.id), mounting);
		const bytes = new TextEncoder().encode("%PDF-1.7 original");
		const file = spyOn(storage, "getStorageClient").mockReturnValue({
			file: (key: string) => {
				expect(key).toBe("uploads/test/original");
				return {
					stream: () =>
						new ReadableStream({
							start(controller) {
								controller.enqueue(bytes);
								controller.close();
							},
						}),
				};
			},
		} as unknown as ReturnType<typeof storage.getStorageClient>);
		try {
			const response = await downloadTaskAttachment(id);
			expect(response.headers.get("Cache-Control")).toBe("private, no-store");
			expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
			expect(await response.text()).toBe("%PDF-1.7 original");
			await expect(downloadTaskAttachment(randomUUID())).rejects.toThrow("Вложение не найдено");
		} finally {
			file.mockRestore();
		}
	});
	it("keeps attachments after audit history is cleared and hides orphaned archive attempts", async () => {
		const list = await task();
		await addTaskAttachment(data(list.id), mounting);
		await db.insert(schema.accountActionLogs).values({
			accountId: mounting.id,
			accountLogin: mounting.login,
			action: "attachKanbanFile",
			outcome: "succeeded",
		});
		await clearHistory(client, true, async () => ({ key: "test-backup", sha256: "test", bytes: 1 }));
		expect(await getTaskAttachments(list.id)).toHaveLength(1);
		expect(
			await db
				.select()
				.from(schema.accountActionLogs)
				.where(eq(schema.accountActionLogs.accountId, mounting.id))
		).toHaveLength(1);
		await db.delete(schema.priorityRoomLists).where(eq(schema.priorityRoomLists.id, list.id));
		expect(await getTaskAttachments(list.id)).toHaveLength(0);
	});
});
