import { expect, it } from "bun:test";

import type { GraphCableView } from "@/lib/cable-map/shared";

import { progressFor } from "./progress";

it("counts a commissioned cable once in both stages, independent of manual progress or multiple rows", () => {
	const cable = {
		id: "a",
		cableId: "1",
		priority: true,
		installationStatus: "commissioned",
		progress: 0,
	} as GraphCableView;
	expect(
		progressFor([
			cable,
			{ ...cable, id: "b" },
			{ ...cable, cableId: "2", installationStatus: "mounted" },
			{ ...cable, cableId: "3", priority: false, progress: 100, installationStatus: undefined },
		])
	).toMatchObject({
		total: 3,
		mounted: 2,
		commissioned: 1,
		remaining: 1,
		mountPercent: 66.7,
		commissionPercent: 33.3,
		priority: 2,
		outstanding: 1,
	});
	expect(progressFor([])).toMatchObject({ total: 0, mountPercent: 0, commissionPercent: 0 });
});
