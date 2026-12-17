import { createFileRoute, redirect } from "@tanstack/react-router";
import { format } from "date-fns";

import { HistoryPanel } from "@/components/cable-map/history-panel";
import { getBackdatedHistory } from "@/lib/cable-map/functions";

function getTodayIso() {
	return format(new Date(), "yyyy-MM-dd");
}

export const Route = createFileRoute("/app/backdated")({
	beforeLoad: ({ context }) => {
		if (context.auth?.role !== "super-admin") throw redirect({ to: "/app" });
	},
	loader: ({ abortController }) => {
		const today = getTodayIso();

		return getBackdatedHistory({
			signal: abortController.signal,
			data: {
				from: today,
				to: today,
			},
		});
	},
	component: BackdatedPage,
});

function BackdatedPage() {
	const entries = Route.useLoaderData();

	return <HistoryPanel initialEntries={entries} backdatedOnly />;
}
