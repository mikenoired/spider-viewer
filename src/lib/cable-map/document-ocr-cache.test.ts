import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { webcrypto } from "node:crypto";

import { IDBFactory } from "fake-indexeddb";

import * as documentOcr from "./document-ocr";
import type { DocumentPageResult } from "./document-ocr";
import { recognizeCachedTaskDocument } from "./document-ocr-cache";
import { extractDocumentCableRows } from "./task-documents";

const originalIndexedDB = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, "crypto");
let recognize: ReturnType<typeof spyOn<typeof documentOcr, "recognizeTaskDocument">>;
const documentFile = (text = "synthetic") => new File([`%PDF-1.7 ${text}`], "task.pdf");
const result = (): DocumentPageResult => ({
	page: 1,
	text: "1HX98K176",
	rows: extractDocumentCableRows("1HX98K176", 1),
	preview: "",
	rotation: 0,
	error: null,
});

beforeEach(() => {
	Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new IDBFactory() });
	Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto });
	recognize = spyOn(documentOcr, "recognizeTaskDocument").mockImplementation(async (_file, onPage) =>
		onPage(result())
	);
});

afterEach(() => {
	recognize.mockRestore();
	if (originalIndexedDB) Object.defineProperty(globalThis, "indexedDB", originalIndexedDB);
	else Reflect.deleteProperty(globalThis, "indexedDB");
	if (originalCrypto) Object.defineProperty(globalThis, "crypto", originalCrypto);
	else Reflect.deleteProperty(globalThis, "crypto");
});

describe("task document OCR cache", () => {
	it("replays raw OCR by owner, content and rotation and retains only one result", async () => {
		const file = documentFile();
		const signal = new AbortController().signal;
		const run = (owner: string, input = file, rotation: number | null = null) =>
			recognizeCachedTaskDocument(owner, input, mock(), mock(), signal, rotation);

		const edit = (page: DocumentPageResult) => {
			page.rows[0]!.cableLabel = "edited";
		};
		await expect(recognizeCachedTaskDocument("a", file, edit, mock(), signal, null)).resolves.toBe(false);
		const replay = mock();
		await expect(
			recognizeCachedTaskDocument("a", documentFile(), replay, mock(), signal, null)
		).resolves.toBe(true);
		expect(replay).toHaveBeenCalledWith(result());
		await expect(run("b")).resolves.toBe(false);
		await expect(run("a")).resolves.toBe(false);
		await expect(run("a", file, 90)).resolves.toBe(false);
		await expect(run("a", documentFile("different"), 90)).resolves.toBe(false);
		expect(recognize).toHaveBeenCalledTimes(5);
	});

	it("does not cache a partially failed OCR run or a cancelled run", async () => {
		const file = documentFile();
		const run = (signal = new AbortController().signal) =>
			recognizeCachedTaskDocument("a", file, mock(), mock(), signal, null);
		recognize.mockImplementationOnce(async (_file, onPage) => {
			onPage(result());
			onPage({ ...result(), page: 2, rows: [], error: "Unreadable page" });
		});
		await expect(run()).resolves.toBe(false);

		const controller = new AbortController();
		recognize.mockImplementationOnce(async (_file, onPage) => {
			onPage(result());
			controller.abort();
		});
		await expect(run(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
		await expect(run()).resolves.toBe(false);
		await expect(run()).resolves.toBe(true);
		expect(recognize).toHaveBeenCalledTimes(3);
	});
});
