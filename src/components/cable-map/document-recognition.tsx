"use client";

import { XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import type { DocumentPageResult } from "@/lib/cable-map/document-ocr";
import { recognizeCachedTaskDocument } from "@/lib/cable-map/document-ocr-cache";
import {
	type DocumentCableRow,
	documentCableRowSchema,
	documentCableRowsSchema,
} from "@/lib/cable-map/task-documents";

import { type DocumentReviewItem, DocumentRowReview } from "./document-row-review";

const columns = {
	cableNumber: "№ кабеля",
	cableLabel: "Маркировка / KKS",
	fromRoom: "Откуда (помещение)",
	toRoom: "Куда (помещение)",
	cableType: "Марка кабеля",
	section: "Сечение",
	length: "Длина, м",
	route: "Трассировка",
	drum: "Барабан",
} as const;

const extraColumns = Object.entries(columns).filter(([key]) => key !== "cableLabel") as Array<
	[keyof typeof columns, string]
>;

export function DocumentRecognition({
	file,
	ownerId,
	review,
	onResetReview,
	onRows,
	disabled,
	onBusyChange,
}: {
	file: File;
	ownerId: string;
	review?: DocumentReviewItem[];
	onResetReview?: () => void;
	onRows: (rows: DocumentCableRow[] | null) => void;
	disabled: boolean;
	onBusyChange: (busy: boolean) => void;
}) {
	const [pages, setPages] = useState<DocumentPageResult[]>([]);
	const [totalPages, setTotalPages] = useState<number | null>(null);
	const [rows, setRows] = useState<DocumentCableRow[]>([]);
	const [message, setMessage] = useState("");
	const [running, setRunning] = useState(false);
	const [rotation, setRotation] = useState("auto");
	const [engine, setEngine] = useState<"paddle" | "tesseract">("paddle");
	const [reviewBusy, setReviewBusy] = useState(false);
	const [originalPage, setOriginalPage] = useState(1);
	const [expandedRow, setExpandedRow] = useState<number | null>(null);
	const [manualLabel, setManualLabel] = useState("");
	const [manualStatus, setManualStatus] = useState("");
	const [manualPage, setManualPage] = useState("1");
	const manualPageLimit = file.name.toLowerCase().endsWith(".pdf") ? (totalPages ?? 50) : 1;
	const controller = useRef<AbortController | null>(null);
	useEffect(() => () => controller.current?.abort(), []);
	async function recognize() {
		const abort = new AbortController();
		controller.current = abort;
		setRunning(true);
		onBusyChange(true);
		setPages([]);
		setTotalPages(null);
		setMessage("Подготовка документа…");
		setRows([]);
		setOriginalPage(1);
		setExpandedRow(null);
		onRows(null);
		onResetReview?.();
		const collected: DocumentCableRow[] = [];
		try {
			const cached = await recognizeCachedTaskDocument(
				ownerId,
				file,
				(page) => {
					if (abort.signal.aborted) return;
					setPages((previous) => [...previous, page]);
					collected.push(...page.rows);
				},
				(text, total) => {
					if (abort.signal.aborted) return;
					if (total !== undefined) setTotalPages(total);
					setMessage(text);
				},
				abort.signal,
				rotation === "auto" ? null : Number(rotation),
				engine
			);
			abort.signal.throwIfAborted();
			setMessage(
				cached
					? "Открыт сохранённый черновик. Проверьте строки перед новым анализом базы."
					: "Распознавание закончено. Проверьте страницы, исправьте и подтвердите строки."
			);
		} catch (error) {
			setMessage(
				abort.signal.aborted
					? "Распознавание отменено. Частичный результат требует проверки."
					: error instanceof Error
						? error.message
						: "Ошибка распознавания."
			);
		} finally {
			setRows(collected);
			setRunning(false);
			onBusyChange(false);
		}
	}
	function update(index: number, key: keyof typeof columns, value: string) {
		setRows((previous) =>
			previous.map((row, i) =>
				i === index
					? {
							...row,
							[key]: value,
							...(key === "cableLabel" || key === "cableNumber" ? { identityAmbiguous: false } : {}),
						}
					: row
			)
		);
		onRows(null);
	}
	function addManualRow() {
		const page = Number(manualPage);
		const cableLabel = manualLabel.trim();
		if (!cableLabel || !manualStatus) return;
		const row = documentCableRowSchema.safeParse({
			page,
			cableLabel,
			completed: manualStatus === "completed",
		});
		if (!row.success || page > manualPageLimit) {
			toast.error(`Проверьте ККС и страницу (1–${manualPageLimit}).`);
			return;
		}
		setRows((previous) => [...previous, row.data]);
		setManualLabel("");
		setManualStatus("");
		onRows(null);
	}

	function confirmRows() {
		const identifiedPages = new Set(
			rows.filter((row) => row.cableLabel.trim() || row.cableNumber.trim()).map((row) => row.page)
		);
		const unreadPages = pages
			.filter((page) => (page.error || page.rows.length === 0) && !identifiedPages.has(page.page))
			.map((page) => ({
				page: page.page,
				sourceRow: 1,
				cableLabel: "",
				sourceText: "Страница не распознана",
			}));
		const checked = documentCableRowsSchema.safeParse([...rows, ...unreadPages]);
		if (!checked.success) {
			toast.error("Проверьте ККС, номера страниц (1–50) и количество строк (до 5000).");
			return;
		}
		onRows(checked.data);
		toast.success("Строки и отметки выполнения проверены.");
	}
	const pageProgress = totalPages === null ? null : Math.floor((pages.length / totalPages) * 100);
	const locked = reviewBusy || disabled;
	const original = pages.find((page) => page.page === originalPage);
	return (
		<section className="grid min-w-0 gap-4 border-t pt-4">
			{!running ? (
				<div className="flex flex-wrap items-center gap-2">
					<Button type="button" disabled={locked} onClick={() => void recognize()}>
						Распознать PDF / скан
					</Button>
					<select
						aria-label="Движок распознавания"
						className="rounded border bg-background px-2"
						value={engine}
						disabled={disabled || running || reviewBusy}
						onChange={(event) => setEngine(event.target.value === "tesseract" ? "tesseract" : "paddle")}>
						<option value="paddle">PaddleOCR</option>
						<option value="tesseract">Tesseract</option>
					</select>
					<select
						aria-label="Поворот скана"
						className="h-9 rounded-md border bg-background px-2 text-sm"
						value={rotation}
						disabled={locked}
						onChange={(event) => setRotation(event.target.value)}>
						<option value="auto">Автоповорот</option>
						{[0, 90, 180, 270].map((angle) => (
							<option key={angle} value={angle}>
								{angle}°
							</option>
						))}
					</select>
				</div>
			) : null}
			{running ? (
				<div className="grid gap-2">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<p role="status" className="text-sm font-medium tabular-nums">
							{totalPages === null
								? "Подготовка документа…"
								: `Страниц обработано: ${pages.length} из ${totalPages} · ${pageProgress}%`}
						</p>
						<Button type="button" variant="ghost" size="sm" onClick={() => controller.current?.abort()}>
							Отменить распознавание
						</Button>
					</div>
					<Progress
						aria-label="Распознавание документа"
						value={pageProgress}
						aria-valuetext={totalPages === null ? undefined : `${pages.length} из ${totalPages} страниц`}
					/>
					{totalPages !== null ? <p className="text-xs text-muted-foreground">{message}</p> : null}
				</div>
			) : (
				<>
					{message && (
						<p role="status" className="text-sm text-muted-foreground">
							{message}
							{totalPages !== null && pages.length < totalPages
								? ` · ${pages.length} из ${totalPages} страниц`
								: null}
						</p>
					)}
					{original && (
						<details className="text-sm">
							<summary className="w-fit cursor-pointer font-medium">Оригинал · {pages.length} стр.</summary>
							<div className="mt-2 grid gap-2">
								<select
									aria-label="Страница оригинала"
									className="h-9 w-fit max-w-full rounded-md border bg-background px-2 text-sm"
									value={originalPage}
									onChange={(event) => setOriginalPage(Number(event.target.value))}>
									{pages.map((page) => (
										<option key={page.page} value={page.page}>
											Страница {page.page}
											{page.error || page.layoutWarning || !page.rows.length ? " — проверьте" : ""}
										</option>
									))}
								</select>
								{original.error ? <p className="text-destructive">{original.error}</p> : null}
								{original.layoutWarning ? <p>{original.layoutWarning}</p> : null}
								{original.preview ? (
									<img
										loading="lazy"
										src={original.preview}
										alt={`Исходная страница ${original.page}`}
										className="w-full"
									/>
								) : null}
								{original.text ? (
									<pre className="max-h-48 overflow-auto whitespace-pre-wrap">{original.text}</pre>
								) : null}
							</div>
						</details>
					)}
					{pages.some((page) => page.error || page.layoutWarning || page.rows.length === 0) ? (
						<p className="text-sm text-muted-foreground">
							На некоторых страницах нужна сверка строк или первого столбца. Откройте оригинал.
						</p>
					) : null}
				</>
			)}
			{review?.length ? (
				<DocumentRowReview
					review={review}
					pages={pages}
					rows={rows}
					disabled={running || disabled}
					onBusyChange={(busy) => {
						setReviewBusy(busy);
						onBusyChange(busy);
					}}
					onApply={(index, label) => update(index, "cableLabel", label)}
				/>
			) : null}
			{!running ? (
				<details className="rounded-md border p-3">
					<summary className="w-fit cursor-pointer text-sm font-medium">
						Ввести ККС и выполнение вручную
					</summary>
					<div className="mt-3 grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem]">
						<label className="grid gap-1 text-xs">
							ККС
							<Input
								aria-label="ККС вручную"
								value={manualLabel}
								maxLength={200}
								disabled={locked}
								onChange={(event) => setManualLabel(event.target.value)}
							/>
						</label>
						<label className="grid gap-1 text-xs">
							Статус выполнения
							<select
								aria-label="Статус выполнения вручную"
								className="h-9 min-w-0 rounded-md border bg-background px-2 text-sm"
								value={manualStatus}
								disabled={locked}
								onChange={(event) => setManualStatus(event.target.value)}>
								<option value="">Выберите статус</option>
								<option value="completed">Выполнено монтажем</option>
								<option value="pending">Без отметки о монтаже</option>
							</select>
						</label>
						<label className="grid gap-1 text-xs">
							Страница
							<Input
								aria-label="Страница ручного ввода"
								type="number"
								min={1}
								max={manualPageLimit}
								value={manualPage}
								disabled={locked}
								onChange={(event) => setManualPage(event.target.value)}
							/>
						</label>
					</div>
					<Button
						type="button"
						variant="outline"
						className="mt-3"
						disabled={locked || !manualLabel.trim() || !manualStatus}
						onClick={addManualRow}>
						Добавить строку вручную
					</Button>
				</details>
			) : null}
			{!running && rows.length > 0 ? (
				<div className="grid min-w-0 gap-2">
					<p className="text-sm text-muted-foreground">
						Строк: {rows.length}. Подтверждённые отметки можно передать куратору на приёмку.
					</p>
					<div className="max-h-96 overflow-auto rounded-md border">
						<table className="w-full table-fixed text-sm">
							<thead className="sticky top-0 z-10 bg-muted text-left text-xs text-muted-foreground">
								<tr>
									<th scope="col" className="w-10 px-2 py-2">
										Стр.
									</th>
									<th scope="col" className="px-2 py-2">
										Маркировка
									</th>
									<th scope="col" className="w-20 py-2 text-center">
										Выполнен
									</th>
									<th scope="col" className="w-24 px-2 py-2">
										<span className="sr-only">Действия</span>
									</th>
								</tr>
							</thead>
							{rows.map((row, index) => (
								<tbody key={index} className="border-t">
									<tr>
										<td className="px-2 text-muted-foreground tabular-nums">
											{row.page}
											{row.sourceRow ? ` / ${row.sourceRow}` : ""}
										</td>
										<td className="px-2 py-1">
											<Input
												aria-label={`Маркировка / KKS, строка ${index + 1}`}
												className="h-8 min-w-0 border-transparent bg-transparent px-1 font-mono shadow-none hover:border-input focus-visible:border-ring dark:bg-transparent"
												value={row.cableLabel}
												disabled={locked}
												onChange={(event) => update(index, "cableLabel", event.target.value)}
											/>
										</td>
										<td className="text-center">
											<label className="inline-flex size-8 cursor-pointer items-center justify-center">
												<input
													type="checkbox"
													className="size-4 accent-primary"
													aria-label={`Выполнен, строка ${index + 1}`}
													checked={row.completed}
													disabled={locked}
													onChange={(event) => {
														const completed = event.target.checked;
														setRows((previous) =>
															previous.map((item, i) =>
																i === index ? { ...item, completed, markIssue: undefined } : item
															)
														);
														onRows(null);
													}}
												/>
											</label>
											{row.markIssue ? (
												<div className="text-xs text-amber-700">
													<span title={row.markIssue}>Проверить плюс</span>
													<Button
														type="button"
														size="sm"
														variant="ghost"
														disabled={locked}
														onClick={() => {
															setRows((previous) =>
																previous.map((item, i) =>
																	i === index ? { ...item, completed: false, markIssue: undefined } : item
																)
															);
															onRows(null);
														}}>
														Плюса нет
													</Button>
												</div>
											) : null}
										</td>
										<td className="pr-1">
											<div className="flex items-center justify-end">
												<Button
													type="button"
													variant="ghost"
													size="sm"
													className="px-1.5 text-xs"
													aria-label={`Детали строки ${index + 1}`}
													aria-expanded={expandedRow === index}
													onClick={() => setExpandedRow(expandedRow === index ? null : index)}>
													Детали
												</Button>
												<Button
													type="button"
													variant="ghost"
													size="icon-sm"
													aria-label={`Исключить строку ${index + 1}`}
													disabled={locked}
													onClick={() => {
														setRows((previous) => previous.filter((_, i) => i !== index));
														setExpandedRow(null);
														onRows(null);
													}}>
													<XIcon />
												</Button>
											</div>
										</td>
									</tr>
									{expandedRow === index ? (
										<tr>
											<td colSpan={4} className="bg-muted/40 p-3">
												<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
													<label className="grid gap-1 text-xs">
														Страница
														<Input
															aria-label={`Страница строки ${index + 1}`}
															type="number"
															min={1}
															max={50}
															value={row.page}
															disabled={locked}
															onChange={(event) => {
																const page = Number(event.target.value);
																setRows((previous) =>
																	previous.map((item, i) => (i === index ? { ...item, page } : item))
																);
																onRows(null);
															}}
														/>
													</label>
													{extraColumns.map(([key, label]) => (
														<label key={key} className="grid gap-1 text-xs">
															{label}
															<Input
																aria-label={`${label}, строка ${index + 1}`}
																value={row[key]}
																disabled={locked}
																onChange={(event) => update(index, key, event.target.value)}
															/>
														</label>
													))}
												</div>
												{row.sourceText || row.confidence !== null ? (
													<p className="mt-3 break-words text-xs text-muted-foreground">
														{row.confidence !== null ? `OCR ${Math.round(row.confidence)}% · ` : ""}
														{row.sourceText}
													</p>
												) : null}
											</td>
										</tr>
									) : null}
								</tbody>
							))}
						</table>
					</div>
				</div>
			) : null}
			{!running ? (
				<div>
					<Button
						type="button"
						disabled={locked || (rows.length === 0 && pages.length === 0)}
						onClick={confirmRows}>
						Строки и выполнение проверены
					</Button>
				</div>
			) : null}
		</section>
	);
}
