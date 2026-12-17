import { createFileRoute } from "@tanstack/react-router";

import { CableMapView } from "@/components/cable-map/cable-map-view";
import { canEditProgress, canManageManualRooms } from "@/lib/auth/shared";
import { getDashboardData, getDemolitionKanban } from "@/lib/cable-map/functions";

export const Route = createFileRoute("/app/")({
	validateSearch: (search): { view?: "map" } => (search.view === "map" ? { view: "map" } : {}),
	loaderDeps: ({ search }) => ({ view: search.view }),
	loader: ({ deps }) => (deps.view === "map" ? getDashboardData() : getDemolitionKanban()),
	component: AppHomePage,
});

function AppHomePage() {
	const data = Route.useLoaderData();
	const navigate = Route.useNavigate();
	const { auth } = Route.useRouteContext();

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
