"use client";

import { useRouter } from "@tanstack/react-router";
import { format, isValid, parse } from "date-fns";
import { ru } from "date-fns/locale";
import { CalendarIcon, FileSearchIcon, LoaderCircleIcon, UploadIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { AuthSession } from "@/lib/auth/shared";
import { departmentLabels } from "@/lib/auth/shared";
import { useDocumentOcrJob } from "@/lib/cable-map/document-ocr-job";
import { analyzeCableTaskList, seedKanbanDemo, uploadCableTaskList } from "@/lib/cable-map/functions";
import type { PriorityListKanbanStatus, TaskPriority } from "@/lib/cable-map/shared";
import {
	type DocumentCableRow,
	getTaskDocumentImportStages,
	getTaskDocumentStage,
	isTaskDocument,
} from "@/lib/cable-map/task-documents";
import { importCommentMaxLength } from "@/lib/import-comment";

import { DocumentRecognition } from "./document-recognition";
import type { DocumentReviewItem } from "./document-row-review";

const stageLabels: Record<PriorityListKanbanStatus, string> = {
	formed: "Задачи заказчика",
	in_progress: "В монтаже",
	curator_review: "На проверку куратору",
	adjustment: "Список в наладке",
	done: "Список выполнен",
};

type Analysis = Awaited<ReturnType<typeof analyzeCableTaskList>>;

const deadlinePattern = "dd.MM.yyyy";

function parseDeadline(value: string) {
	if (!value) return undefined;
	const date = parse(value, deadlinePattern, new Date());
	return isValid(date) && format(date, deadlinePattern) === value ? date : undefined;
}

function TaskDeadlineField({
	value,
	date,
	disabled,
	onChange,
}: {
	value: string;
	date: Date | undefined;
	disabled: boolean;
	onChange: (value: string) => void;
}) {
	const [open, setOpen] = useState(false);

	return (
		<Field>
			<FieldLabel htmlFor="cable-task-deadline">Плановый срок (необязательно)</FieldLabel>
			<div className="relative">
				<Input
					id="cable-task-deadline"
					value={value}
					placeholder="дд.мм.гггг"
					inputMode="numeric"
					className="pr-9 pointer-coarse:pr-12"
					aria-invalid={value ? !date : undefined}
					onChange={(event) => onChange(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "ArrowDown") {
							event.preventDefault();
							setOpen(true);
						}
					}}
					disabled={disabled}
				/>
				<Popover open={open} onOpenChange={setOpen}>
					<PopoverTrigger asChild>
						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							className="absolute top-0 right-0 pointer-coarse:size-11"
							disabled={disabled}
							aria-label="Выбрать плановый срок">
							<CalendarIcon />
						</Button>
					</PopoverTrigger>
					<PopoverContent
						align="end"
						collisionPadding={8}
						className="z-[121] max-h-(--radix-popover-content-available-height) w-auto max-w-[calc(100vw-1rem)] overflow-auto overscroll-contain p-0">
						<Calendar
							className="pointer-coarse:[--cell-size:min(2.75rem,calc((100vw-2rem)/7))]"
							mode="single"
							locale={ru}
							selected={date}
							onSelect={(selectedDate) => {
								if (!selectedDate) return;
								onChange(format(selectedDate, deadlinePattern));
								setOpen(false);
							}}
						/>
					</PopoverContent>
				</Popover>
			</div>
		</Field>
	);
}

function TaskImportAnalysisSummary({
	analysis,
	hasProblemPositions,
}: {
	analysis: Analysis;
	hasProblemPositions: boolean;
}) {
	return (
		<>
			<div className="flex flex-wrap gap-2">
				<Badge>
					Найдено: {analysis.matchedCount} из {analysis.totalCount}
				</Badge>
				<Badge variant="outline">Не найдено: {analysis.missing.length}</Badge>
				<Badge variant="outline">Неоднозначно: {analysis.ambiguous.length}</Badge>
				<Badge variant="secondary">Генеральная база: {analysis.baseCount}</Badge>
				{analysis.warnings.length > 0 ? (
					<Badge variant="outline">Связи с расхождениями: {analysis.warnings.length}</Badge>
				) : null}
			</div>
			{analysis.rowErrors?.length ? (
				<details className="rounded border p-2" open>
					<summary className="cursor-pointer pointer-coarse:min-h-11">
						Ошибки распознавания · {analysis.rowErrors.length}
					</summary>
					<ul className="max-h-56 overflow-auto pl-2">
						{analysis.rowErrors.map((row, index) => (
							<li key={index}>
								{row.sheetName ? `${row.sheetName}, ` : ""}
								{row.rowIndex === null ? "строка не определена" : `строка ${row.rowIndex}`} —{" "}
								{row.kind === "mark" ? "Плюс" : "ККС / номер"}: {row.reason}
							</li>
						))}
					</ul>
				</details>
			) : null}

			{analysis.warnings.length > 0 ? (
				<div className="rounded border border-amber-300 bg-amber-50 p-2 text-amber-900">
					<p className="font-medium">
						Проверьте найденные связи: данные файла отличаются от базы. Эти кабели попадут в задание.
					</p>
					<ul className="mt-2 list-disc pl-5">
						{analysis.warnings.map((warning, index) => (
							<li key={`${warning.cableId}-${index}`}>
								{warning.sheetName ? `${warning.sheetName}, ` : ""}строка {warning.rowIndex}: связь с кабелем{" "}
								{warning.cableLabel}, журнал {warning.cableJournal || "—"}, нитка {warning.cableNumber || "—"}
								.{" "}
								{warning.differences
									.map(
										(difference) =>
											`${difference.field}: в файле «${difference.source}», в базе «${difference.matched}»`
									)
									.join("; ")}
								.
							</li>
						))}
					</ul>
				</div>
			) : null}
			{analysis.skippedSheets.length > 0 ? (
				<div className="rounded border border-amber-300 bg-amber-50 p-2 text-amber-900">
					<p className="font-medium">
						Пропущены листы без журнала, номера или направления. Их позиции не учтены в анализе и не попадут в
						задание.
					</p>
					<ul className="mt-2 list-disc pl-5">
						{analysis.skippedSheets.map((sheet) => (
							<li key={sheet.sheetName}>
								{sheet.sheetName}: заполненных позиций в колонках кабеля — {sheet.cablePositionCount}.
							</li>
						))}
					</ul>
				</div>
			) : null}
			{hasProblemPositions ? (
				<details className="rounded border bg-background p-2">
					<summary className="cursor-pointer pointer-coarse:min-h-11 font-medium">
						Проблемные позиции не попадут в карточку. Найденные можно импортировать.
					</summary>
					{analysis.missing.length > 0 ? (
						<div className="mt-2">Не найдены: {analysis.missing.join(", ")}</div>
					) : null}
					{analysis.ambiguous.length > 0 ? (
						<div className="mt-2">Неоднозначны: {analysis.ambiguous.join(", ")}</div>
					) : null}
				</details>
			) : null}
		</>
	);
}

function createTaskFileData(file: File, reviewedRows: DocumentCableRow[] | null) {
	const formData = new FormData();
	formData.set("file", file);
	if (reviewedRows) formData.set("reviewedRows", JSON.stringify(reviewedRows));
	return formData;
}

export function CableTaskImportCard({ session }: { session: AuthSession }) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const ocr = useDocumentOcrJob(session.id);
	const [selectedFile, setFile] = useState<File | null>(null);
	const file = selectedFile ?? ocr.job?.file ?? null;
	const [fileRevision, setFileRevision] = useState(0);
	const [rereadingDocument, setRereadingDocument] = useState(false);
	const recognizingDocument = Boolean(ocr.job?.running || rereadingDocument);
	const [reviewedRows, setReviewedRows] = useState<DocumentCableRow[] | null>(null);
	const scan = Boolean(file && isTaskDocument(file));
	const canImportScan = getTaskDocumentImportStages(session).length > 0;
	const [analysis, setAnalysis] = useState<Analysis | null>(null);
	const [documentReview, setDocumentReview] = useState<DocumentReviewItem[]>([]);
	const [stage, setStage] = useState<PriorityListKanbanStatus>("formed");
	const [title, setTitle] = useState("");
	const [importComment, setImportComment] = useState("");
	const [priority, setPriority] = useState<TaskPriority>("normal");
	const [deadlineInput, setDeadlineInput] = useState("");
	const [analyzing, setAnalyzing] = useState(false);
	const [importing, setImporting] = useState(false);
	const busy = analyzing || importing;
	const hasProblemPositions = Boolean(
		analysis && (analysis.missing.length > 0 || analysis.ambiguous.length > 0)
	);
	const deadlineDate = parseDeadline(deadlineInput);

	async function analyze() {
		if (!file) {
			toast.error("Выберите таблицу, PDF или скан со списком кабелей.");
			return;
		}

		setAnalyzing(true);
		try {
			const result = await analyzeCableTaskList({ data: createTaskFileData(file, reviewedRows) });
			setAnalysis(result);
			setDocumentReview(
				result.documentReview.flatMap(({ rowIndex, suggestedLabel }) => {
					const row = reviewedRows?.[rowIndex - 1];
					return row ? [{ row, suggestedLabel }] : [];
				})
			);
			const defaultStage = scan ? getTaskDocumentStage(session) : null;
			setStage(
				defaultStage && result.allowedStages.includes(defaultStage)
					? defaultStage
					: (result.allowedStages[0] ?? "formed")
			);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось проанализировать список.");
		} finally {
			setAnalyzing(false);
		}
	}

	async function confirmImport() {
		if (!file || !analysis) return;
		if (!analysis.allowedStages.includes(stage)) {
			toast.error("Выберите разрешённый этап Kanban.");
			return;
		}

		setImporting(true);
		try {
			const formData = createTaskFileData(file, reviewedRows);
			formData.set("stage", stage);
			formData.set("title", title || file.name);
			formData.set("priority", priority);
			if (importComment.trim()) formData.set("importComment", importComment);
			if (deadlineDate) formData.set("deadline", format(deadlineDate, "yyyy-MM-dd"));
			const result = await uploadCableTaskList({ data: formData });
			await router.invalidate();
			window.location.hash = `kanban-task-${result.id}`;
			toast.success(
				result.reused
					? "Этот файл уже был импортирован: открыта существующая карточка."
					: `Создана карточка: ${result.matchedCount} кабелей, не найдено ${result.missingCount}, неоднозначно ${result.ambiguousCount}.`
			);
			setAnalysis(null);
			setFile(null);
			setImportComment("");
			ocr.clear();
			setDocumentReview([]);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось импортировать список.");
		} finally {
			setImporting(false);
		}
	}
	async function createDemo() {
		setImporting(true);
		try {
			const result = await seedKanbanDemo();
			await router.invalidate();
			toast.success(result.message);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось создать демонстрационные списки.");
		} finally {
			setImporting(false);
		}
	}

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (next || (!busy && !rereadingDocument)) setOpen(next);
			}}>
			<DialogTrigger asChild>
				<Button variant="outline">Сформировать задание</Button>
			</DialogTrigger>
			<DialogContent
				aria-describedby={undefined}
				showCloseButton={!busy && !rereadingDocument}
				className="sm:max-w-2xl lg:max-w-5xl">
				<DialogHeader className="pr-8">
					<DialogTitle>Сформировать задание</DialogTitle>
				</DialogHeader>
				<div className="min-w-0 space-y-5">
					<FieldGroup className="grid grid-cols-1 gap-4 lg:grid-cols-3">
						<Field>
							<FieldLabel htmlFor="cable-task-title">Название</FieldLabel>
							<Input
								id="cable-task-title"
								value={title}
								onChange={(event) => setTitle(event.target.value)}
								placeholder="По умолчанию — имя файла"
								disabled={busy}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="cable-task-priority">Приоритет</FieldLabel>
							<select
								className="h-9 min-w-0 max-w-full rounded-md border bg-background px-3"
								id="cable-task-priority"
								value={priority}
								onChange={(event) => setPriority(event.target.value as TaskPriority)}
								disabled={busy}>
								<option value="high">Первый / высокий</option>
								<option value="normal">Второй / обычный</option>
								<option value="low">Третий / низкий</option>
							</select>
						</Field>
						<TaskDeadlineField
							value={deadlineInput}
							date={deadlineDate}
							disabled={busy}
							onChange={setDeadlineInput}
						/>
						<Field className="rounded-xl border bg-muted/30 p-4 lg:col-span-3">
							<FieldLabel htmlFor="cable-task-file">Список кабелей (как в кабельном журнале)</FieldLabel>
							<Input
								id="cable-task-file"
								type="file"
								accept=".ods,.xlsx,.xls,.pdf,.png,.jpg,.jpeg"
								disabled={busy || recognizingDocument}
								onChange={(event) => {
									ocr.clear();
									setFileRevision((previous) => previous + 1);
									setFile(event.target.files?.[0] ?? null);
									setImportComment("");
									setAnalysis(null);
									setReviewedRows(null);
									setDocumentReview([]);
								}}
							/>
							<FieldDescription>
								Файл, который вы прикрепляете, будет добавлен как отдельное задание.
								<br />
								Он должен содержать KKS или номер нитки.
							</FieldDescription>
						</Field>
					</FieldGroup>

					{file && scan ? (
						<DocumentRecognition
							key={fileRevision}
							file={file}
							ocr={ocr}
							review={documentReview}
							onResetReview={() => setDocumentReview([])}
							disabled={busy}
							onBusyChange={setRereadingDocument}
							onRows={(rows) => {
								setReviewedRows(rows);
								setAnalysis(null);
							}}
						/>
					) : null}
					{scan && !canImportScan ? (
						<p className="text-sm text-amber-700">Загрузка PDF/сканов для вашего подразделения недоступна.</p>
					) : null}

					{analysis ? (
						<div className="grid gap-3 rounded-lg border bg-muted/20 p-3 text-sm">
							<TaskImportAnalysisSummary analysis={analysis} hasProblemPositions={hasProblemPositions} />
							{analysis.allowedStages.length > 0 && analysis.matchedCount > 0 ? (
								<Field>
									<FieldLabel htmlFor="kanban-import-comment">Комментарий к импорту</FieldLabel>
									<textarea
										className="min-h-20 rounded-md border bg-background p-2 text-sm"
										id="kanban-import-comment"
										maxLength={importCommentMaxLength}
										disabled={importing}
										value={importComment}
										onChange={(event) => setImportComment(event.target.value)}
									/>
								</Field>
							) : null}
							{analysis.allowedStages.length > 0 ? (
								<label className="grid gap-1">
									<span className="text-xs font-medium">Куда добавить загруженный список</span>
									<select
										className="h-9 min-w-0 max-w-full rounded-md border bg-background px-3"
										value={stage}
										onChange={(event) => setStage(event.target.value as PriorityListKanbanStatus)}>
										{analysis.allowedStages.map((item) => (
											<option key={item} value={item}>
												{stageLabels[item]}
											</option>
										))}
									</select>
								</label>
							) : (
								<div className="rounded border border-amber-300 bg-amber-50 p-2 text-amber-900">
									Для подразделения «{departmentLabels[session.department]}» импорт списка в Kanban не
									разрешён.
								</div>
							)}
						</div>
					) : null}

					<div className="flex flex-wrap items-center gap-2 border-t pt-4 max-sm:[&_button]:h-auto max-sm:[&_button]:w-full max-sm:[&_button]:py-2 max-sm:[&_button]:whitespace-normal">
						<Button
							type="button"
							variant="outline"
							onClick={() => void analyze()}
							disabled={!file || busy || recognizingDocument || (scan && (!reviewedRows || !canImportScan))}>
							{analyzing ? <LoaderCircleIcon className="animate-spin" /> : <FileSearchIcon />}
							Анализировать файл
						</Button>
						{analysis ? (
							<Button
								type="button"
								onClick={() => void confirmImport()}
								disabled={
									importing ||
									recognizingDocument ||
									analysis.matchedCount === 0 ||
									analysis.allowedStages.length === 0
								}>
								{importing ? <LoaderCircleIcon className="animate-spin" /> : <UploadIcon />}
								{hasProblemPositions ? "Импортировать найденные" : "Подтвердить импорт"}
							</Button>
						) : null}
						{session.role === "super-admin" ? (
							<Button
								type="button"
								variant="secondary"
								className="sm:ml-auto"
								disabled={busy}
								onClick={() => void createDemo()}>
								Создать 3 демонстрационных списка
							</Button>
						) : null}
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
