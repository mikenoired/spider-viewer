import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { CableMapView } from "@/components/cable-map/cable-map-view";
import { canEditProgress, canManageManualRooms } from "@/lib/auth/shared";
import { getDashboardData, getDemolitionKanban, getMapRevision } from "@/lib/cable-map/functions";

export const Route = createFileRoute("/app/")({
	validateSearch: (search): { view?: "map" } => (search.view === "map" ? { view: "map" } : {}),
	loaderDeps: ({ search }) => ({ view: search.view }),
	loader: ({ deps, abortController }) =>
		deps.view === "map"
			? getDashboardData({ signal: abortController.signal })
			: getDemolitionKanban({ signal: abortController.signal }),
	component: AppHomePage,
});

function AppHomePage() {
	const data = Route.useLoaderData();
	const navigate = Route.useNavigate();
	const { auth } = Route.useRouteContext();

	const router = useRouter();
	const revision = "revision" in data ? data.revision : undefined;
	useEffect(() => {
		if (!revision) return;
		const controller = new AbortController();
		let busy = false;
		const refresh = async () => {
			if (busy || document.hidden || !navigator.onLine || document.querySelector('[role="dialog"]')) return;
			busy = true;
			try {
				const current = await getMapRevision({ signal: controller.signal });
				if (!controller.signal.aborted && current !== revision) await router.invalidate();
			} catch {
				// A transient disconnect must leave the current map usable until the next check.
			} finally {
				busy = false;
			}
		};
		const timer = window.setInterval(refresh, 30_000);
		document.addEventListener("visibilitychange", refresh);
		window.addEventListener("online", refresh);
		return () => {
			controller.abort();
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", refresh);
			window.removeEventListener("online", refresh);
		};
	}, [revision, router]);
	if (!auth) return null;

	return (
		<CableMapView
			data={data}
			onViewChange={(view) => {
				void navigate({ search: { view: view === "map" ? "map" : undefined } });
			}}
			canEditProgress={canEditProgress(auth.role)}
			canManageManualRooms={canManageManualRooms(auth.role)}
			role={auth.role}
			session={auth}
		/>
	);
}
