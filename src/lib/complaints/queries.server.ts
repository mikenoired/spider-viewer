import { count, desc, eq, isNull, sql } from "drizzle-orm";

import type { AuthSession } from "@/lib/auth/shared";
import { getDb } from "@/lib/db";
import { complaintImages, complaints } from "@/lib/db/schema";

import {
	type Complaint,
	COMPLAINT_MAX_IMAGE_BYTES,
	type ComplaintImage,
	type ComplaintImageMimeType,
	type ComplaintStatus,
	type CreateComplaintInput,
} from "./shared";

function decodeImage(image: CreateComplaintInput["images"][number]) {
	const data = Buffer.from(image.data, "base64");
	const validSignature =
		image.mimeType === "image/jpeg"
			? data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
			: image.mimeType === "image/png"
				? data.length >= 8 &&
					data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
				: data.length >= 12 &&
					data.toString("ascii", 0, 4) === "RIFF" &&
					data.toString("ascii", 8, 12) === "WEBP";
	if (data.length > COMPLAINT_MAX_IMAGE_BYTES || data.toString("base64") !== image.data || !validSignature) {
		throw new Error("Некорректное изображение или превышен допустимый размер.");
	}
	return { mimeType: image.mimeType, data };
}

export async function saveComplaint(input: CreateComplaintInput, session: AuthSession) {
	const images = input.images.map(decodeImage);
	await getDb().transaction(async (tx) => {
		const [complaint] = await tx
			.insert(complaints)
			.values({
				text: input.text,
				category: input.category,
				authorId: session.id,
				authorName: session.login,
			})
			.returning({ id: complaints.id });
		if (images.length) {
			await tx
				.insert(complaintImages)
				.values(images.map((image) => ({ ...image, complaintId: complaint.id })));
		}
	});
}

export async function getComplaints(): Promise<Complaint[]> {
	const db = getDb();
	const rows = await db.select().from(complaints).orderBy(desc(complaints.createdAt), desc(complaints.id));
	if (!rows.length) return [];
	const images = await db
		.select({
			id: complaintImages.id,
			complaintId: complaintImages.complaintId,
			mimeType: complaintImages.mimeType,
		})
		.from(complaintImages)
		.orderBy(complaintImages.id);
	const byComplaint = new Map<number, Complaint["images"]>();
	for (const image of images) {
		const group = byComplaint.get(image.complaintId) ?? [];
		group.push({ id: image.id, mimeType: image.mimeType as ComplaintImageMimeType });
		byComplaint.set(image.complaintId, group);
	}
	return rows.map((row) => ({
		id: row.id,
		text: row.text,
		category: row.category,
		authorName: row.authorName,
		status: row.status,
		viewedByName: row.viewedByName,
		viewedAt: row.viewedAt?.toISOString() ?? null,
		createdAt: row.createdAt.toISOString(),
		images: byComplaint.get(row.id) ?? [],
	}));
}

export async function getImages(id: number): Promise<ComplaintImage[]> {
	const images = await getDb()
		.select({
			id: complaintImages.id,
			mimeType: complaintImages.mimeType,
			data: complaintImages.data,
		})
		.from(complaintImages)
		.where(eq(complaintImages.complaintId, id))
		.orderBy(complaintImages.id);
	return images.map((image) => ({
		id: image.id,
		mimeType: image.mimeType as ComplaintImageMimeType,
		data: Buffer.from(image.data).toString("base64"),
	}));
}

export async function countUnviewedComplaints() {
	const [result] = await getDb()
		.select({ count: count() })
		.from(complaints)
		.where(isNull(complaints.viewedAt));
	return result.count;
}

export async function markViewed(id: number, session: AuthSession) {
	const rows = await getDb()
		.update(complaints)
		.set({
			viewedAt: sql`coalesce(${complaints.viewedAt}, now())`,
			viewedById: sql`case when ${complaints.viewedAt} is null then ${session.id}::uuid else ${complaints.viewedById} end`,
			viewedByName: sql`case when ${complaints.viewedAt} is null then ${session.login} else ${complaints.viewedByName} end`,
		})
		.where(eq(complaints.id, id))
		.returning({ id: complaints.id });
	if (!rows.length) throw new Error("Обращение не найдено.");
}

export async function updateStatus(id: number, status: Exclude<ComplaintStatus, "new">) {
	const rows = await getDb()
		.update(complaints)
		.set({ status })
		.where(eq(complaints.id, id))
		.returning({ id: complaints.id });
	if (!rows.length) throw new Error("Обращение не найдено.");
}
