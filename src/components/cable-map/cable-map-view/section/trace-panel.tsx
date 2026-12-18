import { RouteIcon, SearchIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { buildings, type Floor, formatMark } from "./levels";
import { statusLabels } from "./progress";
import type { CableTrace, TraceIndex } from "./trace";

export function TracePanel({
	query,
	setQuery,
	index,
	trace,
	onSelect,
	priorityOnly,
	visit,
}: {
	query: string;
	setQuery: (value: string) => void;
	priorityOnly: boolean;
	index: TraceIndex;
	trace?: CableTrace;
	onSelect: (id: string) => void;
	visit: (floor: Floor) => void;
}) {
	const [open, setOpen] = useState(false);

	if (trace) {
		const { stops, cable } = trace;
		const unknown = stops.some((stop) => !stop.floor);
		return (
			<div
				data-route-status={cable.installationStatus ?? "neutral"}
				className="trace-panel max-h-[max(10rem,28dvh)] flex-none overflow-auto px-4 py-2 text-sm">
				<div className="flex items-center gap-2">
					<RouteIcon
						className={cn(
							"size-4 shrink-0",
							cable.installationStatus === "commissioned"
								? "text-emerald-500"
								: cable.installationStatus
									? "text-orange-500"
									: "text-muted-foreground"
						)}
					/>
					<strong className="flex-1 wrap-anywhere">
						<span className="block text-xs text-muted-foreground">
							{cable.installationStatus ? statusLabels[cable.installationStatus] : "Монтаж не подтверждён"}
						</span>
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
				<div className="trace-stops my-1 pointer-coarse:[&_button]:min-h-11 text-[13px] wrap-anywhere [&_button]:max-w-full [&_button]:cursor-pointer [&_button]:py-1 [&_button]:font-medium [&_button]:text-(--ink) [&_button:disabled]:text-muted-foreground [&_button:enabled:hover]:underline">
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
					Координат трассы нет.{" "}
					{unknown ? "Часть точек без привязки к этажу." : "Выделены известные помещения и этажи."}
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
			if ((!priorityOnly || cable.priority) && search.includes(needle)) matches.push(cable);
			if (matches.length === 20) break;
		}
	return (
		<div
			className="trace-panel relative z-20 flex-none px-3 pt-2 text-sm"
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
			}}
			onKeyDown={(event) => {
				if (event.key === "Escape" && open) {
					event.preventDefault();
					event.stopPropagation();
					setOpen(false);
				}
				if (
					event.key === "Enter" &&
					event.target instanceof HTMLInputElement &&
					matches.length === 1 &&
					matches[0]
				) {
					onSelect(matches[0]!.id);
					setOpen(false);
				}
			}}>
			<label className="trace-input flex items-center gap-2 rounded-xl bg-muted/75 px-3 py-2 focus-within:ring-2 focus-within:ring-ring [&_input]:min-w-0 [&_input]:w-full [&_input]:text-base [&_input]:outline-none sm:[&_input]:text-sm">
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
				<div className="trace-results scrollbar-soft absolute inset-x-2 top-full z-30 mt-1 max-h-[min(310px,40dvh)] overflow-y-auto overscroll-contain rounded-xl border bg-popover shadow-lg [&_button]:w-full [&_button]:cursor-pointer [&_button]:px-3 [&_button]:py-2 [&_button]:text-left [&_button]:wrap-anywhere [&_button:disabled]:cursor-default [&_button:disabled]:opacity-70 [&_button:hover]:bg-muted">
					{matches.map((cable) => (
						<button
							type="button"
							key={cable.id}
							onMouseDown={(event) => event.preventDefault()}
							onClick={() => {
								setOpen(false);
								onSelect(cable.id);
							}}>
							<span
								className={cn(
									"float-right ml-1 text-xs",
									cable.installationStatus === "commissioned"
										? "text-emerald-700 dark:text-emerald-300"
										: cable.installationStatus
											? "text-orange-700 dark:text-orange-300"
											: "text-muted-foreground"
								)}>
								{cable.installationStatus ? statusLabels[cable.installationStatus] : "Нет приёмки"}
							</span>
							<strong>
								{cable.priority ? "★ " : ""}
								{cable.cableLabel}
							</strong>{" "}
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
