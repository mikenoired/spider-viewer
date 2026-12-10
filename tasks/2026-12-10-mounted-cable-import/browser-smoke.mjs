import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Run with local Vite on port 4319 and Playwright installed outside the project.
const base = new URL(process.env.SPIDER_OCR_BASE ?? "http://127.0.0.1:4319");
assert.equal(base.hostname, "127.0.0.1");
const tools = process.env.SPIDER_BROWSER_TOOLS;
assert.ok(tools, "Set SPIDER_BROWSER_TOOLS to the directory containing node_modules/playwright-core");
const { chromium } = await import(
	pathToFileURL(path.join(tools, "node_modules/playwright-core/index.mjs")).href
);
const browser = await chromium.launch({ executablePath: process.env.SPIDER_CHROMIUM_BINARY });
try {
	const context = await browser.newContext({ serviceWorkers: "block" });
	const external = [];
	await context.route("**/*", (route) => {
		const url = new URL(route.request().url());
		if (["http:", "https:"].includes(url.protocol) && url.origin !== base.origin) {
			external.push(url.origin);
			return route.abort();
		}
		return route.continue();
	});
	const page = await context.newPage();
	await page.route(new URL("/ocr-test", base).href, (route) =>
		route.fulfill({ contentType: "text/html", body: "<!doctype html><title>OCR verification</title>" })
	);
	await page.goto(new URL("/ocr-test", base).href);
	const labels = ["1HX98K176", "1HV44K190", "1LA34K782", "1BB58K321", "1MR26K523", "1UA57K631"];
	const marked = [0, 2, 5];
	const { png, jpeg, legacy, damagedGrid } = await page.evaluate(
		({ labels, marked }) => {
			const canvas = document.createElement("canvas");
			canvas.width = 1240;
			canvas.height = 1000;
			const drawing = canvas.getContext("2d");
			drawing.fillStyle = "white";
			drawing.fillRect(0, 0, canvas.width, canvas.height);
			drawing.fillStyle = "#191919";
			drawing.font = "34px Arial";
			drawing.fillText("Ведомость прокладки", 200, 80);
			drawing.fillText("Отметка", 77, 194);
			drawing.fillText("№", 490, 194);
			drawing.fillText("Маркировка", 640, 194);
			drawing.lineWidth = 3;
			for (const x of [65, 225, 300, 385, 475, 625, 935, 1165]) drawing.fillRect(x, 134, 3, 672);
			for (let i = 0; i < 8; i++) drawing.fillRect(65, 134 + i * 96, 1100, 3);
			for (const [index, label] of labels.entries()) {
				const y = 290 + index * 96;
				drawing.fillText(`3.000${index + 1}`, 490, y);
				drawing.fillText(label, 640, y);
				drawing.fillText("Участок", 954, y);
			}
			drawing.strokeStyle = "#193a76";
			drawing.lineWidth = 5;
			drawing.lineCap = "round";
			for (const index of [...marked, 1]) {
				const x = index === 1 ? 300 : 85;
				const y = 278 + index * 96;
				drawing.beginPath();
				drawing.moveTo(x + 41, y + 1);
				drawing.quadraticCurveTo(x + 58, y - 2, x + 72, y - 1);
				drawing.moveTo(x + 57, y - 15);
				drawing.quadraticCurveTo(x + 55, y - 1, x + 58, y + 15);
				drawing.stroke();
			}
			const tilted = document.createElement("canvas");
			tilted.width = 1340;
			tilted.height = 1110;
			const photo = tilted.getContext("2d");
			photo.fillStyle = "#cecac0";
			photo.fillRect(0, 0, tilted.width, tilted.height);
			photo.translate(59, 25);
			photo.rotate((1.7 * Math.PI) / 180);
			photo.drawImage(canvas, 0, 0);
			const png = canvas.toDataURL();
			const jpeg = tilted.toDataURL("image/jpeg", 0.88);
			drawing.fillStyle = "white";
			for (let i = 0; i < 7; i++) drawing.fillRect(70, 139 + i * 96, 150, 88);
			drawing.fillStyle = "#193a76";
			for (const index of marked) {
				const y = 278 + index * 96;
				drawing.fillRect(20, y - 1, 28, 3);
				drawing.fillRect(33, y - 13, 3, 27);
			}
			const legacy = canvas.toDataURL();
			drawing.fillStyle = "white";
			for (const i of [2, 4, 6]) drawing.fillRect(65, 134 + i * 96, 1100, 3);
			return { png, jpeg, legacy, damagedGrid: canvas.toDataURL() };
		},
		{ labels, marked }
	);
	const paper = await context.newPage();
	await paper.setContent(
		`<style>@page{size:A4;margin:0}img{width:205mm}div{break-before:page}</style><img src="${png}"><div><p style="font-size:38px">${labels[0]} Текстовый PDF</p></div>`
	);
	const pdf = await paper.pdf({ preferCSSPageSize: true });
	await paper.close();

	async function recognize(fileName, url, cancelAfterFirstPage = false, rotation = 0) {
		return page.evaluate(
			async ({ fileName, url, cancelAfterFirstPage, rotation }) => {
				const { recognizeTaskDocument } = await import("/src/lib/cable-map/document-ocr.ts");
				const file = new File([await (await fetch(url)).blob()], fileName);
				const aborter = new AbortController();
				const pages = [];
				try {
					await recognizeTaskDocument(
						file,
						(page) => {
							pages.push({ engine: page.engine, rows: page.rows, text: page.text, error: page.error });
							if (cancelAfterFirstPage) aborter.abort();
						},
						() => undefined,
						aborter.signal,
						rotation
					);
				} catch (error) {
					if (!cancelAfterFirstPage || error.name !== "AbortError") throw error;
					return { pages, canceled: true };
				}
				return { pages, canceled: false };
			},
			{ fileName, url, cancelAfterFirstPage, rotation }
		);
	}

	const normalize = (label) =>
		label.replace(/[АВЕКМНОРСТУХ]/g, (letter) => "ABEKMHOPCTYX"["АВЕКМНОРСТУХ".indexOf(letter)]);
	const expected = labels.map((label, index) => [label, marked.includes(index)]);
	function checkRows(page, engine, expectedRows = expected) {
		assert.equal(page.error, null);
		assert.equal(page.engine, engine);
		assert.deepEqual(
			page.rows.map((row) => [normalize(row.cableLabel), row.completed]),
			expectedRows
		);
	}
	const pdfUrl = `data:application/pdf;base64,${pdf.toString("base64")}`;
	const scan = (await recognize("scan.png", png)).pages[0];
	checkRows(scan, "paddle");
	assert.match(scan.rows[1].markIssue, /Плюс|плюс/u);
	checkRows((await recognize("legacy.png", legacy)).pages[0], "paddle");
	checkRows((await recognize("damaged-grid.png", damagedGrid)).pages[0], "paddle");
	checkRows((await recognize("photo.jpg", jpeg)).pages[0], "paddle");
	const mixed = await recognize("mixed.pdf", pdfUrl);
	assert.equal(mixed.pages.length, 2);
	checkRows(mixed.pages[0], "paddle");
	checkRows(mixed.pages[1], "paddle", [[labels[0], false]]);
	const canceled = await recognize("canceled.pdf", pdfUrl, true);
	assert.equal(canceled.canceled, true);
	assert.equal(canceled.pages.length, 1);
	if (process.env.SPIDER_OCR_HANDWRITING) {
		const data = await readFile(process.env.SPIDER_OCR_HANDWRITING);
		const hand = await recognize("handwriting.png", `data:image/png;base64,${data.toString("base64")}`);
		assert.equal(hand.pages[0].engine, "paddle");
		assert.match(hand.pages[0].text, /мир\s+меняется\s+быстро/iu);
	}
	await page.route("**/vision/paddle-0.4.2/recognition.tar", (route) => route.fulfill({ status: 503 }));
	checkRows((await recognize("unavailable-model.png", png)).pages[0], "tesseract");
	assert.deepEqual(external, []);
	process.stdout.write(
		"OCR smoke passed: exact synthetic labels and pluses, mixed PDF, cancellation, model failure, same origin\n"
	);
} finally {
	await browser.close();
}
