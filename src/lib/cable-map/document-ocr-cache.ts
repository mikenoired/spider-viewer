import {
	type DocumentEngine,
	type DocumentOcrProgress,
	type DocumentPageResult,
	recognizeTaskDocument,
} from "./document-ocr";
import { taskDocumentMaxBytes, validateTaskDocument } from "./task-documents";

const databaseName = "spider-viewer-task-document-ocr";
const storeName = "results";
const slot = "latest";
// Bump whenever OCR preprocessing, recognition, or row extraction changes.
const ocrAlgorithmVersion = 5;

type CacheEntry = { key: string; pages: DocumentPageResult[] };

function openCache(factory: IDBFactory) {
	return new Promise<IDBDatabase>((resolve, reject) => {
		const request = factory.open(databaseName, 1);
		let blocked = false;
		request.onupgradeneeded = () => request.result.createObjectStore(storeName);
		request.onblocked = () => {
			blocked = true;
			reject(new Error("Task document OCR cache is blocked."));
		};
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			const db = request.result;
			if (blocked) db.close();
			else {
				db.onversionchange = () => db.close();
				resolve(db);
			}
		};
	});
}

function runCacheRequest<T>(
	db: IDBDatabase,
	mode: IDBTransactionMode,
	signal: AbortSignal,
	requestFor: (store: IDBObjectStore) => IDBRequest<T>
) {
	return new Promise<T>((resolve, reject) => {
		signal.throwIfAborted();
		const transaction = db.transaction(storeName, mode);
		const request = requestFor(transaction.objectStore(storeName));
		function abort() {
			try {
				transaction.abort();
			} catch (error) {
				// A committing transaction can no longer be aborted.
				if (!(error instanceof DOMException) || error.name !== "InvalidStateError") throw error;
			}
		}
		signal.addEventListener("abort", abort, { once: true });
		transaction.oncomplete = () => {
			signal.removeEventListener("abort", abort);
			resolve(request.result);
		};
		transaction.onabort = () => {
			signal.removeEventListener("abort", abort);
			reject(
				signal.aborted ? signal.reason : (transaction.error ?? new Error("OCR cache transaction aborted."))
			);
		};
	});
}

export async function recognizeCachedTaskDocument(
	ownerId: string,
	file: File,
	onPage: (page: DocumentPageResult) => void,
	onProgress: DocumentOcrProgress,
	signal: AbortSignal,
	rotation: number | null,
	engine: DocumentEngine = "paddle"
): Promise<boolean> {
	signal.throwIfAborted();
	let db: IDBDatabase | undefined;
	let key: string | undefined;
	let cached: CacheEntry | undefined;
	try {
		try {
			const factory = globalThis.indexedDB;
			const subtle = globalThis.crypto?.subtle;
			if (ownerId && factory && subtle && file.size > 0 && file.size <= taskDocumentMaxBytes) {
				db = await openCache(factory);
				signal.throwIfAborted();
				const digest = await subtle.digest("SHA-256", await file.arrayBuffer());
				const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(
					""
				);
				key = JSON.stringify([ownerId, hash, ocrAlgorithmVersion, rotation, engine]);
				cached = await runCacheRequest<CacheEntry | undefined>(db, "readonly", signal, (store) =>
					store.get(slot)
				);
			}
		} catch (error) {
			signal.throwIfAborted();
			console.warn("Could not read the task document OCR cache.", error);
		}
		signal.throwIfAborted();
		if (cached && cached.key === key) {
			// The hash does not cover the filename or MIME type, which OCR also validates.
			await validateTaskDocument(file);
			signal.throwIfAborted();
			onProgress("Результат распознавания загружен из кэша", cached.pages.length);
			for (const page of cached.pages) {
				signal.throwIfAborted();
				onPage(page);
			}
			signal.throwIfAborted();
			return true;
		}

		let pages: DocumentPageResult[] | undefined = db && key ? [] : undefined;
		await recognizeTaskDocument(
			file,
			(page) => {
				// Snapshot the OCR output before consumers can attach edits or matches.
				if (page.error !== null || (engine === "paddle" && page.engine === "tesseract")) pages = undefined;
				else pages?.push({ ...page, rows: page.rows.map((row) => ({ ...row })) });
				onPage(page);
			},
			onProgress,
			signal,
			rotation,
			engine
		);
		signal.throwIfAborted();
		if (db && key && pages?.length) {
			const entry: CacheEntry = { key, pages };
			try {
				await runCacheRequest(db, "readwrite", signal, (store) => store.put(entry, slot));
			} catch (error) {
				signal.throwIfAborted();
				console.warn("Could not save the task document OCR cache.", error);
			}
		}
		signal.throwIfAborted();
		return false;
	} finally {
		db?.close();
	}
}
