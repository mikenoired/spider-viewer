import { createFileRoute, redirect } from "@tanstack/react-router";

import { UserManagementPanel } from "@/components/auth/user-management-panel";
import { getManagedUsers } from "@/lib/auth/auth.functions";

type UsersSearch = {
	create: boolean;
};

export const Route = createFileRoute("/app/users")({
	beforeLoad: ({ context }) => {
		if (context.auth?.role !== "super-admin") throw redirect({ to: "/app" });
	},
	validateSearch: (search): UsersSearch => ({
		create: search.create === "1" || search.create === true,
	}),
	loader: ({ abortController }) => getManagedUsers({ signal: abortController.signal }),
	component: UsersPage,
});

function UsersPage() {
	const data = Route.useLoaderData();
	const { auth } = Route.useRouteContext();
	const { create } = Route.useSearch() as UsersSearch;

	if (!auth) return null;

	return <UserManagementPanel data={data} currentUser={auth} openCreateInitially={create} />;
}
