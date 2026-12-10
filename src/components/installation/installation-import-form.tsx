"use client";

import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import {
	uploadInstallationCableBase,
	uploadInstallationProgressWorkbooks,
	uploadInstallationWorkbook,
} from "@/lib/installation/functions";
import type { InstallationSnapshotView } from "@/lib/installation/shared";

import { InstallationImportPanel } from "./installation-import-panel";

export function InstallationImportForm({ snapshot }: { snapshot: InstallationSnapshotView | null }) {
	const router = useRouter();
	const [importing, setImporting] = useState(false);
	const [importingBase, setImportingBase] = useState(false);
	const [importingProgress, setImportingProgress] = useState(false);

	async function handleUpload(file: File, baseFile: File | null, progressFiles: File[], comment: string) {
		setImporting(true);

		try {
			const formData = new FormData();
			formData.set("file", file);
			if (baseFile) formData.set("baseFile", baseFile);
			for (const progressFile of progressFiles) formData.append("progressFiles", progressFile);
			if (comment.trim()) formData.set("importComment", comment);

			const result = await uploadInstallationWorkbook({ data: formData });

			await router.invalidate();
			toast.success(`Монтаж импортирован: ${result.kksCount} KKS, ${result.groupCount} групп.`);
			return true;
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось импортировать монтаж.");
			return false;
		} finally {
			setImporting(false);
		}
	}

	async function handleProgressUpload(files: File[], comment: string) {
		setImportingProgress(true);

		try {
			const formData = new FormData();

			for (const file of files) {
				formData.append("files", file);
			}

			if (comment.trim()) formData.set("importComment", comment);
			const result = await uploadInstallationProgressWorkbooks({ data: formData });

			await router.invalidate();
			toast.success(
				`Выполненные работы загружены: найдено ${result.matchedCableCount}, обновлено ${result.changedCableCount}.`
			);
			return true;
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось загрузить выполненные работы.");
			return false;
		} finally {
			setImportingProgress(false);
		}
	}

	async function handleBaseUpload(file: File) {
		setImportingBase(true);

		try {
			const formData = new FormData();
			formData.set("file", file);

			const result = await uploadInstallationCableBase({ data: formData });

			await router.invalidate();
			toast.success(
				`База контроля загружена: найдено ${result.matchedCableCount}, готово ${result.baseDoneCount}, обновлено ${result.changedCableCount}.`
			);
			return true;
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось загрузить базу контроля кабелей.");
			return false;
		} finally {
			setImportingBase(false);
		}
	}

	return (
		<InstallationImportPanel
			canEdit
			importing={importing}
			importingBase={importingBase}
			importingProgress={importingProgress}
			snapshot={snapshot}
			onBaseUpload={handleBaseUpload}
			onUpload={handleUpload}
			onProgressUpload={handleProgressUpload}
		/>
	);
}
