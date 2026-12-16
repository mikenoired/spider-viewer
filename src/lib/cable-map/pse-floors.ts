export type PseFloor = { level: string; levelOrder: number };

export const pseUnknownFloor: PseFloor = {
	level: "Уровень не указан",
	levelOrder: Number.MIN_SAFE_INTEGER,
};

export const reactorFloors = [45.6, 41.4, 36.6, 33.6, 28.8, 24.6, 24, 19.2, 16.6, 13.2, 6.6, 3.6, 0, -4.2];
export const containmentFloors = [36.6, 33.6, 29.4, 25.7, 19.34, 13.2];
export const floorLimits = { unit: 50.4, containment: 45 } as const;
const containmentRoom = /^[ГG][АA]/i;

export function getPseRoomKey(room: string, zone?: string) {
	return zone === undefined ? room : JSON.stringify([room, zone]);
}

function isContainmentRoom(room: string, zone?: string) {
	return zone === undefined ? containmentRoom.test(room) : zone === "ГО";
}

export function getFloorMark(containment: boolean, value: unknown) {
	const height = String(value ?? "")
		.trim()
		.replace(",", ".");
	if (typeof value !== "number" && !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(height)) return;
	const z = Number(height);
	if (!Number.isFinite(z) || z >= (containment ? floorLimits.containment : floorLimits.unit)) return;
	return (containment ? containmentFloors : reactorFloors).find((mark) => mark <= z);
}

export function buildPseRoomFloors(observations: Array<{ room: string; zone?: string; z: unknown }>) {
	const votesByRoom = new Map<string, { containment: boolean; votes: Map<number, number> }>();
	for (const { room, zone, z } of observations) {
		const containment = isContainmentRoom(room, zone);
		const mark = getFloorMark(containment, z);
		if (mark === undefined) continue;
		const key = getPseRoomKey(room, zone);
		const roomVotes = votesByRoom.get(key) ?? { containment, votes: new Map<number, number>() };
		roomVotes.votes.set(mark, (roomVotes.votes.get(mark) ?? 0) + 1);
		votesByRoom.set(key, roomVotes);
	}

	const floors = new Map<string, PseFloor>();
	for (const [key, { containment, votes }] of votesByRoom) {
		const ranked = [...votes].sort((left, right) => right[1] - left[1]);
		const [mark, count] = ranked[0]!;
		if (count === ranked[1]?.[1]) continue;
		const label = String(mark).replace(".", ",");
		floors.set(key, {
			level: containment ? `Гермообъём · ${label}` : label,
			levelOrder: mark,
		});
	}
	return floors;
}
