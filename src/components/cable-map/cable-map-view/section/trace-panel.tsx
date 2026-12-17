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
			<div className="max-h-[min(230px,30svh)] shrink-0 overflow-auto border-b bg-card px-4 py-3 text-sm">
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
				<div className="mt-1 mb-1.5 wrap-anywhere text-[13px]">
					{stops.map(({ name, floor, zone }, i) => (
						<span key={i}>
							{i > 0 && " → "}
							<button
								type="button"
								className="max-w-full cursor-pointer py-1 font-semibold text-(--ink) enabled:hover:underline disabled:cursor-default disabled:text-muted-foreground"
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
			className="relative z-2 shrink-0"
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
			<label className="flex items-center gap-2  bg-muted px-3 py-2 focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring">
				<SearchIcon className="size-4 shrink-0" />
				<input
					type="search"
					className="w-full min-w-0 text-base outline-none md:text-sm"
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
				<div className="scrollbar-soft absolute inset-x-0 top-full max-h-[min(310px,38svh)] overflow-auto overscroll-contain rounded-lg border bg-popover text-sm shadow-lg">
					{matches.map((cable) => (
						<button
							type="button"
							key={cable.id}
							className="w-full cursor-pointer wrap-anywhere px-3.5 py-2.5 text-left hover:bg-muted focus-visible:bg-muted"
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
