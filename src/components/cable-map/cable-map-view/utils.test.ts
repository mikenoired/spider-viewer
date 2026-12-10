import { describe, expect, it } from "bun:test";

import type { GraphGroupView, GraphRoomView } from "@/lib/cable-map/shared";

import { buildLevelBands } from "./utils";

function createRoom(overrides: Partial<GraphRoomView> = {}): GraphRoomView {
	return {
		id: "room-1",
		roomName: "101",
		cableCount: 1,
		threadCount: 2,
		totalLength: 10,
		progress: 0,
		roomRole: "primary",
		priorityAuthors: [],
		kanbanStatus: "in_progress",
		cables: [],
		...overrides,
	};
}

function createGroup(overrides: Partial<GraphGroupView> = {}): GraphGroupView {
	return {
		id: "group-1",
		groupKey: "dirty:dirty:ГЗ:Техэтаж",
		graphSide: "dirty",
		graphSubzone: "dirty",
		sourceZone: "ГЗ",
		level: "Техэтаж",
		levelOrder: 0,
		cableCount: 1,
		threadCount: 4,
		totalLength: 12,
		copperMassKg: 0,
		averageProgress: 0,
		primaryRooms: [],
		secondaryRooms: [],
		manualRooms: [],
		buckets: [
			{ shaft: 0, label: "Не заходит в КШ", threadCount: 4 },
			{ shaft: 1, label: "В КШ 1", threadCount: 0 },
			{ shaft: 2, label: "В КШ 2", threadCount: 0 },
			{ shaft: 3, label: "В КШ 3", threadCount: 0 },
			{ shaft: 4, label: "В КШ 4", threadCount: 0 },
		],
		...overrides,
	};
}

describe("buildLevelBands", () => {
	it("keeps non-numeric levels in the rendered board", () => {
		const bands = buildLevelBands([
			{
				level: "Техэтаж",
				levelOrder: 0,
				dirtyGroups: [createGroup()],
				cleanGroups: [],
			},
		]);

		expect(bands).toHaveLength(1);
		expect(bands[0]?.level).toBe("Техэтаж");
	});

	it("keeps compact single-row groups at the minimum row height", () => {
		const bands = buildLevelBands([
			{
				level: "0",
				levelOrder: 0,
				dirtyGroups: [
					createGroup({
						primaryRooms: [
							createRoom({ id: "r1", roomName: "101" }),
							createRoom({ id: "r2", roomName: "102" }),
						],
					}),
				],
				cleanGroups: [],
			},
		]);

		expect(bands[0]?.rows[0]?.height).toBe(172);
	});

	it("expands row height for priority rooms, wrapped room labels, and long manual rooms", () => {
		const priorityRooms = Array.from({ length: 6 }, (_, index) =>
			createRoom({
				id: `prio-${index}`,
				roomName: `АВ110${index}/помещ${index}`,
				cableCount: 2,
				threadCount: 4,
				totalLength: 12,
				priorityAuthors: ["ТАИ_Приоритет_Автор"],
			})
		);
		const manualRooms = Array.from({ length: 3 }, (_, index) => ({
			id: `manual-${index}`,
			roomName: `РучноеДлинноеНазваниеПомещения${index + 1}`,
			sourceZone: "ГЗ",
			level: "0",
		}));

		const bands = buildLevelBands([
			{
				level: "0",
				levelOrder: 0,
				dirtyGroups: [
					createGroup({
						primaryRooms: priorityRooms,
					}),
					createGroup({
						id: "group-2",
						sourceZone: "ЧЗ",
						manualRooms,
					}),
				],
				cleanGroups: [],
			},
		]);

		expect(bands[0]?.rows[0]?.height).toBeGreaterThanOrEqual(326);
		expect(bands[0]?.rows[1]?.height).toBeGreaterThanOrEqual(320);
		expect(bands[0]?.rows[1]?.startY).toBe(
			(bands[0]?.rows[0]?.startY ?? 0) + (bands[0]?.rows[0]?.height ?? 0)
		);
	});

	it("accounts for secondary destination rooms when showDestinationRooms is enabled", () => {
		const bands = buildLevelBands([
			{
				level: "3,6",
				levelOrder: 3.6,
				dirtyGroups: [
					createGroup({
						showDestinationRooms: true,
						primaryRooms: [
							createRoom({
								id: "p1",
								roomName: "10UJA01R001_ДЛИННЫЙ",
								priorityAuthors: ["Автор"],
							}),
						],
						secondaryRooms: [
							createRoom({
								id: "s1",
								roomName: "10UJA02R002_ДЛИННЫЙ",
								roomRole: "secondary",
								priorityAuthors: ["Автор"],
							}),
							createRoom({
								id: "s2",
								roomName: "10UJA03R003_ДЛИННЫЙ",
								roomRole: "secondary",
								priorityAuthors: ["Автор"],
							}),
							createRoom({
								id: "s3",
								roomName: "10UJA04R004_ДЛИННЫЙ",
								roomRole: "secondary",
								priorityAuthors: ["Автор"],
							}),
						],
					}),
				],
				cleanGroups: [],
			},
		]);

		expect(bands[0]?.rows[0]?.height).toBeGreaterThanOrEqual(240);
	});
});
