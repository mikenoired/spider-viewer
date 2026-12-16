import { RouteIcon, SearchIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { buildings, type Floor, formatMark } from "./levels";
import type { CableTrace, TraceIndex } from "./trace";

export function TracePanel({
	index,
	trace,
	onSelect,
	visit,
}: {
	index: TraceIndex;
	trace?: CableTrace;
	onSelect: (id: string) => void;
	visit: (floor: Floor) => void;
}) {
	const [query, setQuery] = useState("");
	const [open, setOpen] = useState(false);
	if (!index.entries.size) return null;
	if (trace) {
		const { stops, cable } = trace;
		const unknown = stops.some((stop) => !stop.floor);
		return (
			<div className="trace-panel">
				<div className="flex items-center gap-2">
					<RouteIcon className="size-4 shrink-0 text-orange-600" />
					<strong className="flex-1 wrap-anywhere">
						{cable.cableLabel} {cable.cableNumber !== cable.cableLabel && cable.cableNumber}
					</strong>
					<Button
						variant="ghost"
						size="icon"
						aria-label="Снять выделение кабеля"
						onClick={() => onSelect("")}>
						<XIcon />
					</Button>
				</div>
				<div className="trace-stops">
					{stops.map(({ name, floor, zone }, i) => (
						<span key={i}>
							{i > 0 && " → "}
							<button
								type="button"
								disabled={!floor}
								onClick={() => floor && visit(floor)}
								title={
									floor
										? buildings[floor.building] + " " + formatMark(floor.mark) + " м"
										: "Нет привязки к этажу"
								}>
								{name || "Не указано"}
								{zone ? " · " + zone : ""}
								{floor ? " " + formatMark(floor.mark) : ""}
							</button>
						</span>
					))}
				</div>
				<p className="text-xs text-muted-foreground" role="status">
					{unknown ? "Условный путь. Часть точек без привязки к этажу." : "Условный путь между помещениями"}
				</p>
				{cable.route && (
					<details className="mt-1 text-xs">
						<summary className="cursor-pointer">Трассировка из реестра</summary>
						<p className="whitespace-pre-wrap wrap-anywhere">{cable.route}</p>
					</details>
				)}
			</div>
		);
	}
	const matches: CableTrace["cable"][] = [];
	const needle = query.trim().toUpperCase();
	if (open)
		for (const { cable, search } of index.entries.values()) {
			if (search.includes(needle)) matches.push(cable);
			if (matches.length === 20) break;
		}
	return (
		<div
			className="trace-panel"
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
			}}
			onKeyDown={(event) => {
				if (event.key === "Escape" && open) {
					event.stopPropagation();
					setOpen(false);
				}
				if (event.key === "Enter" && event.target instanceof HTMLInputElement && matches.length === 1) {
					onSelect(matches[0]!.id);
					setOpen(false);
					setQuery("");
				}
			}}>
			<label className="trace-input">
				<SearchIcon className="size-4 shrink-0" />
				<input
					type="search"
					aria-label="Найти кабель"
					placeholder="Кабель, номер или помещение"
					value={query}
					onFocus={() => setOpen(true)}
					onClick={() => setOpen(true)}
					onChange={(event) => {
						setQuery(event.target.value);
						setOpen(true);
					}}
				/>
			</label>
			{open && (
				<div className="trace-results scrollbar-soft">
					{matches.map((cable) => (
						<button
							type="button"
							key={cable.id}
							onMouseDown={(event) => event.preventDefault()}
							onClick={() => {
								setOpen(false);
								setQuery("");
								onSelect(cable.id);
							}}>
							<strong>{cable.cableLabel}</strong>{" "}
							{cable.cableNumber !== cable.cableLabel && cable.cableNumber}
							<span className="block text-xs text-muted-foreground">
								{cable.fromRoom} → {cable.toRoom || "Не указано"} · {cable.cableJournal}
							</span>
						</button>
					))}
					{!matches.length && <p className="p-3">Кабелей не найдено</p>}
					{matches.length === 20 && <p className="p-3 text-xs">Первые 20 результатов. Уточните запрос.</p>}
				</div>
			)}
		</div>
	);
}
