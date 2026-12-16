import { describe, expect, it } from "bun:test";

import {
	COMPLAINT_MAX_IMAGES,
	COMPLAINT_MAX_TEXT_LENGTH,
	complaintIdSchema,
	complaintStatusInputSchema,
	createComplaintSchema,
} from "./shared";

describe("complaint input", () => {
	it("requires bounded nonblank text without PostgreSQL NUL characters", () => {
		expect(createComplaintSchema.parse({ category: "complaint", text: "  текст  ", images: [] }).text).toBe(
			"текст"
		);
		for (const text of [" ", "x\0y", "x".repeat(COMPLAINT_MAX_TEXT_LENGTH + 1)]) {
			expect(createComplaintSchema.safeParse({ category: "complaint", text, images: [] }).success).toBe(
				false
			);
		}
	});
	it("rejects malformed or excessive images and invalid status updates", () => {
		const image = { mimeType: "image/png", data: "AAAA" };
		for (const input of [
			{ category: "complaint", text: "x", images: [{ ...image, data: "not base64" }] },
			{ category: "complaint", text: "x", images: [{ ...image, mimeType: "image/svg+xml" }] },
			{ category: "complaint", text: "x", images: Array(COMPLAINT_MAX_IMAGES + 1).fill(image) },
			{ category: "other", text: "x", images: [] },
			{ text: "x", images: [] },
		])
			expect(createComplaintSchema.safeParse(input).success).toBe(false);
		expect(complaintIdSchema.safeParse({ id: -1 }).success).toBe(false);
		expect(complaintStatusInputSchema.safeParse({ id: 1, status: "new" }).success).toBe(false);
	});
});
