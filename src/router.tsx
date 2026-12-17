import { createRouter as createTanStackRouter, useRouter } from "@tanstack/react-router";

import { AppProviders } from "@/components/app-providers";
import { Button } from "@/components/ui/button";
import type { AuthSession } from "@/lib/auth/shared";

import { routeTree } from "./routeTree.gen";

export function getRouter() {
	const router = createTanStackRouter({
		routeTree,
		context: {
			auth: null as AuthSession | null,
		},
		Wrap: AppProviders,
		scrollRestoration: true,
		// Hovering over menu items must not start authenticated, full-snapshot requests.
		defaultPreload: false,
		// Mount each page with fresh data. Revalidating the current route still happens in place.
		defaultGcTime: 0,
		defaultPendingMs: 120,
		defaultPendingMinMs: 0,
		defaultPendingComponent: PagePending,
		defaultErrorComponent: PageError,
	});

	return router;
}

function PagePending() {
	return (
		<div role="status" className="p-4 text-sm text-muted-foreground">
			Загрузка страницы…
		</div>
	);
}

function PageError() {
	const router = useRouter();
	return (
		<div role="alert" className="flex flex-wrap items-center gap-3 p-4 text-sm">
			Не удалось открыть страницу.
			<Button variant="outline" size="sm" onClick={() => void router.invalidate()}>
				Повторить
			</Button>
		</div>
	);
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
