import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import * as documentOcr from "@/lib/cable-map/document-ocr";
import * as cachedOcr from "@/lib/cable-map/document-ocr-cache";
import { clearDocumentOcrJobs } from "@/lib/cable-map/document-ocr-job";

const { documentCableRowSchema } = await import("@/lib/cable-map/task-documents");
const reread = mock(async () => ({ preview: "data:image/png;base64,AA==", labels: ["1HX98K173"] }));
const recognizeDocument = mock<typeof documentOcr.recognizeTaskDocument>(
	async (_file, onPage, onProgress) => {
		onProgress("Подготовка страниц PDF", 1);
		onPage({
			page: 1,
			preview: "",
			rotation: 0,
			text: "1HX98K176 +",
			rows: [documentCableRowSchema.parse({ page: 1, cableLabel: "1HX98K176", completed: true })],
			error: null,
		});
	}
);
let cacheSpy: ReturnType<typeof spyOn<typeof cachedOcr, "recognizeCachedTaskDocument">>;
let recognizeSpy: ReturnType<typeof spyOn<typeof documentOcr, "recognizeTaskDocument">>;
let rereadSpy: ReturnType<typeof spyOn<typeof documentOcr, "rereadDocumentRow">>;
beforeEach(() => {
	cacheSpy = spyOn(cachedOcr, "recognizeCachedTaskDocument").mockImplementation(
		async (_owner, file, onPage, onProgress, signal, rotation, engine) => {
			await documentOcr.recognizeTaskDocument(file, onPage, onProgress, signal, rotation, engine);
			return false;
		}
	);
	recognizeSpy = spyOn(documentOcr, "recognizeTaskDocument").mockImplementation(recognizeDocument);
	rereadSpy = spyOn(documentOcr, "rereadDocumentRow").mockImplementation(reread);
});
const analyzeCableTaskList = mock();
const uploadCableTaskList = mock();
const attach = mock(async (_request: { data: FormData }) => ({ id: "event-id", reused: false }));
mock.module("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: mock() }) }));
mock.module("@/lib/cable-map/functions", () => ({
	analyzeCableTaskList,
	attachKanbanFile: attach,
	downloadKanbanFile: mock(),
	uploadCableTaskList,
	seedKanbanDemo: mock(),
}));

const { CableTaskImportCard } = await import("./cable-task-import-card");

const { TaskAttachments } = await import("./task-attachments");
afterEach(() => {
	cleanup();
	for (const ownerId of ["user-1", "reader", "user-id"]) clearDocumentOcrJobs(ownerId);
	cacheSpy?.mockRestore();
	recognizeSpy?.mockRestore();
	rereadSpy?.mockRestore();
	mock.clearAllMocks();
});

describe("task import warnings", () => {
	it("shows the selected cable, differences and skipped sheets while allowing import", async () => {
		analyzeCableTaskList.mockResolvedValue({
			fileName: "priority.xlsx",
			totalCount: 1,
			matchedCount: 1,
			missing: [],
			ambiguous: [],
			documentReview: [],
			baseCount: 10,
			allowedStages: ["formed"],
			warnings: [
				{
					sheetName: "ЭЦ",
					rowIndex: 3,
					cableId: "cable-1",
					cableLabel: "1BV13-200",
					cableJournal: "А-218495",
					cableNumber: "1.0001",
					differences: [{ field: "Журнал", source: "Другой журнал", matched: "А-218495" }],
				},
			],
			skippedSheets: [{ sheetName: "Пуск", cablePositionCount: 2 }],
		});
		render(
			<CableTaskImportCard session={{ id: "user-1", login: "tester", role: "user", department: "tai" }} />
		);
		fireEvent.click(screen.getByRole("button", { name: "Сформировать задание" }));
		fireEvent.change(screen.getByLabelText("Список кабелей (как в кабельном журнале)"), {
			target: { files: [new File(["workbook"], "priority.xlsx")] },
		});
		fireEvent.click(screen.getByRole("button", { name: "Анализировать файл" }));
		await screen.findByText(/ЭЦ, строка 3: связь с кабелем 1BV13-200/);
		expect(screen.getByText(/Журнал: в файле «Другой журнал», в базе «А-218495»/)).toBeTruthy();
		expect(screen.getByText(/Пуск: заполненных позиций в колонках кабеля — 2/)).toBeTruthy();
		expect((screen.getByRole("button", { name: "Подтвердить импорт" }) as HTMLButtonElement).disabled).toBe(
			false
		);
	});
});

it("keeps the original marking until a reviewed proposal is explicitly selected", async () => {
	analyzeCableTaskList.mockResolvedValue({
		fileName: "task.pdf",
		totalCount: 1,
		matchedCount: 0,
		missing: ["1HX98K176"],
		ambiguous: [],
		documentReview: [{ rowIndex: 1, suggestedLabel: "1HX98K178" }],
		baseCount: 10,
		allowedStages: ["formed"],
		warnings: [],
		skippedSheets: [],
	});
	render(
		<CableTaskImportCard session={{ id: "reader", login: "tester", role: "user", department: "tai" }} />
	);
	fireEvent.click(screen.getByRole("button", { name: "Сформировать задание" }));
	fireEvent.change(screen.getByLabelText("Список кабелей (как в кабельном журнале)"), {
		target: { files: [new File(["%PDF-1.7"], "task.pdf")] },
	});
	fireEvent.click(screen.getByRole("button", { name: "Распознать PDF / скан" }));
	const label = (await screen.findByLabelText("Маркировка / KKS, строка 1")) as HTMLInputElement;
	fireEvent.click(screen.getByRole("button", { name: "Строки и выполнение проверены" }));
	const analyze = screen.getByRole("button", { name: "Анализировать файл" }) as HTMLButtonElement;
	fireEvent.click(analyze);
	const dbHint = (await screen.findByRole("button", { name: "Из базы: 1HX98K178" })) as HTMLButtonElement;
	expect(dbHint.disabled).toBe(true);
	fireEvent.click(screen.getByRole("button", { name: "Перечитать несовпавшие строки" }));
	const obtained = await screen.findByRole("button", { name: "Из фрагмента: 1HX98K173" });
	expect(label.value).toBe("1HX98K176");
	fireEvent.click(obtained);
	expect(label.value).toBe("1HX98K173");
	expect(analyze.disabled).toBe(true);
	fireEvent.click(screen.getByRole("button", { name: "Строки и выполнение проверены" }));
	await act(async () => fireEvent.click(analyze));
	const lastRequest = analyzeCableTaskList.mock.calls.at(-1)?.[0] as { data: FormData };
	expect(JSON.parse(String(lastRequest.data.get("reviewedRows")))[0].cableLabel).toBe("1HX98K173");
});

it("reports completed pages instead of a single OCR pass and keeps the count on cancellation", async () => {
	const ready = Promise.withResolvers<void>();
	const finish = Promise.withResolvers<void>();
	recognizeDocument.mockImplementationOnce(async (_file, onPage, onProgress) => {
		onProgress("Подготовка страниц PDF", 3);
		onPage({
			page: 1,
			preview: "",
			rotation: 90,
			text: "",
			rows: [],
			error: "Не удалось прочитать страницу",
		});
		onProgress("Страница 2, 90°: 80%");
		ready.resolve();
		await finish.promise;
	});
	render(
		<CableTaskImportCard session={{ id: "reader", login: "tester", role: "user", department: "tai" }} />
	);
	fireEvent.click(screen.getByRole("button", { name: "Сформировать задание" }));
	fireEvent.change(screen.getByLabelText("Список кабелей (как в кабельном журнале)"), {
		target: { files: [new File(["%PDF-1.7"], "progress.pdf")] },
	});
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Распознать PDF / скан" }));
		await ready.promise;
	});
	const progress = screen.getByRole("progressbar", { name: "Распознавание документа" });
	expect(progress.getAttribute("aria-valuenow")).toBe("33");
	expect(progress.getAttribute("aria-valuetext")).toBe("1 из 3 страниц");
	fireEvent.click(screen.getByRole("button", { name: "Отменить распознавание" }));
	await act(async () => finish.resolve());
	expect(await screen.findByText(/Распознавание отменено.*1 из 3 страниц/)).toBeTruthy();
	expect(screen.queryByRole("progressbar", { name: "Распознавание документа" })).toBeNull();
});

it("uploads into the current mounting card without calling a list-import action", async () => {
	const refresh = mock(async () => undefined);
	render(
		<TaskAttachments
			listId="list-id"
			status="in_progress"
			session={{ id: "user-id", role: "user", login: "tester", department: "skm" }}
			attachments={[]}
			onChange={refresh}
		/>
	);
	fireEvent.change(screen.getByLabelText("Прикрепить PDF или скан"), {
		target: { files: [new File(["%PDF-1.7"], "task.pdf")] },
	});
	fireEvent.click(screen.getByRole("checkbox", { name: "Распознать кабели и отметки выполнения" }));
	fireEvent.click(screen.getByRole("button", { name: "Прикрепить файл" }));
	await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
	const request = attach.mock.calls[0]![0] as unknown as { data: FormData };
	expect(request.data.get("listId")).toBe("list-id");
	expect((request.data.get("file") as File).name).toBe("task.pdf");
});

it("hides upload in another column while keeping existing attachments visible", () => {
	render(
		<TaskAttachments
			listId="list-id"
			status="adjustment"
			session={{ id: "user-id", role: "super-admin", login: "tester", department: "skm" }}
			attachments={[{ id: "attachment", fileName: "scan.pdf", sizeBytes: 512 }]}
			onChange={async () => undefined}
		/>
	);
	expect(screen.queryByLabelText("Прикрепить PDF или скан")).toBeNull();
	expect(screen.getByRole("button", { name: "scan.pdf · 1 КБ" })).toBeTruthy();
	expect(attach).not.toHaveBeenCalled();
});

it("requires completion review and sends corrected flags to the existing card", async () => {
	const refresh = mock(async () => undefined);
	render(
		<TaskAttachments
			listId="list-id"
			status="in_progress"
			session={{ id: "user-id", role: "user", login: "tester", department: "skm" }}
			attachments={[]}
			onChange={refresh}
		/>
	);
	fireEvent.change(screen.getByLabelText("Прикрепить PDF или скан"), {
		target: { files: [new File(["%PDF-1.7"], "task.pdf")] },
	});
	const save = screen.getByRole("button", { name: "Сохранить файл и выполнение" }) as HTMLButtonElement;
	expect(save.disabled).toBe(true);
	const engine = screen.getByRole("combobox", { name: "Движок распознавания" }) as HTMLSelectElement;
	expect(engine.value).toBe("paddle");
	fireEvent.change(engine, { target: { value: "tesseract" } });
	fireEvent.click(screen.getByRole("button", { name: "Распознать PDF / скан" }));
	const completed = (await screen.findByRole("checkbox", { name: "Выполнен, строка 1" })) as HTMLInputElement;
	expect(recognizeDocument.mock.calls[0]?.[5]).toBe("tesseract");
	expect(completed.checked).toBe(true);
	fireEvent.click(screen.getByRole("button", { name: "Строки и выполнение проверены" }));
	expect(save.disabled).toBe(false);
	fireEvent.click(completed);
	fireEvent.click(screen.getByRole("button", { name: "Детали строки 1" }));
	fireEvent.change(screen.getByLabelText("№ кабеля, строка 1"), { target: { value: "1292" } });
	expect(save.disabled).toBe(true);
	fireEvent.click(screen.getByRole("button", { name: "Строки и выполнение проверены" }));
	fireEvent.click(save);
	await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
	const request = attach.mock.calls[0]![0];
	expect(JSON.parse(request.data.get("reviewedRows") as string)[0]).toMatchObject({
		completed: false,
		cableNumber: "1292",
	});
	expect(request.data.get("listId")).toBe("list-id");
});

it("analyzes a manually entered cable and reports the other unreadable page", async () => {
	recognizeDocument.mockImplementationOnce(async (_file, onPage, onProgress) => {
		onProgress("Подготовка страниц PDF", 2);
		for (const page of [1, 2]) {
			onPage({ page, preview: "", rotation: 0, text: "", rows: [], error: "Страница не распознана" });
		}
	});
	analyzeCableTaskList.mockResolvedValue({
		fileName: "unreadable.pdf",
		totalCount: 2,
		matchedCount: 1,
		missing: [],
		ambiguous: [],
		documentReview: [],
		baseCount: 10,
		allowedStages: ["formed"],
		warnings: [],
		skippedSheets: [],
	});
	render(
		<CableTaskImportCard session={{ id: "reader", login: "tester", role: "user", department: "tai" }} />
	);
	fireEvent.click(screen.getByRole("button", { name: "Сформировать задание" }));
	fireEvent.change(screen.getByLabelText("Список кабелей (как в кабельном журнале)"), {
		target: { files: [new File(["%PDF-1.7"], "unreadable.pdf")] },
	});
	fireEvent.click(screen.getByRole("button", { name: "Распознать PDF / скан" }));
	await screen.findByText(/Распознавание закончено/);
	fireEvent.click(screen.getByText("Ввести ККС и выполнение вручную"));
	const add = screen.getByRole("button", { name: "Добавить строку вручную" }) as HTMLButtonElement;
	expect(add.disabled).toBe(true);
	fireEvent.change(screen.getByLabelText("ККС вручную"), { target: { value: " 1HX98K176 " } });
	expect(add.disabled).toBe(true);
	fireEvent.change(screen.getByLabelText("Статус выполнения вручную"), { target: { value: "completed" } });
	fireEvent.click(add);
	fireEvent.click(screen.getByRole("button", { name: "Строки и выполнение проверены" }));
	const analyze = screen.getByRole("button", { name: "Анализировать файл" }) as HTMLButtonElement;
	expect(analyze.disabled).toBe(false);
	await act(async () => fireEvent.click(analyze));
	const request = analyzeCableTaskList.mock.calls[0]?.[0] as { data: FormData };
	const rows = JSON.parse(String(request.data.get("reviewedRows")));
	expect(rows).toHaveLength(2);
	expect(rows[0]).toMatchObject({ page: 1, cableLabel: "1HX98K176", completed: true });
	expect(rows[1]).toMatchObject({ page: 2, cableLabel: "", completed: false });
});

it("uploads an attachment with manual completion when OCR could not open the file", async () => {
	recognizeDocument.mockRejectedValueOnce(new Error("Не удалось открыть PDF"));
	const refresh = mock(async () => undefined);
	render(
		<TaskAttachments
			listId="list-id"
			status="in_progress"
			session={{ id: "user-id", role: "user", login: "tester", department: "skm" }}
			attachments={[]}
			onChange={refresh}
		/>
	);
	fireEvent.change(screen.getByLabelText("Прикрепить PDF или скан"), {
		target: { files: [new File(["%PDF-1.7"], "unreadable.pdf")] },
	});
	fireEvent.click(screen.getByRole("button", { name: "Распознать PDF / скан" }));
	await screen.findByText("Не удалось открыть PDF");
	fireEvent.click(screen.getByText("Ввести ККС и выполнение вручную"));
	fireEvent.change(screen.getByLabelText("Страница ручного ввода"), { target: { value: "3" } });
	fireEvent.change(screen.getByLabelText("ККС вручную"), { target: { value: "1HX98K177" } });
	fireEvent.change(screen.getByLabelText("Статус выполнения вручную"), { target: { value: "pending" } });
	fireEvent.click(screen.getByRole("button", { name: "Добавить строку вручную" }));
	fireEvent.click(screen.getByRole("button", { name: "Строки и выполнение проверены" }));
	fireEvent.click(screen.getByRole("button", { name: "Сохранить файл и выполнение" }));
	await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
	expect(JSON.parse(String(attach.mock.calls[0]![0].data.get("reviewedRows")))).toMatchObject([
		{ page: 3, cableLabel: "1HX98K177", completed: false },
	]);
});

it("continues OCR while the Kanban page is unmounted and restores the result on return", async () => {
	const started = Promise.withResolvers<AbortSignal>();
	const nextPage = Promise.withResolvers<void>();
	recognizeDocument.mockImplementationOnce(async (_file, onPage, onProgress, signal) => {
		const readPage = (page: number, cableLabel: string) =>
			onPage({
				page,
				preview: "",
				rotation: 0,
				text: cableLabel,
				rows: [documentCableRowSchema.parse({ page, cableLabel, completed: true })],
				error: null,
			});
		onProgress("Подготовка страниц PDF", 2);
		readPage(1, "1HX98K176");
		started.resolve(signal);
		await nextPage.promise;
		signal.throwIfAborted();
		readPage(2, "1HX98K177");
	});
	const form = (
		<CableTaskImportCard session={{ id: "reader", login: "tester", role: "user", department: "tai" }} />
	);
	const screenState = render(form);
	fireEvent.click(screen.getByRole("button", { name: "Сформировать задание" }));
	fireEvent.change(screen.getByLabelText("Список кабелей (как в кабельном журнале)"), {
		target: { files: [new File(["%PDF-1.7"], "continue.pdf")] },
	});
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Распознать PDF / скан" }));
		await started.promise;
	});
	screenState.rerender(<div>Другая вкладка приложения</div>);
	const aborted = (await started.promise).aborted;
	screenState.rerender(form);
	fireEvent.click(screen.getByRole("button", { name: "Сформировать задание" }));
	const progress = screen.queryByRole("progressbar", { name: "Распознавание документа" });
	const restoredProgress = progress?.getAttribute("aria-valuetext");
	screenState.rerender(<div>Другая вкладка приложения</div>);
	await act(async () => nextPage.resolve());
	expect(aborted).toBe(false);
	expect(restoredProgress).toBe("1 из 2 страниц");
	screenState.rerender(form);
	fireEvent.click(screen.getByRole("button", { name: "Сформировать задание" }));
	expect(((await screen.findByLabelText("Маркировка / KKS, строка 1")) as HTMLInputElement).value).toBe(
		"1HX98K176"
	);
	expect((screen.getByLabelText("Маркировка / KKS, строка 2") as HTMLInputElement).value).toBe("1HX98K177");
	expect(recognizeDocument).toHaveBeenCalledTimes(1);
	fireEvent.change(screen.getByLabelText("Список кабелей (как в кабельном журнале)"), {
		target: { files: [new File(["%PDF-1.7"], "replacement.pdf")] },
	});
	expect(screen.queryByLabelText("Маркировка / KKS, строка 1")).toBeNull();
});

it("restores a closed attachment draft only for its card and clears it on account cleanup", async () => {
	const form = (listId: string) => (
		<TaskAttachments
			key={listId}
			listId={listId}
			status="in_progress"
			session={{ id: "user-id", role: "user", login: "tester", department: "skm" }}
			attachments={[]}
			onChange={async () => undefined}
		/>
	);
	const screenState = render(form("card-1"));
	fireEvent.change(screen.getByLabelText("Прикрепить PDF или скан"), {
		target: { files: [new File(["%PDF-1.7"], "attachment.pdf")] },
	});
	fireEvent.click(screen.getByRole("button", { name: "Распознать PDF / скан" }));
	await screen.findByText(/Распознавание закончено/);

	screenState.rerender(form("card-2"));
	expect(screen.queryByText("Документ: attachment.pdf")).toBeNull();

	screenState.rerender(form("card-1"));
	expect(screen.getByText("Документ: attachment.pdf")).toBeTruthy();
	expect(screen.getByLabelText("Маркировка / KKS, строка 1")).toBeTruthy();
	act(() => clearDocumentOcrJobs("user-id"));
	expect(screen.queryByText("Документ: attachment.pdf")).toBeNull();
});

it("sends the column and comment selected after scan analysis when importing the list", async () => {
	analyzeCableTaskList.mockResolvedValueOnce({
		fileName: "task.pdf",
		totalCount: 1,
		matchedCount: 1,
		missing: [],
		ambiguous: [],
		documentReview: [],
		baseCount: 10,
		allowedStages: ["formed", "curator_review"],
		warnings: [],
		skippedSheets: [],
	});
	uploadCableTaskList.mockResolvedValueOnce({
		id: "curator-list",
		reused: false,
		matchedCount: 1,
		missingCount: 0,
		ambiguousCount: 0,
	});
	render(
		<CableTaskImportCard session={{ id: "reader", login: "tester", role: "user", department: "tai" }} />
	);
	fireEvent.click(screen.getByRole("button", { name: "Сформировать задание" }));
	fireEvent.change(screen.getByLabelText("Список кабелей (как в кабельном журнале)"), {
		target: { files: [new File(["%PDF-1.7"], "task.pdf")] },
	});
	fireEvent.click(screen.getByRole("button", { name: "Распознать PDF / скан" }));
	await screen.findByLabelText("Маркировка / KKS, строка 1");
	fireEvent.click(screen.getByRole("button", { name: "Строки и выполнение проверены" }));
	fireEvent.click(screen.getByRole("button", { name: "Анализировать файл" }));
	const select = await screen.findByLabelText("Куда добавить загруженный список");
	fireEvent.change(select, { target: { value: "curator_review" } });
	fireEvent.change(screen.getByLabelText("Комментарий к импорту"), {
		target: { value: "Монтаж второй смены" },
	});
	await act(async () => fireEvent.click(screen.getByRole("button", { name: "Подтвердить импорт" })));
	const request = uploadCableTaskList.mock.calls[0]?.[0] as { data: FormData };
	expect(request.data.get("stage")).toBe("curator_review");
	expect(request.data.get("importComment")).toBe("Монтаж второй смены");
	window.location.hash = "";
});

it.each([
	["29.02.2028", "2028-02-29"],
	["29.02.2027", null],
	["", null],
])("imports a workbook with deadline %j as %j", async (input, expected) => {
	analyzeCableTaskList.mockResolvedValueOnce({
		totalCount: 1,
		matchedCount: 1,
		missing: [],
		ambiguous: [],
		documentReview: [],
		baseCount: 1,
		allowedStages: ["formed"],
		warnings: [],
		skippedSheets: [],
	});
	uploadCableTaskList.mockResolvedValueOnce({
		id: "deadline-list",
		reused: false,
		matchedCount: 1,
		missingCount: 0,
		ambiguousCount: 0,
	});
	render(
		<CableTaskImportCard session={{ id: "reader", login: "tester", role: "user", department: "tai" }} />
	);
	fireEvent.click(screen.getByRole("button", { name: "Сформировать задание" }));
	const deadline = screen.getByLabelText("Плановый срок (необязательно)");
	fireEvent.change(deadline, { target: { value: "30.12.2026" } });
	fireEvent.change(deadline, { target: { value: input } });
	expect(deadline.getAttribute("aria-invalid")).toBe(input ? String(expected === null) : null);

	fireEvent.change(screen.getByLabelText("Список кабелей (как в кабельном журнале)"), {
		target: { files: [new File(["workbook"], "priority.xlsx")] },
	});
	fireEvent.click(screen.getByRole("button", { name: "Анализировать файл" }));
	const confirm = await screen.findByRole("button", { name: "Подтвердить импорт" });
	await act(async () => fireEvent.click(confirm));
	const request = uploadCableTaskList.mock.calls[0]?.[0] as { data: FormData };
	expect(request.data.get("deadline")).toBe(expected);
	window.location.hash = "";
});
