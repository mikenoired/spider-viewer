import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useEffect } from "react";

import { AppShell } from "@/components/layout/app-shell";
import { clearDocumentOcrJobs } from "@/lib/cable-map/document-ocr-job";

export const Route = createFileRoute("/app")({
	beforeLoad: ({ context }) => {
		if (!context.auth) throw redirect({ to: "/login" });
	},
	component: AppLayout,
});

function AppLayout() {
	const { auth } = Route.useRouteContext();
	const ownerId = auth?.id;
	useEffect(() => {
		if (ownerId) return () => clearDocumentOcrJobs(ownerId);
	}, [ownerId]);

	if (!auth) return null;

	return (
		<AppShell key={auth.id} user={auth}>
			<Outlet />
		</AppShell>
	);
}
