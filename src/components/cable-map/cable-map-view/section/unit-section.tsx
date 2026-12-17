import {
	ChevronDownIcon,
	ChevronUpIcon,
	DownloadIcon,
	LoaderCircleIcon,
	PinIcon,
	PinOffIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { GroupProgressSheet } from "../../group-progress-sheet";
import { sectionRoomGrid } from "../config";
import { ManualRoomBlock } from "../manual-room-block";
import type { LevelBand } from "../types";
import { buildings, buildSection, type Floor, formatMark, groupsFor, sharedLevels } from "./levels";
import { ModelView } from "./model-view";
import { buildTraceIndex, traceCable } from "./trace";
import { TracePanel } from "./trace-panel";

const buildingButton =
	"cursor-pointer rounded-full px-3 py-1.5 text-xs leading-5 font-semibold hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:bg-(--signal) aria-pressed:text-white motion-safe:transition-colors sm:px-4 sm:text-sm";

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

export function UnitSection(props: SectionProps) {
	const {
		levelBands,
		canEditProgress,
		canManageManualRooms,
		canExportDailyReport,
		exportingDailyReport,
		exportingLevel,
		handleDailyReportExport,
	} = props;
	const { floors, extra } = useMemo(() => buildSection(levelBands), [levelBands]);
	const [selected, setSelected] = useState(() =>
		floors.some((f) => f.bands.length) || !extra.length ? initialFloor(floors).id : "extra"
	);
	const active =
		selected === "extra" && extra.length
			? undefined
			: (floors.find((f) => f.id === selected) ?? initialFloor(floors));
	const [pinned, setPinned] = useState(false);
	const [catalogMode, setCatalogMode] = useState<boolean>();
	const traces = useMemo(() => buildTraceIndex(floors, extra), [floors, extra]);
	const [cableId, setCableId] = useState("");
	const trace = useMemo(() => traceCable(traces, cableId), [traces, cableId]);
	const [compact, setCompact] = useState(false);
	const catalog = catalogMode ?? compact;
	const container = useRef<HTMLElement>(null);
	const [blocked, setBlocked] = useState(false);
	const overlay = useRef(new Set<string>());
	const overlayChanged = useCallback((id: string, open: boolean) => {
		if (open) overlay.current.add(id);
		else overlay.current.delete(id);
		setBlocked(overlay.current.size > 0);
	}, []);
	useEffect(() => {
		const observer = new ResizeObserver(([entry]) => {
			if (entry) setCompact(entry.contentRect.width < 920);
		});
		observer.observe(container.current!);
		return () => observer.disconnect();
	}, []);
	const bands = active?.bands ?? extra;
	const groups = groupsFor(bands);
	const floorList = sharedLevels(floors, active?.building);
	const index = active ? floorList.indexOf(active) : -1;
	function choose(floor: Floor, pin = true) {
		if (blocked) return;
		setSelected(floor.id);
		setPinned(pin);
	}
	function showCable(id: string) {
		setCableId(id);
		if (!id) {
			setCatalogMode(undefined);
			setPinned(false);
			return;
		}
		const first = traceCable(traces, id)?.stops.find((stop) => stop.floor);
		if (first?.floor) setSelected(first.floor.id);
		setCatalogMode(false);
		setPinned(true);
		revealModel();
	}
	function revealModel() {
		if (compact) requestAnimationFrame(() => container.current?.scrollIntoView({ block: "start" }));
	}
	const busy = exportingLevel !== null || exportingDailyReport;
	const title = active ? buildings[active.building] : "Вне шкалы";
	const sum = groups.reduce((total, g) => total + g.threadCount, 0);
	return (
		<section
			ref={container}
			className="group/model relative flex min-h-0 flex-1 flex-col bg-card tabular-nums [--signal:#0366bd] [--mist:#dceaf8] [--ink:#274c70] dark:[--signal:#075caa] dark:[--mist:#0e2137] dark:[--ink:#cbe3fa]"
			data-compact={compact}
			aria-label="Разрез энергоблока ВВЭР-1000">
			<div
				className={cn(
					"grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_clamp(324px,28%,400px)] grid-rows-[minmax(0,1fr)]",
					compact && "block h-full flex-none"
				)}>
				<div
					className={cn(
						"relative flex min-h-0 flex-col overflow-hidden text-(--ink) bg-[radial-gradient(ellipse_at_42%_42%,#ffffffa6,transparent_71%),linear-gradient(160deg,#f1f6fc_4%,var(--mist)_56%,#cedff4)] dark:bg-[radial-gradient(ellipse_at_40%_40%,#23466a,transparent_68%),linear-gradient(155deg,#102439,#081626)] before:pointer-events-none before:absolute before:inset-0 before:bg-[radial-gradient(currentColor_0.7px,transparent_1px)] before:bg-size-[17px_17px] before:opacity-[0.13]",
						compact && "h-full"
					)}>
					<div className="relative z-1 mx-auto mt-3 flex items-center rounded-full border border-white/40 bg-card/85 p-1 text-foreground shadow-sm backdrop-blur-xl">
						{(["unit", "containment"] as const).map((building) => (
							<button
								type="button"
								key={building}
								className={buildingButton}
								aria-pressed={active?.building === building}
								onClick={() => {
									const choices = floors.filter((f) => f.building === building);
									const nearest = active
										? choices.reduce((a, b) =>
												Math.abs(a.mark - active.mark) <= Math.abs(b.mark - active.mark) ? a : b
											)
										: initialFloor(choices);
									choose(nearest, false);
								}}>
								{buildings[building]}
							</button>
						))}
						{extra.length > 0 && (
							<button
								type="button"
								className={buildingButton}
								aria-pressed={!active}
								onClick={() => {
									setSelected("extra");
									setPinned(true);
								}}>
								Прочее
							</button>
						)}
					</div>
					<ModelView
						floors={floors}
						active={active}
						catalogMode={catalog}
						trace={trace}
						pinned={pinned}
						blocked={blocked}
						select={choose}
					/>
					{active && (
						<button
							type="button"
							className="absolute bottom-10 left-2.5 cursor-pointer rounded-full border bg-card/85 px-3.5 py-2 text-xs font-semibold backdrop-blur-md"
							onClick={() => setCatalogMode(!catalog)}>
							{catalog ? "Общий вид" : "Листать этажи"}
						</button>
					)}
					<div
						className={cn(
							"px-3 pt-2.5 pb-3.5 text-center text-xs",
							compact && "px-2.5 pt-1.5 pb-2.5 text-[11px]"
						)}>
						{compact && !catalog && active
							? "Коснитесь этажа, чтобы открыть его"
							: catalog && active
								? "Листайте оба корпуса вверх и вниз"
								: !active
									? "Уровни без числовой отметки или за пределами модели"
									: pinned
										? "Этаж закреплён. Нажмите ещё раз, чтобы открепить."
										: "Наведите на этаж или нажмите, чтобы закрепить"}
					</div>
				</div>
				<div
					className={cn(
						"flex min-h-0 min-w-0 flex-col overflow-y-auto border-l",
						compact && "overflow-visible border-l-0"
					)}>
					<TracePanel
						index={traces}
						trace={trace}
						onSelect={showCable}
						visit={(floor) => {
							choose(floor);
							setCatalogMode(true);
							revealModel();
						}}
					/>
					<div
						className={cn(
							"shrink-0 border-b bg-linear-to-r from-card to-(--mist)/30 px-5 pt-4 pb-3",
							compact && "px-4 py-2.5"
						)}>
						<div className="flex min-h-7 flex-wrap items-center justify-between gap-1">
							<h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
							{canExportDailyReport &&
								bands.length > 0 &&
								(bands.length === 1 ? (
									<Button
										variant="outline"
										size="sm"
										disabled={busy}
										onClick={() => void handleDailyReportExport(bands[0]!.level)}>
										{exportingLevel === bands[0]!.level ? (
											<LoaderCircleIcon className="animate-spin" />
										) : (
											<DownloadIcon />
										)}
										Отчёт по уровню
									</Button>
								) : (
									<DropdownMenu>
										<DropdownMenuTrigger asChild>
											<Button variant="outline" size="sm" disabled={busy}>
												{bands.some((band) => band.level === exportingLevel) ? (
													<LoaderCircleIcon className="animate-spin" />
												) : (
													<DownloadIcon />
												)}
												Отчёт по уровню
												<ChevronDownIcon />
											</Button>
										</DropdownMenuTrigger>
										<DropdownMenuContent align="end">
											{bands.map((band) => (
												<DropdownMenuItem
													key={band.level}
													onSelect={() => void handleDailyReportExport(band.level)}>
													{band.level}
												</DropdownMenuItem>
											))}
										</DropdownMenuContent>
									</DropdownMenu>
								))}
						</div>
						<div className="flex items-center justify-between gap-1">
							<div className="min-w-0">
								{active && (
									<div className="relative flex w-fit max-w-full items-center">
										<select
											className="w-[5.25em] max-w-full cursor-pointer appearance-none pr-5 text-[clamp(21px,5.6vw,26px)] font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-2"
											aria-label="Отметка этажа"
											value={active.id}
											onChange={(event) => choose(floors.find((f) => f.id === event.target.value)!)}>
											{floorList.map((floor) => (
												<option className="bg-card text-sm" key={floor.id} value={floor.id}>
													{formatMark(floor.mark)} м
													{floor.building !== active.building ? " · " + buildings[floor.building] : ""}
												</option>
											))}
										</select>
										<ChevronDownIcon className="pointer-events-none absolute right-0 size-4" />
									</div>
								)}
							</div>
							{active && (
								<div className="flex gap-1">
									{!compact && (
										<Button
											size="icon"
											variant={pinned ? "secondary" : "ghost"}
											aria-label={pinned ? "Открепить этаж" : "Закрепить этаж"}
											aria-pressed={pinned}
											onClick={() => setPinned((v) => !v)}>
											{pinned ? <PinOffIcon /> : <PinIcon />}
										</Button>
									)}
									<Button
										size="icon"
										variant="outline"
										aria-label="На этаж выше"
										disabled={index <= 0}
										onClick={() => choose(floorList[index - 1]!)}>
										<ChevronUpIcon />
									</Button>
									<Button
										size="icon"
										variant="outline"
										aria-label="На этаж ниже"
										disabled={index >= floorList.length - 1}
										onClick={() => choose(floorList[index + 1]!)}>
										<ChevronDownIcon />
									</Button>
								</div>
							)}
						</div>
						<div
							className="mt-2 flex items-center justify-between gap-2 text-sm tabular-nums"
							aria-live="polite">
							<span>
								Помещения{" "}
								<b>
									{groups.reduce(
										(n, g) =>
											n +
											g.primaryRooms.length +
											(g.showDestinationRooms ? g.secondaryRooms.length : 0) +
											g.manualRooms.length,
										0
									)}
								</b>
							</span>
							<span>
								Исходящие нитки <b>{sum.toLocaleString("ru-RU")}</b>
							</span>
						</div>
					</div>
					<div
						className={cn("scrollbar-soft min-h-0 overflow-auto", compact && "max-h-[55svh]")}
						key={active?.id ?? "extra"}>
						{!groups.length && (
							<p className="p-5 text-sm text-muted-foreground">На этой отметке в снимке нет помещений.</p>
						)}
						{bands.map((band) => (
							<div key={band.level}>
								{(!active || bands.length > 1 || band.levelOrder !== active.mark) && (
									<strong className="block wrap-anywhere px-4 pt-3 text-xs">{band.level}</strong>
								)}
								{groupsFor([band]).map((group) => (
									<div className="border-b p-4" key={group.id}>
										<div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
											<strong className="text-sm wrap-anywhere">{group.sourceZone || "Без зоны"}</strong>
											<span className="text-muted-foreground">
												{group.threadCount} н ·{" "}
												{group.primaryRooms.length ? group.averageProgress + "%" : "—"} ·{" "}
												{group.copperMassKg.toLocaleString("ru-RU", { maximumFractionDigits: 1 })} кг
											</span>
										</div>
										{group.buckets.some((b) => b.threadCount > 0) && (
											<div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
												{group.buckets
													.filter((b) => b.threadCount > 0)
													.map((b) => (
														<span key={b.shaft}>
															{b.label} · {b.threadCount}
														</span>
													))}
											</div>
										)}
										<div className={cn(sectionRoomGrid, "border-b pt-3.5 text-[11px] text-muted-foreground")}>
											<span>Помещение</span>
											<span>Нитки</span>
											<span className="text-right">Готовность</span>
										</div>
										<GroupProgressSheet
											group={group}
											canEdit={canEditProgress}
											variant="section"
											onShowRoute={showCable}
											routeStops={trace?.stops}
											onOverlayOpenChange={overlayChanged}
										/>
										{(canManageManualRooms || group.manualRooms.length > 0) && (
											<details className="mt-2 text-xs">
												<summary className="cursor-pointer py-2">
													Ручные помещения · {group.manualRooms.length}
												</summary>
												<ManualRoomBlock
													group={group}
													canManage={canManageManualRooms}
													onOverlayOpenChange={overlayChanged}
												/>
											</details>
										)}
									</div>
								))}
							</div>
						))}
					</div>
				</div>
			</div>
		</section>
	);
}
