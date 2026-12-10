import { useSyncExternalStore } from "react";

import type { DocumentEngine, DocumentPageResult } from "./document-ocr";
import { recognizeCachedTaskDocument } from "./document-ocr-cache";
import type { DocumentCableRow } from "./task-documents";

type Snapshot = {
	file: File;
	pages: DocumentPageResult[];
	totalPages: number | null;
	rows: DocumentCableRow[];
	message: string;
	running: boolean;
	rotation: number | null;
	engine: DocumentEngine;
};

type Job = { ownerId: string; controller: AbortController; snapshot: Snapshot };
const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

function notify() {
	for (const listener of listeners) listener();
}

function clearJob(key: string) {
	const job = jobs.get(key);
	if (!job) return;
	jobs.delete(key);
	job.controller.abort();
	notify();
}

export function clearDocumentOcrJobs(ownerId: string) {
	for (const [key, job] of jobs) {
		if (job.ownerId === ownerId) clearJob(key);
	}
}

async function startJob(
	key: string,
	ownerId: string,
	file: File,
	rotation: number | null,
	engine: DocumentEngine
) {
	if (jobs.get(key)?.snapshot.running) return;
	const controller = new AbortController();
	const job: Job = {
		ownerId,
		controller,
		snapshot: {
			file,
			pages: [],
			totalPages: null,
			rows: [],
			message: "Подготовка документа…",
			running: true,
			rotation,
			engine,
		},
	};
	jobs.set(key, job);
	notify();

	function update(patch: Partial<Snapshot>) {
		if (jobs.get(key) !== job) return;
		job.snapshot = { ...job.snapshot, ...patch };
		notify();
	}

	const { signal } = controller;
	let message: string;
	try {
		const cached = await recognizeCachedTaskDocument(
			ownerId,
			file,
			(page) => {
				if (!signal.aborted) update({ pages: [...job.snapshot.pages, page] });
			},
			(text, total) => {
				if (!signal.aborted) update({ message: text, totalPages: total ?? job.snapshot.totalPages });
			},
			signal,
			rotation,
			engine
		);
		signal.throwIfAborted();
		message = cached
			? "Открыт сохранённый черновик. Проверьте строки перед новым анализом базы."
			: "Распознавание закончено. Проверьте страницы, исправьте и подтвердите строки.";
	} catch (error) {
		message = signal.aborted
			? "Распознавание отменено. Частичный результат требует проверки."
			: error instanceof Error
				? error.message
				: "Ошибка распознавания.";
	}
	update({ running: false, message, rows: job.snapshot.pages.flatMap(({ rows }) => rows) });
}

export function useDocumentOcrJob(ownerId: string, listId?: string) {
	const key = JSON.stringify([ownerId, listId ?? null]);
	const job = useSyncExternalStore(
		subscribe,
		() => jobs.get(key)?.snapshot ?? null,
		() => null
	);
	return {
		job,
		start: (file: File, rotation: number | null, engine: DocumentEngine) =>
			startJob(key, ownerId, file, rotation, engine),
		cancel: () => jobs.get(key)?.controller.abort(),
		clear: () => clearJob(key),
	};
}
