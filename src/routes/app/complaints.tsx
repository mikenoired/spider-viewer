import { createFileRoute, redirect } from "@tanstack/react-router";

import { ComplaintsPage } from "@/components/complaints/complaints-page";
import { listComplaints } from "@/lib/complaints/functions";
import { COMPLAINTS_ENABLED } from "@/lib/complaints/shared";

export const Route = createFileRoute("/app/complaints")({
	beforeLoad: () => {
		if (!COMPLAINTS_ENABLED) throw redirect({ to: "/app" });
	},
	loader: async ({ context, abortController }) =>
		context.auth?.role === "super-admin" ? await listComplaints({ signal: abortController.signal }) : [],
	component: RoutePage,
});

function RoutePage() {
	const { auth } = Route.useRouteContext();
	const complaints = Route.useLoaderData();
	return <ComplaintsPage initialComplaints={complaints} canManage={auth?.role === "super-admin"} />;
}
