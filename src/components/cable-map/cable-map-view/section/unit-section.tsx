import { ChevronUpIcon, SearchIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { DashboardData } from "@/lib/cable-map/shared";
import { cn } from "@/lib/utils";

import { FlatMap } from "../flat-map";
import type { LevelBand } from "../types";
import { FloorSidebar } from "./floor-sidebar";
import { buildings, buildSection, type Floor, formatMark, groupsFor } from "./levels";
import { MapSelection } from "./map-selection";
import { MapToolbar } from "./map-toolbar";
import { ModelView } from "./model-view";
import { groupProgress } from "./progress";
import { InstallationProgress } from "./progress-bar";
import { buildTraceIndex, traceCable } from "./trace";
import { TracePanel } from "./trace-panel";

export type SectionProps = {
	levelBands: LevelBand[];
	canEditProgress: boolean;
	canManageManualRooms: boolean;
	canExportDailyReport: boolean;
	exportingDailyReport: boolean;
	exportingLevel: string | null;
	handleDailyReportExport: (level?: string) => Promise<void>;
};

function initialFloor(floors: Floor[]) {
	const populated = floors.filter((f) => f.bands.length > 0);
	return populated.find((f) => f.mark === 13.2) ?? populated[0] ?? floors[0]!;
}

function BuildingSwitch({
	active,
	floors,
	choose,
	hasExtra,
}: {
	active?: Floor;
	floors: Floor[];
	choose: (floor?: Floor) => void;
	hasExtra: boolean;
}) {
	return (
		<div className="section-switch relative z-10 mx-auto mt-2 flex max-w-full flex-wrap justify-center rounded-3xl border border-white/40 bg-(--glass) p-1 text-xs text-foreground shadow-sm backdrop-blur-md sm:text-[13px] [&_button]:cursor-pointer [&_button]:rounded-3xl [&_button]:px-[clamp(7px,2vw,15px)] [&_button]:py-1.5 [&_button]:font-medium [&_button]:transition [&_button:hover]:bg-card [&_button[aria-pressed=true]]:bg-(--signal) [&_button[aria-pressed=true]]:text-white">
			{(["unit", "containment"] as const).map((building) => (
				<button
					type="button"
					key={building}
					aria-pressed={active?.building === building}
					onClick={() => {
						const choices = floors.filter((f) => f.building === building);
						const nearest = active
							? choices.reduce((a, b) =>
									Math.abs(a.mark - active.mark) <= Math.abs(b.mark - active.mark) ? a : b
								)
							: initialFloor(choices);
						choose(nearest);
					}}>
					{buildings[building]}
				</button>
			))}
			{hasExtra && (
				<button
					type="button"
					aria-pressed={!active}
					onClick={() => {
						choose();
					}}>
					Прочее
				</button>
			)}
		</div>
	);
}

function useFloorChoice(floors: Floor[], hasExtra: boolean, blocked: boolean) {
	const [selected, setSelected] = useState<string | undefined>(() =>
		!floors.some((f) => f.bands.length) && hasExtra ? "extra" : undefined
	);
	const [pinned, setPinned] = useState<string>();
	const [hovered, setHovered] = useState<string>();
	const [last, setLast] = useState(() => initialFloor(floors).id);
	const id = pinned ?? selected ?? hovered;
	const focus = floors.find((f) => f.id === id);
	const active =
		id === "extra" && hasExtra
			? undefined
			: (focus ?? floors.find((f) => f.id === last) ?? initialFloor(floors));
	function choose(floor?: Floor) {
		const next = floor?.id ?? "extra";
		setHovered(undefined);
		setSelected(next);
		if (floor) setLast(next);
		if (pinned) setPinned(floor?.id);
	}
	function select(floor?: Floor) {
		if (blocked || (pinned && (!floor || pinned === floor.id))) return;
		if (floor && floor.id !== selected) {
			choose(floor);
			return;
		}
		setHovered(undefined);
		setSelected(undefined);
		setPinned(undefined);
	}
	function hover(floor?: Floor) {
		if (!blocked && !pinned && !selected) {
			setHovered(floor?.id);
			if (floor) setLast(floor.id);
		}
	}
	useEffect(() => {
		if (blocked || pinned) return;
		function clear(event: KeyboardEvent) {
			if (event.key === "Escape" && !event.defaultPrevented) {
				setSelected(undefined);
				setHovered(undefined);
			}
		}
		window.addEventListener("keydown", clear);
		return () => window.removeEventListener("keydown", clear);
	}, [blocked, pinned]);
	return {
		selected,
		active,
		focus,
		choose,
		select,
		hover,
		pinned: !!pinned,
		pin: () => {
			setPinned(pinned ? undefined : active?.id);
			setSelected(undefined);
			setHovered(undefined);
		},
	};
}

export function UnitSection({ data, flat, ...props }: SectionProps & { data: DashboardData; flat: boolean }) {
	const { levelBands } = props;
	const { floors, extra } = useMemo(() => buildSection(levelBands), [levelBands]);

	const [priorityOnly, setPriorityOnly] = useState(false);
	const [catalogMode, setCatalogMode] = useState<boolean>();
	const [compact, setCompact] = useState(false);
	const [query, setQuery] = useState("");
	const [detailsOpen, setDetailsOpen] = useState(false);
	const [short, setShort] = useState(false);
	const catalog = catalogMode ?? (compact && !short);
	const container = useRef<HTMLElement>(null);
	const [blocked, setBlocked] = useState(false);
	const overlay = useRef(new Set<string>());
	const overlayChanged = useCallback((id: string, open: boolean) => {
		if (open) overlay.current.add(id);
		else overlay.current.delete(id);
		setBlocked(overlay.current.size > 0);
	}, []);
	useEffect(() => {
		// Changing inspector hosts unmounts room forms. Re-measure once the draft closes.
		if (blocked) return;
		const observer = new ResizeObserver(([entry]) => {
			if (overlay.current.size || !entry?.contentRect.width) return;
			const narrow = entry.contentRect.width < 920;
			setCompact(narrow || entry.contentRect.height < 460);
			setShort(entry.contentRect.height < 460);
			if (!narrow && entry.contentRect.height >= 460) setDetailsOpen(false);
		});
		observer.observe(container.current!);
		return () => observer.disconnect();
	}, [blocked]);
	const choice = useFloorChoice(floors, !!extra.length, blocked || detailsOpen);
	const { active, choose, pinned } = choice;
	const bands = active?.bands ?? extra;
	const traces = useMemo(() => buildTraceIndex(floors, extra), [floors, extra]);
	const [cableId, setCableId] = useState("");
	const trace = useMemo(() => traceCable(traces, cableId), [traces, cableId]);
	const stats = useMemo(() => {
		const overall = groupProgress(groupsFor(levelBands));
		const byFloor = new Map(floors.map((f) => [f.id, groupProgress(groupsFor(f.bands))]));
		const priority = new Map<string, number>();
		for (const [id, p] of byFloor) if (p.outstanding) priority.set(id, p.outstanding);
		byFloor.set("extra", groupProgress(groupsFor(extra)));
		return { overall, byFloor, priority };
	}, [floors, levelBands, extra]);
	function showCable(id: string) {
		setDetailsOpen(false);
		const next = id === cableId ? "" : id;
		setCableId(next);
		if (!next) {
			setCatalogMode(undefined);
			return;
		}
		const first = traceCable(traces, id)?.stops.find((stop) => stop.floor);
		if (!pinned && first?.floor) choose(first.floor);
		setCatalogMode(false);
	}
	const selection = {
		trace,
		showCable,
		priorityOnly,
		activeLevels: new Set(bands.map((b) => b.level)),
	};
	const inspector = (
		<>
			<TracePanel
				index={traces}
				query={query}
				setQuery={setQuery}
				trace={trace}
				onSelect={showCable}
				priorityOnly={priorityOnly}
				visit={(floor) => {
					choose(floor);
					setDetailsOpen(false);
					setCatalogMode(true);
				}}
			/>
			<FloorSidebar
				active={active}
				floors={floors}
				bands={bands}
				counts={stats.byFloor.get(active?.id ?? "extra")!}
				pinned={pinned}
				pin={choice.pin}
				choose={choose}
				controls={props}
				overlayChanged={overlayChanged}
			/>
		</>
	);
	return (
		<MapSelection.Provider value={selection}>
			<section
				ref={container}
				data-compact={compact}
				data-selected={choice.selected}
				data-pinned={pinned}
				aria-label="Карта монтажа"
				className={cn(
					"unit-section relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-card tabular-nums [--glass:var(--glass-base)] [--ink:#274c70] [--mist:#dceaf8] [--signal:#0366bd] dark:[--ink:#cbe3fa] dark:[--mist:#0e2137] dark:[--signal:#075caa]",
					"flex"
				)}>
				<MapToolbar
					compact={compact}
					priorityOnly={priorityOnly}
					filter={() => {
						if (!priorityOnly && trace && !trace.cable.priority) showCable("");
						setPriorityOnly(!priorityOnly);
					}}
					counts={stats.overall}
				/>
				<div
					className={cn(
						"section-body grid min-h-0 flex-1",
						compact
							? "grid-cols-1 grid-rows-[minmax(0,1fr)]"
							: "grid-cols-[minmax(0,1fr)_clamp(324px,28%,400px)] grid-rows-[minmax(0,1fr)]"
					)}>
					<div
						className={cn(
							"section-model relative min-h-0 flex-col overflow-hidden text-(--ink) [background:radial-gradient(ellipse_at_42%_42%,#ffffffa6,transparent_71%),linear-gradient(160deg,#f1f6fc_4%,var(--mist)_56%,#cedff4)] before:pointer-events-none before:absolute before:inset-0 before:bg-[radial-gradient(currentColor_0.7px,transparent_1px)] before:bg-size-[17px_17px] before:opacity-[.13] dark:[background:radial-gradient(ellipse_at_40%_40%,#23466a,transparent_68%),linear-gradient(155deg,#102439,#081626)]",
							flat ? "hidden" : "flex"
						)}>
						{!short && (
							<BuildingSwitch active={active} floors={floors} choose={choose} hasExtra={extra.length > 0} />
						)}
						<ModelView
							floors={floors}
							trace={trace}
							active={catalog ? active : choice.focus}
							catalogMode={catalog}
							pinned={pinned}
							blocked={blocked || detailsOpen}
							visible={!flat}
							focused={!!choice.focus}
							priority={stats.priority}
							hover={choice.hover}
							select={choice.select}
							scrollToFloor={choose}
						/>
						{active && (
							<button
								type="button"
								className={cn(
									compact || short ? "bottom-1" : "bottom-8",
									"section-overview absolute left-2.5 cursor-pointer rounded-3xl border bg-(--glass) px-3 py-2 text-xs font-medium backdrop-blur-md motion-safe:transition motion-safe:hover:scale-[1.025] pointer-coarse:min-h-11"
								)}
								onClick={() => setCatalogMode(!catalog)}>
								{catalog ? "Общий вид" : "Листать этажи"}
							</button>
						)}
						<div
							hidden={compact || short}
							className="section-hint px-2 py-2 text-center text-[11px] sm:text-xs">
							{!active
								? "Уровни вне шкалы"
								: pinned
									? "Этаж закреплён"
									: catalog
										? "Листайте оба корпуса вверх и вниз"
										: choice.selected
											? "Повторное нажатие снимает выбор"
											: "Выберите этаж на модели"}
						</div>
					</div>
					{flat && <FlatMap {...props} data={data} />}
					{!compact && (
						<aside className="section-inspector flex min-h-0 min-w-0 flex-col overflow-y-auto border-l bg-(--glass-base)">
							{inspector}
						</aside>
					)}
				</div>
				{compact && (
					<div className="flex items-center border-t bg-(--glass-base)">
						<Sheet
							open={detailsOpen}
							onOpenChange={(open) => {
								if (!blocked) setDetailsOpen(open);
							}}>
							<SheetTrigger asChild>
								<Button
									variant="ghost"
									aria-label="Этаж и поиск кабеля"
									className="h-12 min-w-0 flex-1 justify-start gap-2 rounded-none px-3">
									<SearchIcon />
									{active && <span className="font-semibold">{formatMark(active.mark)} м</span>}
									{trace ? (
										<span className="min-w-0 truncate text-left text-xs" role="status">
											<span
												className={cn(
													"mr-1 inline-block size-2 rounded-full",
													trace.cable.installationStatus === "mounted"
														? "bg-orange-500"
														: trace.cable.installationStatus === "commissioned"
															? "bg-emerald-500"
															: "bg-slate-500"
												)}
											/>
											{trace.cable.cableLabel}
											<span className="block text-muted-foreground">Нет координат трассы</span>
										</span>
									) : (
										<span className="truncate text-xs text-muted-foreground">Этаж и поиск кабеля</span>
									)}
									<ChevronUpIcon className="ml-auto" />
								</Button>
							</SheetTrigger>
							<SheetContent
								side="bottom"
								className={cn(
									blocked && "invisible",
									"section-inspector mx-auto max-h-[92dvh] w-full max-w-2xl gap-0 overflow-y-auto overscroll-contain rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))] [--ink:var(--foreground)] [--glass:var(--glass-base)] [--signal:#0366bd] [--mist:var(--muted)] [&_.section-details]:flex-none [&_.section-details]:overflow-visible [&_.trace-panel]:max-h-none [&_.trace-panel]:overflow-visible"
								)}>
								<SheetTitle className="px-4 pt-4 pr-14">Этаж и поиск кабеля</SheetTitle>
								<SheetDescription className="sr-only">
									Сведения о монтаже, помещения и маршрут
								</SheetDescription>
								<BuildingSwitch active={active} floors={floors} choose={choose} hasExtra={extra.length > 0} />
								{inspector}
								<div className="shrink-0 border-t p-4 text-sm">
									<strong>Весь объект</strong>
									<InstallationProgress counts={stats.overall} overall />
									{stats.priority.size > 0 && (
										<details className="mt-2">
											<summary className="cursor-pointer py-3">Первоочередные по этажам</summary>
											{floors
												.filter((f) => stats.priority.has(f.id))
												.map((f) => (
													<Button
														variant="ghost"
														key={f.id}
														className="flex h-11 w-full justify-between"
														onClick={() => {
															choose(f);
															setDetailsOpen(false);
														}}>
														{buildings[f.building]} {formatMark(f.mark)} м{" "}
														<span>{stats.priority.get(f.id)}</span>
													</Button>
												))}
										</details>
									)}
								</div>
							</SheetContent>
						</Sheet>
						{trace && (
							<Button
								aria-label="Снять выделение кабеля"
								variant="ghost"
								size="icon"
								className="size-11"
								onClick={() => showCable("")}>
								<XIcon />
							</Button>
						)}
					</div>
				)}
			</section>
		</MapSelection.Provider>
	);
}
