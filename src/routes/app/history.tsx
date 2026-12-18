import { createFileRoute, redirect } from "@tanstack/react-router";
import { format } from "date-fns";
import { useState } from "react";

import { HistoryPanel } from "@/components/cable-map/history-panel";
import { Button } from "@/components/ui/button";
import { getAccountActions } from "@/lib/auth/account-actions";
import { getHistory } from "@/lib/cable-map/functions";

function getTodayIso() {
	return format(new Date(), "yyyy-MM-dd");
}

export const Route = createFileRoute("/app/history")({
	beforeLoad: ({ context }) => {
		if (context.auth?.role !== "super-admin") throw redirect({ to: "/app" });
	},
	loader: async ({ abortController: { signal } }) => {
		const today = getTodayIso();
		const [entries, actions] = await Promise.all([
			getHistory({ data: { from: today, to: today }, signal }),
			getAccountActions({ data: undefined, signal }),
		]);
		return { entries, actions };
	},
	component: HistoryPage,
});

function HistoryPage() {
	const { entries, actions } = Route.useLoaderData();
	const [loaded, setLoaded] = useState(actions);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState("");
	async function more() {
		const last = loaded.rows.at(-1);
		if (!last || pending) return;
		setPending(true);
		setError("");
		try {
			const next = await getAccountActions({ data: { time: last.createdAt, id: last.id } });
			setLoaded({ rows: [...loaded.rows, ...next.rows], hasMore: next.hasMore });
		} catch {
			setError("Не удалось загрузить журнал.");
		} finally {
			setPending(false);
		}
	}
	return (
		<div className="min-w-0 space-y-4">
			<details className="rounded border p-3">
				<summary className="cursor-pointer pointer-coarse:min-h-11 pointer-coarse:py-2">
					Журнал действий аккаунтов
				</summary>
				<div
					role="region"
					aria-label="Журнал действий аккаунтов"
					tabIndex={0}
					className="max-h-96 overflow-auto overscroll-x-contain focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
					<table className="w-full text-sm">
						<thead>
							<tr>
								<th>Время (МСК)</th>
								<th>Аккаунт</th>
								<th>Действие</th>
								<th>Результат</th>
							</tr>
						</thead>
						<tbody>
							{loaded.rows.map((row) => (
								<tr key={row.id} className="border-t">
									<td>{new Date(row.createdAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}</td>
									<td>{row.accountLogin}</td>
									<td>{row.action}</td>
									<td>
										{row.outcome === "succeeded" ? "Успешно" : row.outcome === "failed" ? "Ошибка" : "Начато"}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
				{!loaded.rows.length ? <p>Действий пока нет.</p> : null}
				{error ? <p role="alert">{error}</p> : null}
				{loaded.hasMore ? (
					<Button type="button" disabled={pending} onClick={() => void more()}>
						Показать более ранние
					</Button>
				) : null}
			</details>
			<HistoryPanel initialEntries={entries} />
		</div>
	);
}
