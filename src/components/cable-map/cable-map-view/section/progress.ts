import type { GraphCableView, GraphGroupView } from "@/lib/cable-map/shared";

export const statusLabels = { mounted: "Смонтирован", commissioned: "Налажен" };
export function progressFor(cables: GraphCableView[]) {
	const seen = new Set<string>();
	let mounted = 0,
		commissioned = 0,
		priority = 0,
		outstanding = 0;
	for (const cable of cables) {
		const id = cable.cableId ?? cable.id;
		if (seen.has(id)) continue;
		seen.add(id);
		if (cable.installationStatus) mounted++;
		if (cable.installationStatus === "commissioned") commissioned++;
		if (cable.priority) {
			priority++;
			if (cable.installationStatus !== "commissioned") outstanding++;
		}
	}
	const total = seen.size;
	const percent = (n: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);
	return {
		total,
		mounted,
		commissioned,
		priority,
		outstanding,
		remaining: total - mounted,
		mountPercent: percent(mounted),
		commissionPercent: percent(commissioned),
	};
}

export function groupProgress(groups: GraphGroupView[]) {
	return progressFor(groups.flatMap((g) => g.primaryRooms.flatMap((r) => r.cables)));
}
export type ProgressCounts = ReturnType<typeof progressFor>;
