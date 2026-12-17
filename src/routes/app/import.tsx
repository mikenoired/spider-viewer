import { createFileRoute, redirect } from "@tanstack/react-router";

import { SnapshotImportForm } from "@/components/cable-map/snapshot-import-form";
import { InstallationImportForm } from "@/components/installation/installation-import-form";
import { getDemolitionImportSnapshot } from "@/lib/cable-map/functions";
import { getInstallationImportSnapshot } from "@/lib/installation/functions";

export const Route = createFileRoute("/app/import")({
	beforeLoad: ({ context }) => {
		if (context.auth?.role !== "super-admin") throw redirect({ to: "/app" });
	},
	loader: async ({ abortController }) => {
		const [demolitionSnapshot, installationSnapshot] = await Promise.all([
			getDemolitionImportSnapshot({ signal: abortController.signal }),
			getInstallationImportSnapshot({ signal: abortController.signal }),
		]);

		return {
			demolitionSnapshot,
			installationSnapshot,
		};
	},
	component: ImportSnapshotPage,
});

function ImportSnapshotPage() {
	const data = Route.useLoaderData();

	return (
		<div className="flex flex-col gap-4">
			<SnapshotImportForm snapshot={data.demolitionSnapshot} />
			<div className="px-4 pb-4">
				<InstallationImportForm snapshot={data.installationSnapshot} />
			</div>
		</div>
	);
}
