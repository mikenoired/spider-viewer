import type { NavigateOptions } from "@tanstack/react-router";

export function loginTransition(): NavigateOptions["viewTransition"] {
	if (
		!document.startViewTransition ||
		!window.CSS?.supports?.("selector(:active-view-transition-type(login))") ||
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		return false;
	}

	return {
		types: ({ fromLocation, toLocation }) =>
			fromLocation?.pathname === "/login" && toLocation.pathname === "/app" ? ["login"] : false,
	};
}
