import { expect, it } from "bun:test";

import { applyMarginPluses, findMarginPluses, readCompletionTable } from "./task-document-marks";
import { documentCableRowSchema } from "./task-documents";

it("finds a margin cross, ignores interior crosses and solid boxes, and binds only one row", () => {
	const width = 1000,
		height = 500,
		data = new Uint8ClampedArray(width * height * 4).fill(255);
	function pixel(x: number, y: number) {
		const i = (y * width + x) * 4;
		data[i] = data[i + 1] = data[i + 2] = 0;
	}
	function plus(x: number, y: number) {
		for (let d = -10; d <= 10; d++)
			for (let t = -1; t <= 1; t++) {
				pixel(x + d, y + t);
				pixel(x + t, y + d);
			}
	}
	plus(25, 100);
	plus(920, 160);
	plus(924, 220);
	plus(910, 280);
	plus(500, 200);
	for (let x = 15; x < 35; x++) for (let y = 300; y < 320; y++) pixel(x, y);
	const rows = ["1HX98K176", "1HX98K177", "1HX98K178", "1HX98K179"].map((cableLabel) =>
		documentCableRowSchema.parse({ page: 1, cableLabel })
	);
	const lines = rows.flatMap((row, i) => [
		{
			text: row.cableLabel,
			confidence: 90,
			boundingBox: { left: 100, top: 90 + i * 60, width: 150, height: 20 },
		},
		{
			text: "0326092672",
			confidence: 90,
			boundingBox: { left: 810, top: 90 + i * 60, width: [75, 88, 120, 145][i]!, height: 20 },
		},
	]);
	const marks = findMarginPluses({ width, height, data }, lines);
	applyMarginPluses(rows, lines, marks);
	expect(rows.map((row) => row.completed)).toEqual([true, true, false, false]);
	expect(rows.map((row) => Boolean(row.markIssue))).toEqual([false, false, true, false]);
});
it("does not guess completion when two cable rows share the same vertical anchor", () => {
	const rows = ["1HX98K176", "1HX98K177"].map((cableLabel) =>
		documentCableRowSchema.parse({ page: 1, cableLabel })
	);
	const lines = rows.map((row) => ({
		text: row.cableLabel,
		confidence: 90,
		boundingBox: { left: 100, top: 90, width: 150, height: 20 },
	}));
	applyMarginPluses(rows, lines, [{ center: 100, height: 21 }]);
	expect(rows.every((row) => !row.completed && row.markIssue)).toBe(true);
});

it("recognizes first-column and legacy margin pluses and flags isolated interior marks", () => {
	const width = 1000;
	const height = 400;
	const data = new Uint8ClampedArray(width * height * 4).fill(255);
	function pixel(x: number, y: number) {
		const i = (y * width + x) * 4;
		data[i] = data[i + 1] = data[i + 2] = 0;
	}
	function plus(x: number, y: number) {
		for (let delta = -9; delta <= 9; delta++) {
			pixel(x + delta, y);
			pixel(x, y + delta);
		}
	}
	for (const y of [35, 90, 150, 210, 270]) for (let x = 70; x <= 960; x++) pixel(x, y);
	for (const x of [70, 165, 260, 355, 450, 545, 735, 960]) for (let y = 35; y <= 270; y++) pixel(x, y);
	plus(110, 125);
	plus(30, 240);
	plus(790, 180);

	const line = (text: string, left: number, y: number) => ({
		text,
		confidence: 99,
		words: [],
		boundingBox: { left, top: y - 10, width: 40, height: 20 },
	});
	const rows = readCompletionTable(
		{ width, height, data },
		[
			line("отметка", 85, 60),
			line("№ кабеля", 475, 60),
			line("Марка", 570, 60),
			line("3.0001", 470, 120),
			line("1HX98K176", 580, 120),
			line("1HX98K177", 580, 180),
		],
		1
	);
	expect(rows?.map((row) => [row.sourceRow, row.cableLabel, row.cableNumber, row.completed])).toEqual([
		[1, "1НХ98К176", "3.0001", true],
		[2, "1НХ98К177", "", false],
		[3, "", "", true],
	]);
	expect(rows?.[1]?.markIssue).toBe("Возможный плюс в другой ячейке требует сверки");
});

it("assigns crosses to whole markings across visually equivalent alphabets", () => {
	const rows = ["1BX98K176", "1BX98K1760"].map((cableLabel) =>
		documentCableRowSchema.parse({ page: 1, cableLabel })
	);
	const lines = [
		{ text: "001 1BX98K1760", confidence: 90, boundingBox: { left: 100, top: 90, width: 150, height: 20 } },
		{ text: "002 1ВХ98К176", confidence: 90, boundingBox: { left: 100, top: 190, width: 150, height: 20 } },
	];
	applyMarginPluses(rows, lines, [
		{ center: 100, height: 21 },
		{ center: 200, height: 21 },
	]);
	expect(rows.map((row) => row.completed)).toEqual([true, true]);
});
