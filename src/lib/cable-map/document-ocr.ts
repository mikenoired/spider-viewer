import {
	type DocumentOcrWorker,
	openDocumentOcrWorker,
	type RecognizedDocumentLine,
	recognizeDocumentCanvas,
} from "@/lib/installation-photo/ocr";
import type { RecognizedTextLine } from "@/lib/installation-photo/recognition";
import { enToRuVisual } from "@/lib/utils";

import type { createPaddleDocumentOcr } from "./paddle-document-ocr";
import {
	applyMarginPluses,
	estimateTableSkew,
	findMarginPluses,
	readCompletionTable,
} from "./task-document-marks";
import {
	type DocumentCableRow,
	documentCableRowSchema,
	extractDocumentCableRows,
	validateTaskDocument,
} from "./task-documents";

export type DocumentEngine = "paddle" | "tesseract";
type PaddleReader = Awaited<ReturnType<typeof createPaddleDocumentOcr>>;

export type DocumentPageResult = {
	page: number;
	preview: string;
	rotation: number;
	text: string;
	rows: DocumentCableRow[];
	error: string | null;
	rowBounds?: Record<string, DocumentRowBounds>;
	engine?: DocumentEngine;
	layoutWarning?: string;
};

type DocumentRowBounds = { left: number; top: number; width: number; height: number; word: boolean };
export type DocumentRowReread = { preview: string; labels: string[] };

function getRowBounds(rows: DocumentCableRow[], lines: RecognizedDocumentLine[], canvas: HTMLCanvasElement) {
	const byLabel: Record<string, DocumentRowBounds> = {};
	for (const { cableLabel } of rows) {
		if (!cableLabel) continue;
		const key = enToRuVisual(cableLabel);
		const matchingLines = lines.filter(({ text }) => enToRuVisual(text.toUpperCase()).includes(key));
		const wordBoxes = matchingLines.flatMap(({ words }) =>
			words.flatMap(({ text, boundingBox }) =>
				enToRuVisual(text.toUpperCase()).includes(key) ? [boundingBox] : []
			)
		);
		const boxes = wordBoxes.length
			? wordBoxes
			: matchingLines.flatMap(({ boundingBox }) => (boundingBox ? [boundingBox] : []));
		if (!boxes.length) continue;
		const { left, top, width, height } = boxes.reduce((best, box) => (box.width < best.width ? box : best));
		if (boxes.some((box) => Math.abs(box.top - top) > height)) continue;
		byLabel[cableLabel] = {
			left: left / canvas.width,
			top: top / canvas.height,
			width: width / canvas.width,
			height: height / canvas.height,
			word: wordBoxes.length > 0,
		};
	}
	return byLabel;
}

export async function rereadDocumentRow(
	page: DocumentPageResult,
	cableLabel: string,
	signal: AbortSignal
): Promise<DocumentRowReread | null> {
	const box = page.rowBounds?.[cableLabel];
	if (!box || !page.preview) return null;
	const image = new Image();
	image.src = page.preview;
	await image.decode();
	signal.throwIfAborted();
	// OCR word bounds can be slightly clipped when a border joins the first glyph.
	const padX = box.word ? 0.006 : 0.015;
	const padY = box.word ? box.height * 0.22 : box.height * 0.45;
	const x = Math.max(0, Math.floor((box.left - padX) * image.width));
	const y = Math.max(0, Math.floor((box.top - padY) * image.height));
	const end = box.left + box.width + padX;
	const right = !box.word && box.left < 0.32 ? Math.min(0.32, end) : end;
	const width = Math.min(image.width, Math.ceil(right * image.width)) - x;
	const height = Math.min(image.height - y, Math.ceil((box.height + 2 * padY) * image.height));
	if (width <= 0 || height <= 0) return null;
	const crop = document.createElement("canvas");
	crop.width = width * 2;
	crop.height = height * 2;
	try {
		const ctx = crop.getContext("2d", { willReadFrequently: true })!;
		ctx.drawImage(image, x, y, width, height, 0, 0, crop.width, crop.height);
		const preview = crop.toDataURL("image/png");
		const pixels = ctx.getImageData(0, 0, crop.width, crop.height);
		const center = 2 * ((box.top + box.height / 2) * image.height - y);
		const clearance = box.height * image.height * 0.55;
		let top = 0;
		let bottom = pixels.height;
		for (let row = 0; row < pixels.height; row++) {
			if (Math.abs(row - center) < clearance) continue;
			let dark = 0;
			for (let p = row * pixels.width * 4; p < (row + 1) * pixels.width * 4; p += 4) {
				if (pixels.data[p]! + pixels.data[p + 1]! + pixels.data[p + 2]! < 495) dark++;
			}
			if (dark < pixels.width * 0.6) continue;
			if (row < center) top = row + 1;
			else {
				bottom = row;
				break;
			}
		}
		// Keep the original fragment for review; hide adjoining rows only in the OCR input.
		pixels.data.fill(255, 0, top * pixels.width * 4);
		pixels.data.fill(255, bottom * pixels.width * 4);
		ctx.putImageData(cleanDocumentPixels(pixels, (bottom - top) * 0.85), 0, 0);
		const result = await recognizeDocumentCanvas(crop, () => undefined, box.word ? "8" : "7");
		signal.throwIfAborted();
		const original = enToRuVisual(cableLabel);
		const labels = extractDocumentCableRows(result.text, page.page)
			.map((row) => row.cableLabel)
			.filter((label) => enToRuVisual(label) !== original);
		return { preview, labels: [...new Set(labels)] };
	} finally {
		crop.width = crop.height = 0;
	}
}

export function joinDocumentOcrLines(lines: RecognizedTextLine[]) {
	const rows: Array<{ center: number; height: number; parts: RecognizedTextLine[] }> = [];
	for (const line of [...lines].sort((a, b) => (a.boundingBox?.top ?? 0) - (b.boundingBox?.top ?? 0))) {
		const box = line.boundingBox;
		if (!box) continue;
		const center = box.top + box.height / 2;
		const row = rows.find(
			(item) => Math.abs(item.center - center) <= Math.min(item.height, box.height) * 0.65
		);
		if (row) row.parts.push(line);
		else rows.push({ center, height: box.height, parts: [line] });
	}
	return rows
		.map((row) =>
			row.parts
				.sort((a, b) => a.boundingBox!.left - b.boundingBox!.left)
				.map((part) => part.text)
				.join(" ")
		)
		.join("\n");
}

// Discard coloured backgrounds and long table rules, not handwritten business meaning.
export function cleanDocumentPixels(pixels: ImageData, minVerticalRun = Math.max(80, pixels.height * 0.12)) {
	const { width, height, data } = pixels;
	const ink = new Uint8Array(width * height);
	for (let i = 0; i < ink.length; i++) {
		ink[i] = (data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]!) / 3 < 115 ? 1 : 0;
	}
	const erase = new Uint8Array(ink.length);
	for (let y = 0; y < height; y++) {
		let start = 0;
		for (let x = 0; x <= width; x++) {
			if (x < width && ink[y * width + x]) continue;
			if (x - start >= Math.max(80, width * 0.12)) for (let k = start; k < x; k++) erase[y * width + k] = 1;
			start = x + 1;
		}
	}
	for (let x = 0; x < width; x++) {
		let start = 0;
		for (let y = 0; y <= height; y++) {
			if (y < height && ink[y * width + x]) continue;
			if (y - start >= minVerticalRun) for (let k = start; k < y; k++) erase[k * width + x] = 1;
			start = y + 1;
		}
	}
	for (let i = 0; i < ink.length; i++) {
		const value = ink[i] && !erase[i] ? 0 : 255;
		data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = value;
		data[i * 4 + 3] = 255;
	}
	return pixels;
}

function canvasForImage(image: CanvasImageSource, width: number, height: number, rotation: number) {
	const canvas = document.createElement("canvas");
	const scale = Math.min(1, 3000 / Math.max(width, height));
	const sideways = Math.abs(rotation % 180) === 90;
	canvas.width = Math.round((sideways ? height : width) * scale);
	canvas.height = Math.round((sideways ? width : height) * scale);
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) throw new Error("Canvas недоступен для распознавания.");
	context.fillStyle = "white";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.translate(canvas.width / 2, canvas.height / 2);
	context.rotate((rotation * Math.PI) / 180);
	context.drawImage(image, (-width * scale) / 2, (-height * scale) / 2, width * scale, height * scale);
	context.resetTransform();
	return canvas;
}

const autoRotations = [0, 90, 180, 270];
const minOrientationRows = 5;

function straightenTable(canvas: HTMLCanvasElement) {
	const sample = document.createElement("canvas");
	const scale = Math.min(1, 420 / Math.max(canvas.width, canvas.height));
	sample.width = Math.round(canvas.width * scale);
	sample.height = Math.round(canvas.height * scale);
	try {
		const context = sample.getContext("2d")!;
		context.drawImage(canvas, 0, 0, sample.width, sample.height);
		const skew = estimateTableSkew(context.getImageData(0, 0, sample.width, sample.height));
		if (!skew) return canvas;
		return canvasForImage(canvas, canvas.width, canvas.height, -skew);
	} finally {
		sample.width = sample.height = 0;
	}
}

async function recognizePage(
	source: HTMLCanvasElement,
	page: number,
	rotation: number | null,
	onProgress: (message: string) => void,
	signal: AbortSignal,
	preferredRotation = 0,
	template = false,
	columnWorker: DocumentOcrWorker | null = null,
	readCanvas = recognizeDocumentCanvas,
	engine: DocumentEngine = "tesseract"
) {
	let best: DocumentPageResult | null = null;
	let bestScore = -1;
	const angles =
		rotation !== null
			? [rotation]
			: preferredRotation === 0
				? autoRotations
				: [preferredRotation, ...autoRotations.filter((angle) => angle !== preferredRotation)];
	const skippedAngles: number[] = [];
	for (let index = 0; index < angles.length + skippedAngles.length; index++) {
		const fallback = index >= angles.length;
		const angle = (fallback ? skippedAngles[index - angles.length] : angles[index])!;
		signal.throwIfAborted();
		onProgress(`Страница ${page}, ${angle}° — ${engine === "paddle" ? "PaddleOCR" : "Tesseract"}`);
		const rotated = canvasForImage(source, source.width, source.height, angle);
		const canvas = straightenTable(rotated);
		try {
			const preview = canvas.toDataURL("image/jpeg", 0.65);
			const context = canvas.getContext("2d")!;
			const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
			if (engine === "tesseract") {
				context.putImageData(
					cleanDocumentPixels(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height)),
					0,
					0
				);
			}
			const readBand = async (dedicated?: DocumentOcrWorker) => {
				const band = document.createElement("canvas");
				band.width = Math.ceil(canvas.width * 0.32);
				band.height = canvas.height;
				try {
					band.getContext("2d")!.drawImage(canvas, 0, 0);
					const result = await (dedicated?.recognize ?? readCanvas)(
						band,
						(percent) => onProgress(`Страница ${page}, колонка маркировок: ${percent}%`),
						"6"
					);
					signal.throwIfAborted();
					return {
						lines: result.lines,
						rows: extractDocumentCableRows(joinDocumentOcrLines(result.lines) || result.text, page),
					};
				} finally {
					band.width = band.height = 0;
				}
			};
			const readFull = () =>
				readCanvas(canvas, (percent) => onProgress(`Страница ${page}, ${angle}°: ${percent}%`));
			// Only overlap the passes at the established angle. Both canvases stay alive
			// until the workers finish, including when a job aborts or fails.
			const parallel = columnWorker && index === 0;
			const pair = parallel ? await Promise.allSettled([readBand(columnWorker), readFull()]) : null;
			signal.throwIfAborted();
			const band =
				pair?.[0].status === "fulfilled" ? pair[0].value : template && !fallback ? await readBand() : null;
			// A blank template column is a cheap reason to try another orientation first.
			// If no rotation yields a strong result, revisit skipped orientations at full width.
			if (band && rotation === null && band.rows.length === 0) {
				skippedAngles.push(angle);
				continue;
			}
			if (pair?.[1].status === "rejected") throw pair[1].reason;
			const result = pair ? pair[1].value : await readFull();
			signal.throwIfAborted();
			const text = joinDocumentOcrLines(result.lines) || result.text;
			let rows = extractDocumentCableRows(text, page);
			const rowLines = [...result.lines];
			for (const row of rows)
				row.confidence =
					result.lines.find((line) => line.text.toUpperCase().includes(row.cableLabel))?.confidence ?? null;
			const extra = band ?? (engine === "tesseract" && rows.length > 0 ? await readBand() : null);
			if (extra) {
				rowLines.push(...extra.lines);
				for (const row of extra.rows) {
					if (rows.some((current) => enToRuVisual(current.cableLabel) === enToRuVisual(row.cableLabel)))
						continue;
					row.confidence =
						extra.lines.find((line) => line.text.toUpperCase().includes(row.cableLabel))?.confidence ?? null;
					rows.push(row);
				}
			}
			const table = readCompletionTable(pixels, result.lines, page);
			const rawLabels = new Set(rows.map((row) => enToRuVisual(row.cableLabel)));
			const tableLabels = new Set(
				table?.filter((row) => !row.identityAmbiguous).map((row) => enToRuVisual(row.cableLabel))
			);
			// A faded or broken grid can merge adjacent cable rows. Keep the text
			// reading if the inferred grid drops at least half the visible labels.
			const retainedLabels = [...rawLabels].filter((label) => tableLabels.has(label)).length;
			const reliableTable = table && (rawLabels.size === 0 || retainedLabels * 2 > rawLabels.size);
			if (reliableTable) rows = table;
			else {
				rows.forEach((row, i) => {
					if (row.completed) row.markIssue = "Плюс в строке требует сверки с оригиналом";
					row.completed = false;
					row.cableNumber = "";
					row.sourceRow = i + 1;
				});
				const unmatched = applyMarginPluses(rows, rowLines, findMarginPluses(pixels, result.lines));
				if (unmatched)
					rows.push(
						documentCableRowSchema.parse({
							page,
							cableLabel: "",
							markIssue: "Плюс на полях найден, но строка не определена",
						})
					);
			}
			const score = rows.filter(
				(row) => !row.identityAmbiguous && (row.cableLabel || row.cableNumber)
			).length;
			if (!best || score > bestScore || (score === bestScore && rows.length > best.rows.length)) {
				bestScore = score;
				best = {
					page,
					preview,
					rotation: angle,
					text,
					rows,
					error: null,
					rowBounds: getRowBounds(rows, rowLines, canvas),
					engine,
					layoutWarning: reliableTable
						? undefined
						: "Сетка таблицы не определена надёжно. Проверьте строки и отметки.",
				};
			}
			// A table with several complete cable markings establishes readable orientation.
			if (score >= minOrientationRows) break;
		} finally {
			canvas.width = canvas.height = 0;
			rotated.width = rotated.height = 0;
		}
	}
	return best!;
}

export type DocumentOcrProgress = (message: string, totalPages?: number) => void;

export async function recognizeTaskDocument(
	file: File,
	onPage: (page: DocumentPageResult) => void,
	onProgress: DocumentOcrProgress,
	signal: AbortSignal,
	rotation: number | null = null,
	engine: DocumentEngine = "paddle"
) {
	const { contentType } = await validateTaskDocument(file);
	let paddle: PaddleReader | undefined;
	let paddleFailed = false;
	async function readPage(
		source: HTMLCanvasElement,
		number: number,
		hint: number,
		reader = recognizeDocumentCanvas,
		column: DocumentOcrWorker | null = null,
		template = false
	) {
		let fromPaddle: DocumentPageResult | undefined;
		if (engine === "paddle" && !paddleFailed) {
			try {
				if (!paddle) {
					const { createPaddleDocumentOcr } = await import("./paddle-document-ocr");
					signal.throwIfAborted();
					paddle = await createPaddleDocumentOcr();
				}
				const active = paddle;
				fromPaddle = await recognizePage(
					source,
					number,
					rotation,
					onProgress,
					signal,
					hint,
					false,
					null,
					async (canvas) => {
						const lines = (await active.recognize(canvas)).map((line) => ({ ...line, words: [] }));
						return { lines, text: lines.map((line) => line.text).join("\n") };
					},
					"paddle"
				);
				if (fromPaddle.rows.some((row) => row.cableLabel || row.cableNumber)) return fromPaddle;
			} catch {
				signal.throwIfAborted();
				paddle?.dispose();
				paddle = undefined;
				paddleFailed = true;
			}
		}
		try {
			const result = await recognizePage(
				source,
				number,
				rotation,
				onProgress,
				signal,
				hint,
				template,
				column,
				reader
			);
			return result.rows.some((row) => row.cableLabel || row.cableNumber) || !fromPaddle
				? result
				: fromPaddle;
		} catch (error) {
			signal.throwIfAborted();
			if (fromPaddle) return fromPaddle;
			throw error;
		}
	}
	try {
		if (contentType !== "application/pdf") {
			onProgress("Подготовка изображения", 1);
			const image = await createImageBitmap(file, { imageOrientation: "from-image" });
			const source = canvasForImage(image, image.width, image.height, 0);
			try {
				onPage(await readPage(source, 1, 0));
			} finally {
				image.close();
				source.width = source.height = 0;
			}
			return;
		}
		const pdfjs = await import("pdfjs-dist");
		pdfjs.GlobalWorkerOptions.rendererSrc = (
			await import("pdfjs-dist/build/pdf.renderer.min.mjs?url")
		).default;
		pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
		const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
		let secondWorker: Promise<DocumentOcrWorker | null> | null = null;
		try {
			const pdf = await task.promise;
			if (pdf.numPages > 50) throw new Error("Для распознавания разрешено не более 50 страниц PDF.");
			onProgress("Подготовка страниц PDF", pdf.numPages);
			async function readPdfPage(
				number: number,
				hint: number,
				reader = recognizeDocumentCanvas,
				column: DocumentOcrWorker | null = null
			): Promise<DocumentPageResult> {
				signal.throwIfAborted();
				const source = document.createElement("canvas");
				try {
					const page = await pdf.getPage(number);
					try {
						const original = page.getViewport({ scale: 1 });
						const viewport = page.getViewport({
							scale: Math.min(4, 3000 / Math.max(original.width, original.height)),
						});
						source.width = Math.ceil(viewport.width);
						source.height = Math.ceil(viewport.height);
						await page.render({ canvas: source, viewport }).promise;
						return await readPage(source, number, hint, reader, column, true);
					} finally {
						page.cleanup();
					}
				} catch (error) {
					signal.throwIfAborted();
					return {
						page: number,
						rows: [],
						text: "",
						preview: "",
						rotation: 0,
						error: error instanceof Error ? error.message : String(error),
					};
				} finally {
					source.width = source.height = 0;
				}
			}

			let preferredRotation = 0;
			function publish(result: DocumentPageResult) {
				signal.throwIfAborted();
				if (
					rotation === null &&
					result.rows.filter((row) => row.cableLabel || row.cableNumber).length >= minOrientationRows
				)
					preferredRotation = result.rotation;
				onPage(result);
			}

			async function readSlidingPages(start: number, extra: DocumentOcrWorker) {
				type CompletedPage = { lane: number; number: number; hint: number; result: DocumentPageResult };
				const readers = [recognizeDocumentCanvas, extra.recognize];
				const running = new Map<number, Promise<CompletedPage>>();
				const ready = new Map<number, CompletedPage>();
				let next = start;
				let expected = start;
				try {
					while (expected <= pdf.numPages) {
						signal.throwIfAborted();
						const current = ready.get(expected);
						if (current) {
							const retryOnPrimary = current.lane !== 0 && current.result.error !== null;
							const reread = current.hint !== preferredRotation || retryOnPrimary;
							const openLane = readers.findIndex((_, lane) => !running.has(lane));
							const retryLane = retryOnPrimary ? (running.has(0) ? -1 : 0) : openLane;
							if (!reread || retryLane >= 0) {
								ready.delete(expected++);
								publish(
									reread
										? await readPdfPage(current.number, preferredRotation, readers[retryLane])
										: current.result
								);
								continue;
							}
						}

						// Keep two active readers and at most one extra page ahead of the ordered output.
						for (const [lane, reader] of readers.entries()) {
							if (running.has(lane) || next > pdf.numPages || next >= expected + 3) continue;
							const number = next++;
							const hint = preferredRotation;
							const column =
								number === pdf.numPages && number === expected && !running.size && lane === 0 ? extra : null;
							running.set(
								lane,
								readPdfPage(number, hint, reader, column).then((result) => ({ lane, number, hint, result }))
							);
						}
						const finished = await Promise.race(running.values());
						running.delete(finished.lane);
						ready.set(finished.number, finished);
					}
				} finally {
					// Cancellation and an exception in a progress callback must drain both canvases.
					await Promise.allSettled(running.values());
				}
			}

			for (let number = 1; number <= pdf.numPages; number++) {
				signal.throwIfAborted();
				const worker = await secondWorker;
				if (worker && number < pdf.numPages) {
					await readSlidingPages(number, worker);
					break;
				}
				const result = await readPdfPage(number, preferredRotation, recognizeDocumentCanvas, worker);
				publish(result);
				if (
					(engine === "tesseract" || paddleFailed) &&
					!secondWorker &&
					number < pdf.numPages &&
					navigator.hardwareConcurrency >= 4 &&
					(rotation !== null || result.rows.length >= minOrientationRows)
				) {
					secondWorker = openDocumentOcrWorker().catch(() => {
						if (!signal.aborted) onProgress("Дополнительный OCR недоступен. Продолжаем последовательно.");
						return null;
					});
				}
			}
		} finally {
			try {
				await (await secondWorker)?.close();
			} finally {
				await task.destroy();
			}
		}
	} finally {
		paddle?.dispose();
	}
}
