import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";

import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import type { AuthSession } from "@/lib/auth/shared";
import {
	countUnviewedComplaints,
	getComplaints,
	getImages,
	markViewed,
	saveComplaint,
	updateStatus,
} from "@/lib/complaints/queries.server";
import { createComplaintSchema } from "@/lib/complaints/shared";
import * as schema from "@/lib/db/schema";

const testUrl = process.env.APP_TEST_DATABASE_URL;
describe.skipIf(!testUrl)("complaints with disposable PostgreSQL", () => {
	let client: ReturnType<typeof postgres>;
	let db: ReturnType<typeof drizzle<typeof schema>>;
	const author: AuthSession = {
		id: randomUUID(),
		login: `author-${randomUUID()}`,
		role: "user",
		department: "tai",
	};
	const first: AuthSession = {
		id: randomUUID(),
		login: `first-${randomUUID()}`,
		role: "super-admin",
		department: "tai",
	};
	const second: AuthSession = {
		id: randomUUID(),
		login: `second-${randomUUID()}`,
		role: "super-admin",
		department: "tai",
	};
	const actors = [author, first, second];

	beforeAll(async () => {
		if (!testUrl || testUrl === process.env.DATABASE_URL || !/test/i.test(new URL(testUrl).pathname)) {
			throw new Error("APP_TEST_DATABASE_URL must name a separate disposable test database.");
		}
		client = postgres(testUrl, { prepare: false });
		db = drizzle(client, { schema });
		globalThis.__spiderViewerDb__ = db;
		await db.insert(schema.users).values(actors.map((actor) => ({ ...actor, passwordHash: "unused" })));
	});
	afterAll(async () => {
		if (db) {
			await db.delete(schema.complaints).where(eq(schema.complaints.authorId, author.id));
			await db.delete(schema.users).where(
				inArray(
					schema.users.id,
					actors.map((actor) => actor.id)
				)
			);
		}
		globalThis.__spiderViewerDb__ = undefined;
		if (client) await client.end();
	});

	it("stores photos atomically, records the first viewer, and changes status", async () => {
		const image = {
			mimeType: "image/png" as const,
			data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64"),
		};
		const before = await countUnviewedComplaints();
		await expect(
			saveComplaint(
				{ category: "complaint", text: "bad", images: [image, { ...image, data: "AAAA" }] },
				author
			)
		).rejects.toThrow();
		expect(await countUnviewedComplaints()).toBe(before);
		await saveComplaint(
			createComplaintSchema.parse({ category: "suggestion", text: "  Проверка  ", images: [image, image] }),
			author
		);
		const complaint = (await getComplaints()).find((row) => row.authorName === author.login)!;
		expect(complaint.text).toBe("Проверка");
		expect(complaint.category).toBe("suggestion");
		expect(complaint.images[0].mimeType).toBe(image.mimeType);
		expect((await getImages(complaint.id)).map((item) => item.data)).toEqual([image.data, image.data]);
		expect(complaint.status).toBe("new");
		expect(await countUnviewedComplaints()).toBe(before + 1);
		await markViewed(complaint.id, first);
		await markViewed(complaint.id, second);
		for (const status of ["in_progress", "done", "irrelevant"] as const) {
			await updateStatus(complaint.id, status);
			expect((await getComplaints()).find((row) => row.id === complaint.id)!.status).toBe(status);
		}
		await saveComplaint(
			createComplaintSchema.parse({ category: "complaint", text: "Жалоба", images: [] }),
			author
		);
		expect((await getComplaints()).some((row) => row.category === "complaint" && row.text === "Жалоба")).toBe(
			true
		);
		const viewed = (await getComplaints()).find((row) => row.id === complaint.id)!;
		expect(viewed.viewedByName).toBe(first.login);
		expect(viewed.viewedAt).not.toBeNull();
		expect(viewed.status).toBe("irrelevant");
		expect(await countUnviewedComplaints()).toBe(before + 1);
	});
});
