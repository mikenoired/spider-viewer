import { createContext } from "react";

import { sectionRoomGrid } from "../config";
import type { CableTrace } from "./trace";

export const MapSelection = createContext<{
	trace?: CableTrace;
	showCable: (id: string) => void;
	priorityOnly: boolean;
	activeLevels: Set<string>;
} | null>(null);

export const roomRow = `section-room ${sectionRoomGrid} border-b border-border/70 py-2.5 text-[13px]`;
