import { createServerFn } from "@tanstack/react-start";

import { requireSession } from "@/lib/auth/guards";
import { canEditInstallation } from "@/lib/auth/shared";

import {
	applyInstallationPendingGroupSchema,
	installationBoardRevisionSchema,
	saveInstallationKksSchema,
	submitInstallationOfflineChangesSchema,
} from "./shared";

async function requireInstallationEditor() {
	const session = await requireSession();

	if (!canEditInstallation(session.role)) {
		throw new Error("Недостаточно прав для редактирования монтажа.");
	}

	return session;
}

export const getInstallationBoardData = createServerFn({ method: "GET" }).handler(async () => {
	await requireSession();
	const { getActiveInstallationBoardData } = await import("./queries.server");
	return getActiveInstallationBoardData();
});

export const getInstallationBoardUpdate = createServerFn({ method: "GET" })
	.validator(installationBoardRevisionSchema)
	.handler(async ({ data }) => {
		await requireSession();
		// Keep the PostgreSQL implementation inside the server handler, as with the full read above.
		const { getActiveInstallationBoardData } = await import("./queries.server");
		return getActiveInstallationBoardData(data);
	});

export const getInstallationImportSnapshot = createServerFn({ method: "GET" }).handler(async () => {
	await requireInstallationEditor();
	const { getActiveInstallationImportSnapshot } = await import("./queries.server");
	return getActiveInstallationImportSnapshot();
});

export const uploadInstallationWorkbook = createServerFn({ method: "POST" })
	.validator((input: FormData) => input)
	.handler(async ({ data }) => {
		const session = await requireInstallationEditor();
		const { importInstallationWorkbookFromFormData } = await import("./import.server");

		return importInstallationWorkbookFromFormData(data, session);
	});

export const uploadInstallationPhoto = createServerFn({ method: "POST" })
	.validator((input: FormData) => input)
	.handler(async ({ data }) => {
		const session = await requireInstallationEditor();
		const { archiveInstallationPhoto } = await import("@/lib/installation-photo/uploads.server");
		return archiveInstallationPhoto(data, session);
	});

export const uploadInstallationCableBase = createServerFn({ method: "POST" })
	.validator((input: FormData) => input)
	.handler(async ({ data }) => {
		const session = await requireInstallationEditor();
		const { importInstallationCableBaseFromFormData } = await import("./import.server");

		return importInstallationCableBaseFromFormData(data, session);
	});

export const uploadInstallationProgressWorkbooks = createServerFn({ method: "POST" })
	.validator((input: FormData) => input)
	.handler(async ({ data }) => {
		const session = await requireInstallationEditor();
		const { importInstallationProgressFromFormData } = await import("./progress-import.server");

		return importInstallationProgressFromFormData(data, session);
	});

export const saveInstallationKks = createServerFn({ method: "POST" })
	.validator(saveInstallationKksSchema)
	.handler(async ({ data }) => {
		const session = await requireInstallationEditor();
		const { saveInstallationKksState } = await import("./mutations.server");

		return saveInstallationKksState(data, session);
	});

export const submitInstallationOfflineChanges = createServerFn({ method: "POST" })
	.validator(submitInstallationOfflineChangesSchema)
	.handler(async ({ data }) => {
		const session = await requireInstallationEditor();
		const { submitInstallationOfflineChanges } = await import("./mutations.server");

		return submitInstallationOfflineChanges(data, session);
	});

export const applyInstallationPendingGroup = createServerFn({ method: "POST" })
	.validator(applyInstallationPendingGroupSchema)
	.handler(async ({ data }) => {
		const session = await requireInstallationEditor();
		const { applyInstallationPendingGroup } = await import("./mutations.server");

		return applyInstallationPendingGroup(data, session);
	});
