import { expect, it } from "bun:test";

import type { GraphGroupView } from "@/lib/cable-map/shared";

import { buildLevelBands } from "../utils";
import { buildSection, sharedLevels } from "./levels";
import { buildTraceIndex, traceCable } from "./trace";

it("scrolls both buildings once per elevation and preserves the closer marks", () => {
	const { floors } = buildSection([]);
	const list = sharedLevels(floors, "containment");
	expect(list.map((f) => f.mark)).toEqual([
		45.6, 41.4, 36.6, 33.6, 29.4, 28.8, 25.7, 24.6, 24, 19.34, 19.2, 16.6, 13.2, 6.6, 3.6, 0, -4.2,
	]);
	expect(list.find((f) => f.mark === 13.2)?.building).toBe("containment");
	expect(sharedLevels(floors, "unit").find((f) => f.mark === 13.2)?.building).toBe("unit");
});

function fixture(showDestinationRooms = true) {
	const rows = [
		["0", "ЗКД", "А101"],
		["19,2", "ЗКД", "А102"],
		["Гермообъём · 19,34", "ГО", "А101"],
		["Прочее", "МЗ", "Б101"],
	] as const;
	const cables = [
		{ id: "1", fromRoom: "А101", toRoom: "А101", toZone: "ГО", route: "А101 → А102 → А101" },
		{ id: "2", fromRoom: "А101", toRoom: "А101", route: "3125" },
		{ id: "3", fromRoom: "А101", toRoom: "Б101" },
		{ id: "4", fromRoom: "А101", toRoom: "" },
	];
	const bands = buildLevelBands(
		rows.map(([level, sourceZone, roomName], i) => {
			const room = { roomName, priorityAuthors: [], cables: i === 0 ? cables : [] };
			const group = {
				sourceZone,
				manualRooms: [],
				buckets: [],
				showDestinationRooms,
				primaryRooms: i === 2 ? [] : [room],
				secondaryRooms: i === 2 ? [room] : [],
			} as unknown as GraphGroupView;
			return { level, levelOrder: 0, dirtyGroups: [group], cleanGroups: [] };
		})
	);
	const { floors, extra } = buildSection(bands);
	return buildTraceIndex(floors, extra);
}
it("follows ordered stops, resolving a destination by zone, even when room names coincide", () => {
	expect(traceCable(fixture(), "1")?.stops.map((s) => s.floor?.id)).toEqual([
		"unit:0",
		"unit:19.2",
		"containment:19.34",
	]);
});
it("keeps ambiguous, legacy, missing and out-of-range points unplaced", () => {
	const index = fixture();
	expect(traceCable(index, "2")?.stops.map((s) => s.floor?.mark)).toEqual([0, undefined, undefined]);
	expect(traceCable(index, "3")?.stops.at(-1)?.floor).toBeUndefined();
	expect(traceCable(index, "4")?.stops.at(-1)?.floor).toBeUndefined();
	expect(traceCable(fixture(false), "1")?.stops.at(-1)?.floor).toBeUndefined();
	expect(traceCable(index, "absent")).toBeUndefined();
});

it("keeps a neutral route across levels without altering progress or interpreting register codes as coordinates", () => {
	const index = fixture();
	const entry = index.entries.get("1")!;
	entry.cable.route = "А101 → А102, А101";
	entry.cable.progress = 42;
	expect(traceCable(index, "1")?.stops.map((s) => s.floor?.id)).toEqual([
		"unit:0",
		"unit:19.2",
		"containment:19.34",
	]);
	expect(entry.cable.installationStatus).toBeUndefined();
	expect(entry.cable.progress).toBe(42);
	entry.cable.route = "12.3/1, 2/5, 6.7/2";
	expect(traceCable(index, "1")?.stops.filter((s) => s.floor)).toHaveLength(2);
	expect(traceCable(index, "1")?.cable.route).toBe(entry.cable.route);
});
