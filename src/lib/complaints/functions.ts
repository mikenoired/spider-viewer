import { createServerFn } from "@tanstack/react-start";

import { requireRole, requireSession } from "@/lib/auth/guards";

import {
	complaintIdSchema,
	COMPLAINTS_ENABLED,
	complaintStatusInputSchema,
	createComplaintSchema,
} from "./shared";

function requireComplaintsEnabled() {
	if (!COMPLAINTS_ENABLED) throw new Error("Жалобы и предложения отключены.");
}

// Server-only database modules are loaded inside handlers so they never enter the browser bundle.
export const createComplaint = createServerFn({ method: "POST" })
	.inputValidator(createComplaintSchema)
	.handler(async ({ data }) => {
		requireComplaintsEnabled();
		const session = await requireSession();
		const { saveComplaint } = await import("./queries.server");
		await saveComplaint(data, session);
	});

export const listComplaints = createServerFn({ method: "GET" }).handler(async () => {
	requireComplaintsEnabled();
	await requireRole(["super-admin"]);
	const { getComplaints } = await import("./queries.server");
	return getComplaints();
});

export const getComplaintImages = createServerFn({ method: "GET" })
	.inputValidator(complaintIdSchema)
	.handler(async ({ data }) => {
		requireComplaintsEnabled();
		await requireRole(["super-admin"]);
		const { getImages } = await import("./queries.server");
		return getImages(data.id);
	});

export const getComplaintCount = createServerFn({ method: "GET" }).handler(async () => {
	requireComplaintsEnabled();
	await requireRole(["super-admin"]);
	const { countUnviewedComplaints } = await import("./queries.server");
	return countUnviewedComplaints();
});

export const markComplaintViewed = createServerFn({ method: "POST" })
	.inputValidator(complaintIdSchema)
	.handler(async ({ data }) => {
		requireComplaintsEnabled();
		const session = await requireRole(["super-admin"]);
		const { markViewed } = await import("./queries.server");
		await markViewed(data.id, session);
	});

export const setComplaintStatus = createServerFn({ method: "POST" })
	.inputValidator(complaintStatusInputSchema)
	.handler(async ({ data }) => {
		requireComplaintsEnabled();
		await requireRole(["super-admin"]);
		const { updateStatus } = await import("./queries.server");
		await updateStatus(data.id, data.status);
	});
