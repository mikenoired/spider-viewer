import type { RecognizedDocumentLine } from "@/lib/installation-photo/ocr";
import type { RecognizedTextLine } from "@/lib/installation-photo/recognition";
import { enToRuVisual } from "@/lib/utils";

import { type DocumentCableRow, documentCableRowSchema, findDocumentCableLabels } from "./task-documents";

type Mark = { center: number; height: number; uncertain?: boolean };

type PagePixels = Pick<ImageData, "width" | "height" | "data">;

function dark(pixels: PagePixels, x: number, y: number) {
	const index = (y * pixels.width + x) * 4;
	return pixels.data[index]! + pixels.data[index + 1]! + pixels.data[index + 2]! < 345;
}

export function findMarginPluses(pixels: PagePixels, lines: RecognizedTextLine[] = []): Mark[] {
	const { width } = pixels;
	const narrow = Math.ceil(width * 0.06);
	const wide = Math.ceil(width * 0.1);
	const textBoxes = lines
		.filter((line) => !/^[+＋]$/u.test(line.text.trim()))
		.flatMap((line) => (line.boundingBox ? [line.boundingBox] : []));

	function readMargin(left: boolean) {
		const baseline = findColumnPluses(pixels, left ? 0 : width - narrow, left ? narrow : width, true);
		if (!textBoxes.length) return baseline;
		const candidates = findColumnPluses(pixels, left ? 0 : width - wide, left ? wide : width, true);
		const extra = candidates.flatMap((mark) => {
			if (
				baseline.some(
					(existing) =>
						Math.abs(existing.center - mark.center) < mark.height / 2 &&
						Math.abs(existing.x - mark.x) < mark.width / 2 &&
						(!existing.uncertain || mark.uncertain)
				)
			)
				return [];
			const nearbyText = textBoxes.filter(
				(box) => Math.abs(box.top + box.height / 2 - mark.center) <= (box.height + mark.height / 2) / 2
			);
			if (!nearbyText.length) return [];

			const gap = Math.min(
				...nearbyText.map((box) => (left ? box.left - mark.x : mark.x - box.left - box.width))
			);
			if (gap > 0) return [mark];
			// Handwriting and the last printed cell may share an OCR box.
			// Show the mark for review if it is close to the outside of that box.
			if (gap >= -mark.width) return [{ ...mark, uncertain: true }];
			return [];
		});
		return [...baseline, ...extra];
	}

	return [...readMargin(true), ...readMargin(false)];
}

function findColumnPluses(
	pixels: PagePixels,
	offset: number,
	rightEdge: number,
	includeUncertain = false
): (Mark & { x: number; width: number })[] {
	const { width, height, data } = pixels;
	const band = rightEdge - offset;
	if (band < 8) return [];
	const marks: (Mark & { x: number; width: number })[] = [];
	const ink = new Uint8Array(band * height);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < band; x++) {
			const i = (y * width + offset + x) * 4;
			ink[y * band + x] = (data[i]! + data[i + 1]! + data[i + 2]!) / 3 < 115 ? 1 : 0;
		}
	for (let index = 0; index < ink.length; index++) {
		if (!ink[index]) continue;
		const queue = [index];
		ink[index] = 0;
		let left = band,
			right = 0,
			top = height,
			bottom = 0;
		for (let cursor = 0; cursor < queue.length; cursor++) {
			const point = queue[cursor]!;
			const x = point % band,
				y = Math.floor(point / band);
			left = Math.min(left, x);
			right = Math.max(right, x);
			top = Math.min(top, y);
			bottom = Math.max(bottom, y);
			for (let dy = -1; dy <= 1; dy++)
				for (let dx = -1; dx <= 1; dx++) {
					const nx = x + dx,
						ny = y + dy,
						next = ny * band + nx;
					if (nx >= 0 && nx < band && ny >= 0 && ny < height && ink[next]) {
						ink[next] = 0;
						queue.push(next);
					}
				}
		}
		const w = right - left + 1,
			h = bottom - top + 1;
		if (
			w < 8 ||
			h < 8 ||
			w > width * 0.035 ||
			h > height * 0.055 ||
			w / h < 0.35 ||
			w / h > 2.8 ||
			queue.length / (w * h) > 0.65
		)
			continue;
		const xs = new Uint32Array(w),
			ys = new Uint32Array(h);
		for (const point of queue) {
			xs[(point % band) - left]!++;
			ys[Math.floor(point / band) - top]!++;
		}
		const cx = xs.indexOf(Math.max(...xs)),
			cy = ys.indexOf(Math.max(...ys));
		const centered = cx / w > 0.18 && cx / w < 0.82 && cy / h > 0.18 && cy / h < 0.82;
		const coverage = Math.min(xs[cx]! / h, ys[cy]! / w);
		const mark = { x: offset + (left + right) / 2, width: w, center: (top + bottom) / 2, height: h };
		if (centered && coverage >= 0.55) marks.push(mark);
		else if (includeUncertain && centered && coverage >= 0.44) {
			marks.push({ ...mark, uncertain: true });
		}
	}
	return marks;
}

export function applyMarginPluses(rows: DocumentCableRow[], lines: RecognizedTextLine[], marks: Mark[]) {
	const anchors = rows
		.map((row) => {
			const line = lines.find(
				(line) =>
					line.boundingBox &&
					findDocumentCableLabels(line.text).some(
						(label) => enToRuVisual(label) === enToRuVisual(row.cableLabel)
					)
			);
			const box = line?.boundingBox;
			return box ? { row, center: box.top + box.height / 2, height: box.height } : null;
		})
		.filter((anchor) => anchor !== null);
	for (const mark of marks) {
		const candidates = anchors.filter(
			(anchor) => Math.abs(anchor.center - mark.center) <= Math.max(anchor.height * 0.8, mark.height * 0.65)
		);
		if (candidates.length === 1 && !mark.uncertain) {
			candidates[0]!.row.completed = true;
			candidates[0]!.row.markIssue = undefined;
			continue;
		}
		const nearby = candidates.length
			? candidates
			: anchors.filter(
					(anchor) => Math.abs(anchor.center - mark.center) <= Math.max(anchor.height * 1.5, mark.height)
				);
		for (const { row } of nearby) {
			if (!row.completed) row.markIssue = "Плюс на полях или его строка требуют сверки";
		}
	}
	return marks.some(
		(mark) =>
			!anchors.some(
				(anchor) => Math.abs(anchor.center - mark.center) <= Math.max(anchor.height * 1.5, mark.height)
			)
	);
}

function centers(positions: number[]) {
	const lines: number[] = [];
	let start = 0;
	for (let i = 0; i < positions.length; i++) {
		if (positions[i + 1] === positions[i]! + 1) continue;
		lines.push(Math.round((positions[start]! + positions[i]!) / 2));
		start = i + 1;
	}
	return lines;
}

export function readCompletionTable(pixels: PagePixels, lines: RecognizedDocumentLine[], page: number) {
	const { width, height } = pixels;
	const rules: number[] = [];
	for (let y = 0; y < height; y++) {
		let hits = 0;
		for (let x = 0; x < width; x += 2) hits += Number(dark(pixels, x, y));
		if (hits > width * 0.26) rules.push(y);
	}
	const horizontal = centers(rules);
	if (horizontal.length < 3) return null;
	const top = horizontal[0]!;
	const bottom = horizontal.at(-1)!;
	const vertical: number[] = [];
	for (let x = 0; x < width; x++) {
		let hits = 0;
		for (let y = top; y < bottom; y += 2) hits += Number(dark(pixels, x, y));
		if (hits > (bottom - top) * 0.32) vertical.push(x);
	}
	const columns = centers(vertical);
	const left = columns[0];
	const right = columns[1];
	if (left === undefined || right === undefined || right - left < 12 || right - left > width * 0.23)
		return null;

	const anchors = lines
		.flatMap<Pick<RecognizedTextLine, "text" | "boundingBox">>((line) =>
			line.words.length ? line.words : [line]
		)
		.flatMap((line) => {
			const box = line.boundingBox;
			return box ? [{ ...line, y: box.top + box.height / 2, x: box.left + box.width / 2 }] : [];
		});
	const header = anchors.find(
		(part) => part.x >= left && part.x <= right && /отметка|выполн/u.test(part.text.toLowerCase())
	);
	const bounds = horizontal.filter((y) => y >= (header?.y ?? top + 1));
	const column = (x: number) => columns.findIndex((boundary) => boundary > x) - 1;
	const headerBottom = bounds[0] ?? bottom;
	const headerParts = anchors.filter((part) => part.y >= top && part.y < headerBottom);
	const marking = headerParts.find((part) => /ккс|маркировка|марка/iu.test(part.text));
	const number = headerParts.find((part) => /№|номер/iu.test(part.text));
	const labelIndex = marking ? column(marking.x) : header && columns.length >= 7 ? 5 : -1;
	const numberIndex = number ? column(number.x) : header && columns.length >= 7 ? 4 : -1;
	const trustedMarks = [
		...findColumnPluses(pixels, left + 3, right - 3, true),
		...findColumnPluses(pixels, 0, left - 3, true),
		...findColumnPluses(pixels, columns.at(-1)! + 3, width, true),
	];
	const otherMarks = columns.slice(1, -1).flatMap((columnLeft, index) =>
		findColumnPluses(pixels, columnLeft + 3, columns[index + 2]! - 3).map((mark) => ({
			...mark,
			index: index + 1,
		}))
	);
	const rows: DocumentCableRow[] = [];
	for (const [index, top] of bounds.slice(0, -1).entries()) {
		const bottom = bounds[index + 1]!;
		if (bottom - top < 9) continue;
		const parts = anchors.filter((part) => part.y > top && part.y < bottom && part.x > left);
		const labelText = parts
			.filter((part) => labelIndex < 0 || column(part.x) === labelIndex)
			.sort((a, b) => a.x - b.x)
			.map((part) => part.text)
			.join(" ");
		const labels = [...new Set(findDocumentCableLabels(labelText).map(enToRuVisual))];
		const numbers = [
			...new Set(
				parts
					.filter((part) => numberIndex > 0 && column(part.x) === numberIndex)
					.flatMap((part) => part.text.match(/^(?:\d{1,8})(?:[.,]\d{1,8})?$/u) ?? [])
					.map((part) => part.replace(",", "."))
			),
		];
		const overlaps = (mark: Mark) =>
			mark.center + mark.height / 2 > top && mark.center - mark.height / 2 < bottom;
		const completed = trustedMarks.some(
			(mark) =>
				!mark.uncertain && mark.center - mark.height / 2 > top && mark.center + mark.height / 2 < bottom
		);
		const suspiciousMarks = otherMarks.some(
			(mark) =>
				overlaps(mark) &&
				!parts.some((part) => column(part.x) === mark.index && !/^[+＋]$/u.test(part.text.trim()))
		);
		const ocrPlus = parts.some((part) => /^[+＋]$/u.test(part.text.trim()));
		const markIssue = completed
			? undefined
			: trustedMarks.some(overlaps)
				? "Плюс неразборчив или находится на границе строк"
				: suspiciousMarks || ocrPlus
					? "Возможный плюс в другой ячейке требует сверки"
					: undefined;
		rows.push(
			documentCableRowSchema.parse({
				page,
				sourceRow: index + 1,
				cableLabel: labels.length === 1 ? labels[0] : "",
				cableNumber: numbers.length === 1 ? numbers[0] : "",
				sourceText: parts
					.map((part) => part.text)
					.join(" ")
					.slice(0, 4000),
				completed,
				markIssue,
				identityAmbiguous: labels.length > 1 || numbers.length > 1,
			})
		);
	}
	return rows;
}

// Project dark pixels onto slightly tilted scan lines. Require several long
// rules before changing an image, so ordinary text does not drive rotation.
export function estimateTableSkew(pixels: PagePixels) {
	const { width, height } = pixels;
	const ink: Array<[number, number]> = [];
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) if (dark(pixels, x, y)) ink.push([x, y]);
	}
	const score = (angle: number) => {
		const slope = Math.tan((angle * Math.PI) / 180);
		const buckets = new Uint16Array(height + 2 * width);
		for (const [x, y] of ink) buckets[Math.round(y - slope * x) + width]!++;
		let strong = 0;
		let weight = 0;
		for (const hits of buckets) {
			if (hits < width * 0.43) continue;
			strong++;
			weight += hits * hits;
		}
		return strong >= 3 ? weight : 0;
	};
	const straight = score(0);
	let best = straight * 1.3;
	let skew = 0;
	for (let angle = -4; angle <= 4; angle += 0.5) {
		if (angle === 0) continue;
		const weight = score(angle);
		if (weight > best) {
			best = weight;
			skew = angle;
		}
	}
	return skew;
}
