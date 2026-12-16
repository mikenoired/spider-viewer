import { describe, expect, it } from "bun:test";

import { buildLevelBands } from "../utils";
import { makeFloor } from "./architecture";
import { buildSection, centerHeight, formatMark } from "./levels";

function section(...labels: string[]) {
	return buildSection(
		buildLevelBands(labels.map((level) => ({ level, levelOrder: 0, dirtyGroups: [], cleanGroups: [] })))
	);
}
describe("unit section", () => {
	it("aligns the two solids on the same datum without mixing rooms at equal elevations", () => {
		const { floors, extra } = section(
			"Гермообъём · 13,2",
			"+13,20 м",
			"Гермообъем · 19.34",
			"19,2",
			"24",
			"24,6"
		);
		const byId = new Map(floors.map((f) => [f.id, f]));
		expect(extra).toHaveLength(0);
		expect(floors).toHaveLength(20);
		expect(byId.get("unit:13.2")?.bands.map((b) => b.level)).toEqual(["+13,20 м"]);
		expect(byId.get("containment:13.2")?.bands.map((b) => b.level)).toEqual(["Гермообъём · 13,2"]);
		expect(byId.get("unit:24")?.top).toBe(24.6);
		expect(byId.get("containment:19.34")?.top).toBe(25.7);
		expect(byId.get("unit:19.2")?.top).toBe(24);
		expect(centerHeight(byId.get("unit:24")!)).toBeCloseTo(24.3);
	});
	it("does not convert absent or out-of-range data to zero", () => {
		const { floors, extra } = section(
			"0",
			"−4,2",
			"Уровень не указан",
			"#Н/Д",
			"",
			"50.4",
			"Гермообъём · 45",
			"-4.21"
		);
		expect(extra.map((b) => b.level).sort()).toEqual(
			["Уровень не указан", "#Н/Д", "", "50.4", "Гермообъём · 45", "-4.21"].sort()
		);
		expect(floors.filter((f) => f.bands.length).map((f) => f.mark)).toEqual([0, -4.2]);
		expect(formatMark(-4.2)).toBe("-4,20");
	});
	it("retains each original report label within its floor interval", () => {
		const { floors } = section("13.2", "13,20", "14.5", "Гермообъём · 14,5");
		expect(floors.find((f) => f.id === "unit:13.2")!.bands.map((b) => b.level)).toEqual([
			"13.2",
			"13,20",
			"14.5",
		]);
		expect(floors.flatMap((f) => f.bands)).toHaveLength(4);
	});
	it("makes finite geometry with selectable meshes in world height even without imported rooms", () => {
		const { floors } = section();
		for (const floor of floors) {
			const mesh = makeFloor(floor);
			mesh.geometry.computeBoundingBox();
			expect(mesh.geometry.boundingBox!.min.y + mesh.position.y).toBeCloseTo(
				floor.mark === -4.2 ? -5.3 : floor.mark,
				3
			);
			expect(mesh.geometry.boundingBox!.max.y + mesh.position.y).toBeGreaterThanOrEqual(floor.top - 0.001);
			expect(mesh.geometry.getAttribute("position").array.every(Number.isFinite)).toBe(true);
			expect(mesh.geometry.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
			mesh.geometry.dispose();
			mesh.material.dispose();
		}
	});
});
