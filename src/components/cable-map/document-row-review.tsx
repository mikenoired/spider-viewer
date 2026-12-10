import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
	type DocumentPageResult,
	type DocumentRowReread,
	rereadDocumentRow,
} from "@/lib/cable-map/document-ocr";
import type { DocumentCableRow } from "@/lib/cable-map/task-documents";

export type DocumentReviewItem = { row: DocumentCableRow; suggestedLabel: string | null };

type Reread = DocumentRowReread | null;
const keyOf = (row: DocumentCableRow) => JSON.stringify([row.page, row.cableLabel, row.sourceText]);

export function DocumentRowReview({
	review,
	rows,
	pages,
	disabled,
	onBusyChange,
	onApply,
}: {
	review: DocumentReviewItem[];
	rows: DocumentCableRow[];
	pages: DocumentPageResult[];
	disabled: boolean;
	onBusyChange: (busy: boolean) => void;
	onApply: (index: number, label: string) => void;
}) {
	const [results, setResults] = useState<Map<string, Reread>>(new Map());
	const [running, setRunning] = useState(false);
	const [message, setMessage] = useState("");
	const controller = useRef<AbortController | null>(null);
	useEffect(() => () => controller.current?.abort(), []);
	const indexes = new Map(rows.map((row, index) => [keyOf(row), index]));
	const remaining = review.filter(({ row }) => indexes.has(keyOf(row)));
	const pending = remaining.filter(({ row }) => !results.has(keyOf(row)));

	async function reread() {
		const abort = new AbortController();
		controller.current = abort;
		setRunning(true);
		onBusyChange(true);
		try {
			const byPage = new Map(pages.map((page) => [page.page, page]));
			for (const [index, { row }] of pending.entries()) {
				abort.signal.throwIfAborted();
				setMessage(`Повторное чтение: ${index + 1} из ${pending.length}`);
				const page = byPage.get(row.page);
				const result = page ? await rereadDocumentRow(page, row.cableLabel, abort.signal) : null;
				abort.signal.throwIfAborted();
				setResults((previous) => new Map(previous).set(keyOf(row), result));
			}
			setMessage("Сверьте варианты с оригиналом. Маркировки не изменены.");
		} catch (error) {
			setMessage(
				abort.signal.aborted ? "Повторное чтение отменено." : `Ошибка чтения строки: ${String(error)}`
			);
		} finally {
			setRunning(false);
			onBusyChange(false);
		}
	}

	if (!remaining.length) return null;
	return (
		<details className="rounded border p-2 text-sm" open>
			<summary>Строки, требующие сверки: {remaining.length}</summary>
			<p className="my-2 text-muted-foreground">Сверьте вариант с оригиналом, прежде чем подставлять его.</p>
			{running ? (
				<Button type="button" variant="outline" onClick={() => controller.current?.abort()}>
					Отменить повторное чтение
				</Button>
			) : (
				<Button
					type="button"
					variant="outline"
					disabled={disabled || pending.length === 0}
					onClick={() => void reread()}>
					Перечитать несовпавшие строки
				</Button>
			)}
			<p role="status">{message}</p>
			<ul className="mt-2 max-h-80 divide-y overflow-auto">
				{remaining.map(({ row, suggestedLabel }, position) => {
					const key = keyOf(row);
					const result = results.get(key);
					const index = indexes.get(key)!;
					return (
						<li key={position} className="space-y-2 py-2">
							<p>
								Страница {row.page}, строка {index + 1}: <strong>{row.cableLabel}</strong>
							</p>
							{result?.preview ? (
								<img
									src={result.preview}
									alt={`Фрагмент строки ${index + 1}, страница ${row.page}`}
									className="max-w-full"
								/>
							) : null}
							{result === null ? <p>Фрагмент не определён. Откройте исходную страницу.</p> : null}
							{result?.labels.length === 0 ? <p>Повторное чтение не дало другого варианта.</p> : null}
							<div className="flex flex-wrap gap-2">
								{[...new Set([...(result?.labels ?? []), ...(suggestedLabel ? [suggestedLabel] : [])])].map(
									(label) => (
										<Button
											key={label}
											type="button"
											variant="outline"
											size="sm"
											disabled={running || disabled || !result?.preview}
											onClick={() => onApply(index, label)}>
											{result?.labels.includes(label) ? "Из фрагмента" : "Из базы"}: {label}
										</Button>
									)
								)}
							</div>
						</li>
					);
				})}
			</ul>
		</details>
	);
}
