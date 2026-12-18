import type { GraphCableView } from "@/lib/cable-map/shared";

import type { LevelBand } from "../types";
import { type Floor, groupsFor } from "./levels";

export type Stop = { name: string; roomId?: string; floor?: Floor; zone?: string };
type Entry = { cable: GraphCableView; source: Stop; search: string };
export type CableTrace = { cable: GraphCableView; stops: Stop[] };

function key(name: string) {
	return name.trim().toUpperCase();
}

export function buildTraceIndex(floors: Floor[], extra: LevelBand[]) {
	const rooms = new Map<string, Stop[]>();
	const entries = new Map<string, Entry>();
	function add(bands: LevelBand[], floor?: Floor) {
		for (const group of groupsFor(bands)) {
			// Legacy secondary rooms are placed on the sender's level.
			const visible = group.showDestinationRooms
				? [...group.primaryRooms, ...group.secondaryRooms]
				: group.primaryRooms;
			for (const room of visible) {
				const source = { roomId: room.id, name: room.roomName, zone: group.sourceZone, floor };
				const name = key(room.roomName);
				const matches = rooms.get(name) ?? [];
				matches.push(source);
				rooms.set(name, matches);
				for (const cable of room.cables) {
					const search = key(
						[cable.cableLabel, cable.cableNumber, cable.cableJournal, cable.fromRoom, cable.toRoom].join(" ")
					);
					entries.set(cable.id, { cable, source, search });
				}
			}
		}
	}
	for (const floor of floors) add(floor.bands, floor);
	add(extra);
	return { entries, rooms };
}

export type TraceIndex = ReturnType<typeof buildTraceIndex>;

export function traceCable(index: TraceIndex, id: string): CableTrace | undefined {
	const entry = index.entries.get(id);
	if (!entry) return;
	const { source, cable } = entry;
	function resolve(name: string, zone?: string): Stop {
		const candidates = (index.rooms.get(key(name)) ?? []).filter(
			(s) => zone === undefined || s.zone === zone
		);
		return name && candidates.length === 1 ? candidates[0]! : { name, zone };
	}
	// An opaque routing code is not an ordered list of rooms or shaft numbers.
	const tokens = (cable.route ?? "")
		.split(/→|->|[;>\n|]|,\s+/)
		.map((s) => s.trim())
		.filter(Boolean);
	if (key(tokens[0] ?? "") === key(cable.fromRoom)) tokens.shift();
	if (key(tokens.at(-1) ?? "") === key(cable.toRoom)) tokens.pop();
	const via = tokens.map((name) => (/^\d+$/.test(name) ? { name } : resolve(name)));
	return { cable, stops: [source, ...via, resolve(cable.toRoom, cable.toZone)] };
}
