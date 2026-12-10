import { afterEach, expect, it, mock } from "bun:test";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { InstallationImportPanel } from "./installation-import-panel";

afterEach(cleanup);

it("accepts the cable base and progress files on the first installation import", async () => {
	const upload = mock(async () => true);
	render(
		<InstallationImportPanel
			canEdit
			importing={false}
			importingBase={false}
			importingProgress={false}
			snapshot={null}
			onUpload={upload}
			onBaseUpload={mock(async () => true)}
			onProgressUpload={mock(async () => true)}
		/>
	);
	const primary = new File(["primary"], "cards.xlsx");
	const base = new File(["base"], "base.xlsx");
	const progress = [new File(["progress1"], "first.xlsx"), new File(["progress2"], "second.xlsx")];
	const progressInput = screen.getByLabelText("Файлы выполненных работ") as HTMLInputElement;
	expect(progressInput.disabled).toBe(false);
	const baseInput = screen.getByLabelText("База кабелей для контроля") as HTMLInputElement;
	expect(baseInput.disabled).toBe(false);
	const submit = screen.getByRole("button", { name: "Импортировать монтаж" }) as HTMLButtonElement;
	expect(submit.disabled).toBe(true);
	fireEvent.change(baseInput, { target: { files: [base] } });
	fireEvent.change(progressInput, { target: { files: progress } });
	fireEvent.change(screen.getByLabelText("Файл первоочередных карточек"), { target: { files: [primary] } });
	fireEvent.click(submit);
	await waitFor(() => expect(upload).toHaveBeenCalledWith(primary, base, progress, ""));
});

it("keeps a failed progress selection and submits both separate forms for an existing installation", async () => {
	const uploadBase = mock(async (_file: File) => true);
	const uploadProgress = mock(async (_files: File[]) => true).mockResolvedValueOnce(false);
	render(
		<InstallationImportPanel
			canEdit
			importing={false}
			importingBase={false}
			importingProgress={false}
			snapshot={{
				id: "snapshot-id",
				fileName: "cards.xlsx",
				fileType: "xlsx",
				rowCount: 1,
				groupCount: 1,
				kksCount: 1,
				cableCount: 1,
				mechanismCount: 0,
				baseMatchedCount: 0,
				baseDoneCount: 0,
				createdAt: "2026-12-10T00:00:00Z",
			}}
			onUpload={mock(async () => true)}
			onBaseUpload={uploadBase}
			onProgressUpload={uploadProgress}
		/>
	);
	const base = new File(["base"], "base.xlsx");
	const progress = [new File(["progress"], "progress.xlsx")];
	fireEvent.change(screen.getAllByLabelText("База кабелей для контроля")[1]!, { target: { files: [base] } });
	fireEvent.click(screen.getByRole("button", { name: "Загрузить базу контроля" }));
	await waitFor(() => expect(uploadBase).toHaveBeenCalledWith(base));

	fireEvent.change(screen.getByLabelText("Файлы выполненных работ"), { target: { files: progress } });
	fireEvent.change(screen.getByLabelText("Комментарий к импорту"), {
		target: { value: "Работы второй смены" },
	});
	const submit = screen.getByRole("button", { name: "Загрузить выполненные работы" }) as HTMLButtonElement;
	fireEvent.click(submit);
	await waitFor(() => expect(uploadProgress).toHaveBeenCalledTimes(1));
	expect(submit.disabled).toBe(false);
	fireEvent.click(submit);
	await waitFor(() => expect(uploadProgress).toHaveBeenLastCalledWith(progress, "Работы второй смены"));
	await waitFor(() => expect(submit.disabled).toBe(true));
});

it("sends an optional comment with the first installation progress files", async () => {
	const upload = mock(async () => true);
	render(
		<InstallationImportPanel
			canEdit
			importing={false}
			importingBase={false}
			importingProgress={false}
			snapshot={null}
			onUpload={upload}
			onBaseUpload={mock(async () => true)}
			onProgressUpload={mock(async () => true)}
		/>
	);
	const primary = new File(["primary"], "cards.xlsx");
	const progress = [new File(["progress"], "completed.xlsx")];
	fireEvent.change(screen.getByLabelText("Файлы выполненных работ"), { target: { files: progress } });
	fireEvent.change(screen.getByLabelText("Комментарий к импорту"), {
		target: { value: "Работы второй смены" },
	});
	fireEvent.change(screen.getByLabelText("Файл первоочередных карточек"), { target: { files: [primary] } });
	fireEvent.click(screen.getByRole("button", { name: "Импортировать монтаж" }));
	await waitFor(() => expect(upload).toHaveBeenCalledWith(primary, null, progress, "Работы второй смены"));
});
