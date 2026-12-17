import { afterEach, expect, it } from "bun:test";

import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppShell } from "@/components/layout/app-shell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getRouter } from "@/router";

afterEach(cleanup);

it("returns to the map with fresh data and ignores an interrupted visit", async () => {
	const root = createRootRoute();
	const app = createRoute({
		path: "app",
		getParentRoute: () => root,
		component: () => (
			<TooltipProvider>
				<AppShell user={{ id: "reader", login: "reader", role: "user", department: "tai" }}>
					<Outlet />
				</AppShell>
			</TooltipProvider>
		),
	});
	const remarks = createRoute({
		path: "remarks",
		getParentRoute: () => app,
		component: () => <h1>Проверка замечаний</h1>,
	});
	let visits = 0;
	let interrupted: AbortSignal | undefined;
	const second = Promise.withResolvers<void>();
	const map = createRoute({
		path: "/",
		getParentRoute: () => app,
		loader: async ({ abortController }) => {
			const revision = ++visits;
			if (revision === 2) {
				interrupted = abortController.signal;
				await second.promise;
			}
			return revision;
		},
		component: () => <h1>Снимок {map.useLoaderData()}</h1>,
	});
	const { defaultPreload, defaultGcTime, defaultPendingComponent, defaultPendingMs, defaultPendingMinMs } =
		getRouter().options;
	const router = createRouter({
		history: createMemoryHistory({ initialEntries: ["/app/remarks"] }),
		routeTree: root.addChildren([app.addChildren([map, remarks])]),
		defaultPreload,
		defaultGcTime,
		defaultPendingComponent,
		defaultPendingMs,
		defaultPendingMinMs,
	});
	await router.load();
	render(<RouterProvider router={router} />);
	const open = (name: string) => fireEvent.click(screen.getByRole("link", { name }));
	const mapLink = screen.getByRole("link", { name: "Карта монтажа" });
	expect(mapLink.hasAttribute("aria-current")).toBe(false);
	fireEvent.touchStart(mapLink);
	expect(visits).toBe(0);
	open("Карта монтажа");
	await screen.findByText("Снимок 1");
	expect(screen.queryByLabelText("Хлебные крошки")).toBeNull();
	open("Замечания");
	await screen.findByText("Проверка замечаний");
	open("Карта монтажа");
	await screen.findByText("Загрузка страницы…");
	expect(screen.queryByText("Снимок 1")).toBeNull();
	open("Замечания");
	await waitFor(() => expect(interrupted?.aborted).toBe(true));
	second.resolve();
	await screen.findByText("Проверка замечаний");
	open("Карта монтажа");
	await screen.findByText("Снимок 3");
	expect(screen.getByRole("link", { current: "page" }).textContent).toBe("Карта монтажа");
});
