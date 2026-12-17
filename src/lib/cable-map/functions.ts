import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireRole, requireSession } from "@/lib/auth/guards";
import { canEditProgress, canViewAudit } from "@/lib/auth/shared";

import {
	getActiveDashboardData,
	getDemolitionImportSummary,
	getDemolitionKanbanData,
	getHistoryEntries,
	getInstallationMapRevision,
} from "./queries.server";
import {
	createKanbanRemarkSchema,
	createManualRoomSchema,
	createRemarkSchema,
	createTaskCommentSchema,
	dateRangeSchema,
	deleteManualRoomSchema,
	exportBackdatedSchema,
	exportDailyHistorySchema,
	exportHistorySchema,
	revertKanbanTaskEventSchema,
	saveCableProgressSchema,
	splitKanbanTaskSchema,
	transitionKanbanTaskSchema,
	updatePriorityListKanbanStatusSchema,
	updatePriorityRoomKanbanStatusSchema,
	updateRemarkStatusSchema,
	updateTaskItemCompletionSchema,
} from "./shared";

export const getDashboardData = createServerFn({ method: "GET" }).handler(async () => {
	await requireSession();
	const revision = await getInstallationMapRevision();
	return { ...(await getActiveDashboardData("demolition")), revision };
});

export const getMapRevision = createServerFn({ method: "GET" }).handler(async () => {
	await requireSession();
	return getInstallationMapRevision();
});

export const getDemolitionKanban = createServerFn({ method: "GET" }).handler(async () => {
	await requireSession();
	return getDemolitionKanbanData();
});

export const getDemolitionImportSnapshot = createServerFn({ method: "GET" }).handler(async () => {
	await requireRole(["super-admin"]);
	return getDemolitionImportSummary();
});

export const getInstallationDashboardData = createServerFn({ method: "GET" }).handler(async () => {
	await requireSession();
	return getActiveDashboardData("installation");
});

export const uploadWorkbook = createServerFn({ method: "POST" })
	.validator((input: FormData) => input)
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);
		const { importWorkbookFromFormData } = await import("./import.server");
		return importWorkbookFromFormData(data, session);
	});

export const uploadPriorityRoomList = createServerFn({ method: "POST" })
	.validator((input: FormData) => input)
	.handler(async ({ data }) => {
		const session = await requireSession();

		const { importPriorityRoomListFromFormData } = await import("./priority-room-lists.server");
		return importPriorityRoomListFromFormData(data, session);
	});

export const analyzeCableTaskList = createServerFn({ method: "POST" })
	.validator((input: FormData) => input)
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { analyzeCableTaskListFromFormData } = await import("./task-workflow.server");
		return analyzeCableTaskListFromFormData(data, session);
	});

export const uploadCableTaskList = createServerFn({ method: "POST" })
	.validator((input: FormData) => input)
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { importCableTaskListFromFormData } = await import("./task-workflow.server");
		return importCableTaskListFromFormData(data, session);
	});

export const updatePriorityListKanbanStatus = createServerFn({ method: "POST" })
	.validator(updatePriorityListKanbanStatusSchema)
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);
		const { transitionKanbanTask } = await import("./task-workflow.server");
		return transitionKanbanTask({ ...data, action: "move" }, session);
	});

export const transitionKanbanTask = createServerFn({ method: "POST" })
	.validator(transitionKanbanTaskSchema)
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { transitionKanbanTask: transition } = await import("./task-workflow.server");
		return transition(data, session);
	});

export const getKanbanTaskData = createServerFn({ method: "GET" })
	.validator((listId: string) => listId)
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { getKanbanTaskData: getData } = await import("./task-workflow.server");
		return getData(data, session);
	});

export const createTaskComment = createServerFn({ method: "POST" })
	.validator(createTaskCommentSchema)
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { createTaskComment: create } = await import("./task-workflow.server");
		return create(data, session);
	});

export const createKanbanRemark = createServerFn({ method: "POST" })
	.validator(createKanbanRemarkSchema)
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { createKanbanRemark: create } = await import("./task-workflow.server");
		return create(data, session);
	});

export const updateTaskItemCompletion = createServerFn({ method: "POST" })
	.validator(updateTaskItemCompletionSchema)
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { updateTaskItemCompletion: update } = await import("./task-workflow.server");
		return update(data, session);
	});

export const splitKanbanTask = createServerFn({ method: "POST" })
	.validator(splitKanbanTaskSchema)
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { splitKanbanTask: split } = await import("./task-workflow.server");
		return split(data, session);
	});

export const revertKanbanTaskEvent = createServerFn({ method: "POST" })
	.validator(revertKanbanTaskEventSchema)
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);
		const { revertKanbanTaskEvent: revert } = await import("./task-workflow.server");
		return revert(data, session);
	});

export const seedKanbanDemo = createServerFn({ method: "POST" }).handler(async () => {
	const session = await requireRole(["super-admin"]);
	const { seedKanbanDemo: seed } = await import("./task-workflow.server");
	return seed(session);
});

export const getMyNotifications = createServerFn({ method: "GET" }).handler(async () => {
	const session = await requireSession();
	const { getMyNotifications: getNotifications } = await import("./task-workflow.server");
	return getNotifications(session);
});

export const getTaskRecipients = createServerFn({ method: "GET" }).handler(async () => {
	await requireSession();
	const { getTaskRecipients: getRecipients } = await import("./task-workflow.server");
	return getRecipients();
});

export const getRemarksData = createServerFn({ method: "GET" }).handler(async () => {
	const session = await requireSession();
	const { getRemarksData: getData } = await import("./remarks.server");
	return getData(session);
});

export const getRemarkDetails = createServerFn({ method: "GET" })
	.validator(z.uuid())
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { getRemarkDetails: getDetails } = await import("./remarks.server");
		return getDetails(data, session);
	});

export const createRemark = createServerFn({ method: "POST" })
	.validator(createRemarkSchema)
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { createRemark: create } = await import("./remarks.server");
		return create(data, session);
	});

export const updateRemarkStatus = createServerFn({ method: "POST" })
	.validator(updateRemarkStatusSchema)
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);
		const { updateRemarkStatus: update } = await import("./remarks.server");
		return update(data, session);
	});

export const updatePriorityRoomKanbanStatus = createServerFn({ method: "POST" })
	.validator(updatePriorityRoomKanbanStatusSchema)
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { updatePriorityRoomKanbanState } = await import("./priority-room-kanban.server");
		return updatePriorityRoomKanbanState(data, session);
	});

export const saveCableProgress = createServerFn({ method: "POST" })
	.validator(saveCableProgressSchema)
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);

		if (!canEditProgress(session.role)) {
			throw new Error("Недостаточно прав для изменения прогресса.");
		}

		const { saveCableProgressChanges } = await import("./history.server");
		return saveCableProgressChanges(data, session);
	});

export const createManualRoom = createServerFn({ method: "POST" })
	.validator(createManualRoomSchema)
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);
		const { createManualGroupRoom } = await import("./manual-rooms.server");
		return createManualGroupRoom(data, session);
	});

export const deleteManualRoom = createServerFn({ method: "POST" })
	.validator(deleteManualRoomSchema)
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);
		const { deleteManualGroupRoom } = await import("./manual-rooms.server");
		return deleteManualGroupRoom(data, session);
	});

export const getHistory = createServerFn({ method: "GET" })
	.validator(dateRangeSchema.optional())
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);

		if (!canViewAudit(session.role)) {
			throw new Error("Недостаточно прав для просмотра истории.");
		}

		return getHistoryEntries(data);
	});

export const getBackdatedHistory = createServerFn({ method: "GET" })
	.validator(dateRangeSchema.optional())
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);

		if (!canViewAudit(session.role)) {
			throw new Error("Недостаточно прав для просмотра истории.");
		}

		return getHistoryEntries(data, {
			backdatedOnly: true,
		});
	});

export const downloadHistoryDocx = createServerFn({ method: "POST" })
	.validator(exportHistorySchema)
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);

		if (!canViewAudit(session.role)) {
			throw new Error("Недостаточно прав для экспорта отчёта.");
		}

		const { createHistoryDocx } = await import("./history.server");
		const buffer = await createHistoryDocx(data);
		const fileName = data.fileName?.trim() || "history-report.docx";

		return new Response(new Uint8Array(buffer), {
			headers: {
				"Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
				"Content-Disposition": `attachment; filename="${encodeURIComponent(fileName)}"`,
			},
		});
	});

export const downloadBackdatedDocx = createServerFn({ method: "POST" })
	.validator(exportBackdatedSchema)
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);

		if (!canViewAudit(session.role)) {
			throw new Error("Недостаточно прав для экспорта отчёта.");
		}

		const { createBackdatedDocx } = await import("./history.server");
		const buffer = await createBackdatedDocx(data);
		const fileName = data.fileName?.trim() || "backdated-report.docx";

		return new Response(new Uint8Array(buffer), {
			headers: {
				"Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
				"Content-Disposition": `attachment; filename="${encodeURIComponent(fileName)}"`,
			},
		});
	});

export const downloadDailyHistoryDocx = createServerFn({ method: "POST" })
	.validator(exportDailyHistorySchema)
	.handler(async ({ data }) => {
		const session = await requireRole(["super-admin"]);

		if (!canViewAudit(session.role)) {
			throw new Error("Недостаточно прав для экспорта отчёта.");
		}

		const { createDailyHistoryDocx } = await import("./history.server");
		const { buildDailyHistoryReportFileName } = await import("./report-utils");
		const buffer = await createDailyHistoryDocx(data.level, data.snapshotKind);
		const fileName = data.fileName?.trim() || buildDailyHistoryReportFileName(data.level);

		return new Response(new Uint8Array(buffer), {
			headers: {
				"Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
				"Content-Disposition": `attachment; filename="${encodeURIComponent(fileName)}"`,
			},
		});
	});

export const attachKanbanFile = createServerFn({ method: "POST" })
	.validator((data: FormData) => data)
	.handler(async ({ data }) => {
		const session = await requireSession();
		const { addTaskAttachment } = await import("./task-attachments.server");
		return addTaskAttachment(data, session);
	});

export const downloadKanbanFile = createServerFn({ method: "POST" })
	.validator((id: string) => id)
	.handler(async ({ data }) => {
		await requireSession();
		const { downloadTaskAttachment } = await import("./task-attachments.server");
		return downloadTaskAttachment(data);
	});
