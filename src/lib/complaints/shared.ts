import { z } from "zod";

export const COMPLAINTS_ENABLED = true;
export const COMPLAINT_MAX_TEXT_LENGTH = 5000;
export const COMPLAINT_MAX_IMAGES = 5;
export const COMPLAINT_MAX_IMAGE_BYTES = 1_000_000;

export const complaintCategories = ["complaint", "suggestion"] as const;
export type ComplaintCategory = (typeof complaintCategories)[number];
export const complaintStatuses = ["new", "in_progress", "done", "irrelevant"] as const;
export const complaintImageMimeTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export type ComplaintStatus = (typeof complaintStatuses)[number];
export type ComplaintImageMimeType = (typeof complaintImageMimeTypes)[number];

export type Complaint = {
	id: number;
	text: string;
	category: ComplaintCategory;
	authorName: string;
	status: ComplaintStatus;
	viewedByName: string | null;
	viewedAt: string | null;
	createdAt: string;
	images: { id: number; mimeType: ComplaintImageMimeType }[];
};

export type ComplaintImage = { id: number; mimeType: ComplaintImageMimeType; data: string };

const imageSchema = z.strictObject({
	mimeType: z.enum(complaintImageMimeTypes),
	data: z
		.string()
		.min(4)
		.max(Math.ceil(COMPLAINT_MAX_IMAGE_BYTES / 3) * 4)
		.regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
});

export const createComplaintSchema = z.strictObject({
	category: z.enum(complaintCategories),
	text: z
		.string()
		.trim()
		.min(1)
		.max(COMPLAINT_MAX_TEXT_LENGTH)
		.refine((value) => !value.includes("\0")),
	images: z.array(imageSchema).max(COMPLAINT_MAX_IMAGES),
});
export const complaintIdSchema = z.strictObject({ id: z.number().int().positive().max(2147483647) });
export const complaintStatusInputSchema = complaintIdSchema.extend({
	status: z.enum(["in_progress", "done", "irrelevant"]),
});
export type CreateComplaintInput = z.infer<typeof createComplaintSchema>;
