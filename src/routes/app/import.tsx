import { createFileRoute, redirect } from "@tanstack/react-router";

import { SnapshotImportForm } from "@/components/cable-map/snapshot-import-form";
import { InstallationImportForm } from "@/components/installation/installation-import-form";
import { getDashboardData } from "@/lib/cable-map/functions";
import { getInstallationImportSnapshot } from "@/lib/installation/functions";

export const Route = createFileRoute("/app/import")({
	beforeLoad: ({ context }) => {
		if (context.auth?.role !== "super-admin") throw redirect({ to: "/app" });
	},
	loader: async () => {
		const [dashboardData, installationSnapshot] = await Promise.all([
			getDashboardData(),
			getInstallationImportSnapshot(),
		]);

		return {
			dashboardData,
			installationSnapshot,
		};
	},
	component: ImportSnapshotPage,
});

function ImportSnapshotPage() {
	const data = Route.useLoaderData();

	return (
		<div className="flex flex-col gap-4">
			<SnapshotImportForm snapshot={data.dashboardData.snapshot} />
			<div className="px-4 pb-4">
				<InstallationImportForm snapshot={data.installationSnapshot} />
			</div>
		</div>
	);
}
