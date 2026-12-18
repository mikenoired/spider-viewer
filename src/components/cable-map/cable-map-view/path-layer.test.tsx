import { expect, it } from "bun:test";

import { render } from "@testing-library/react";

import type { GraphCableView, GraphGroupView } from "@/lib/cable-map/shared";

import { PathArea } from "./path-layer";
import { MapSelection } from "./section/map-selection";

it("highlights the selected row even before acceptance and clears it without changing progress", () => {
	const row = { id: "row-a", cableId: "canonical", shaft: 1, progress: 0 } as GraphCableView;
	const group = {
		primaryRooms: [{ cables: [row] }],
		buckets: [
			{ shaft: 1, label: "1", threadCount: 1 },
			{ shaft: 2, label: "2", threadCount: 1 },
		],
	} as GraphGroupView;
	function view(selected?: GraphCableView) {
		return (
			<MapSelection.Provider
				value={{
					trace: selected ? { cable: selected, stops: [] } : undefined,
					showCable: () => {},
					priorityOnly: false,
					activeLevels: new Set(),
				}}>
				<PathArea group={group} height={180} side="dirty" />
			</MapSelection.Provider>
		);
	}
	const { container, rerender, unmount } = render(view(row));
	const lines = () => container.querySelectorAll("line[data-route-status]");
	expect(lines()).toHaveLength(1);
	expect(lines()[0]?.getAttribute("data-route-status")).toBe("neutral");
	expect(lines()[0]?.hasAttribute("data-installation-status")).toBe(false);
	expect(lines()[0]?.getAttribute("stroke-dasharray")).toBe("6 4");
	for (const [status, color] of [
		["mounted", "#f97316"],
		["commissioned", "#10b981"],
	] as const) {
		rerender(view({ ...row, installationStatus: status }));
		expect(lines()[0]?.getAttribute("stroke")).toBe(color);
		expect(lines()[0]?.hasAttribute("stroke-dasharray")).toBe(false);
	}
	rerender(view({ ...row, id: "row-b" }));
	expect(lines()).toHaveLength(0);
	rerender(view(row));
	expect(lines()).toHaveLength(1);
	rerender(view());
	expect(lines()).toHaveLength(0);
	expect(row.progress).toBe(0);
	expect(row.installationStatus).toBeUndefined();
	unmount();
});
