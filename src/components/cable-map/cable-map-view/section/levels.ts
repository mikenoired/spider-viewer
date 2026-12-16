import { containmentFloors, floorLimits, getFloorMark, reactorFloors } from "@/lib/cable-map/pse-floors";

import type { LevelBand } from "../types";

export type Building = "unit" | "containment";
export const buildings = { unit: "Энергоблок", containment: "Гермообъём" };

export type Floor = {
	id: string;
	building: Building;
	mark: number;
	top: number;
	bands: LevelBand[];
};

const containmentPrefix = /^гермообъ[её]м\s*[·:–—]?\s*/i;
export function formatMark(mark: number) {
	return (mark > 0 ? "+" : "") + mark.toFixed(2).replace(".", ",");
}

// Level order can be 0 for an unknown level. Only a numeric label can place it on the section.
export function buildSection(bands: LevelBand[]) {
	const extra: LevelBand[] = [];
	const floors: Floor[] = [];
	for (const building of ["unit", "containment"] as const) {
		const marks = building === "unit" ? reactorFloors : containmentFloors;
		const entries = new Map<number, LevelBand[]>(marks.map((m) => [m, []]));
		for (const band of bands) {
			const name = band.level.trim();
			if (containmentPrefix.test(name) !== (building === "containment")) continue;
			const label = name
				.replace(containmentPrefix, "")
				.replace(",", ".")
				.replace("−", "-")
				.replace(/\s*м$/i, "");
			const mark = getFloorMark(building === "containment", label);
			if (mark === undefined) extra.push(band);
			else entries.get(mark)!.push(band);
		}
		let top: number = floorLimits[building];
		for (const [mark, items] of entries) {
			floors.push({ building, mark, top, id: building + ":" + mark, bands: items });
			top = mark;
		}
	}
	return { floors, extra };
}

export function groupsFor(bands: LevelBand[]) {
	return bands.flatMap((band) =>
		band.rows.flatMap((row) => [row.dirtyGroup, row.cleanGroup].filter((group) => group !== null))
	);
}

export function centerHeight(floor: Floor) {
	return (floor.mark + floor.top) / 2;
}

// Dimensions shared by the orthographic camera and the HTML elevation scale.
export const sectionView = { center: 27, tilt: 0.195, width: 98, height: 74 };
export function markPosition(mark: number) {
	const { center, tilt, width, height } = sectionView;
	return (
		"calc(50% + " +
		((center - mark) * Math.cos(tilt)).toFixed(4) +
		" * min(" +
		100 / width +
		"cqw, " +
		100 / height +
		"cqh))"
	);
}

// A single scroll stop per elevation. Selecting the other building must not move the camera.
export function sharedLevels(floors: Floor[], preferred?: Building) {
	const marks = new Map<number, Floor>();
	for (const floor of floors) {
		if (!marks.has(floor.mark) || floor.building === preferred) marks.set(floor.mark, floor);
	}
	return [...marks.values()].sort((a, b) => b.mark - a.mark);
}
