import {
	BoxIcon,
	ChevronDownIcon,
	ChevronUpIcon,
	DownloadIcon,
	LayersIcon,
	LoaderCircleIcon,
	Maximize2Icon,
	Minimize2Icon,
	PinIcon,
	PinOffIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { GroupProgressSheet } from "../../group-progress-sheet";
import { ManualRoomBlock } from "../manual-room-block";
import type { LevelBand } from "../types";
import { buildings, buildSection, type Floor, formatMark, groupsFor, sharedLevels } from "./levels";
import { ModelView } from "./model-view";
import { buildTraceIndex, traceCable } from "./trace";
import { TracePanel } from "./trace-panel";
import "./section.css";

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

export function UnitSection({ onFlat, ...props }: SectionProps & { onFlat: () => void }) {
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
	const [full, setFull] = useState(false);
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
	useEffect(() => {
		if (!full || blocked) return;
		function escape(event: KeyboardEvent) {
			if (event.key === "Escape") setFull(false);
		}
		window.addEventListener("keydown", escape);
		return () => window.removeEventListener("keydown", escape);
	}, [full, blocked]);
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
			className="unit-section"
			data-full={full}
			data-compact={compact}
			aria-label="Разрез энергоблока ВВЭР-1000">
			<div className="section-head">
				<div className="flex items-center gap-2">
					<BoxIcon className="size-5 text-sky-600 dark:text-sky-300" />
					<h2 className="font-semibold tracking-tight">ВВЭР-1000</h2>
				</div>
				<div className="flex items-center gap-1">
					{canExportDailyReport && (
						<Button
							variant="ghost"
							disabled={busy}
							onClick={() => void handleDailyReportExport()}
							aria-label="Выгрузить DOCX за день"
							title="Выгрузить DOCX за день">
							{exportingDailyReport ? <LoaderCircleIcon className="animate-spin" /> : <DownloadIcon />}
							{!compact && "За день"}
						</Button>
					)}
					<Button variant="ghost" onClick={onFlat}>
						<LayersIcon />
						Схема
					</Button>
					<Button
						variant="ghost"
						size="icon"
						aria-label={full ? "Свернуть модель" : "На весь экран"}
						onClick={() => setFull((v) => !v)}>
						{full ? <Minimize2Icon /> : <Maximize2Icon />}
					</Button>
				</div>
			</div>
			<div className="section-body">
				<div className="section-model">
					<div className="section-switch">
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
									choose(nearest, false);
								}}>
								{buildings[building]}
							</button>
						))}
						{extra.length > 0 && (
							<button
								type="button"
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
						<button type="button" className="section-overview" onClick={() => setCatalogMode(!catalog)}>
							{catalog ? "Общий вид" : "Листать этажи"}
						</button>
					)}
					<div className="section-hint">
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
				<div className="section-inspector">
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
					<div className="section-controls">
						<div className="flex items-center justify-between gap-1">
							<div className="min-w-0">
								<span className="text-sm font-medium text-muted-foreground">{title}</span>
								{active && (
									<div className="section-select">
										<select
											aria-label="Отметка этажа"
											value={active.id}
											onChange={(event) => choose(floors.find((f) => f.id === event.target.value)!)}>
											{floorList.map((floor) => (
												<option key={floor.id} value={floor.id}>
													{formatMark(floor.mark)} м
													{floor.building !== active.building ? " · " + buildings[floor.building] : ""}
												</option>
											))}
										</select>
										<ChevronDownIcon className="pointer-events-none size-4" />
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
					<div className="section-details scrollbar-soft" key={active?.id ?? "extra"}>
						{!groups.length && (
							<p className="p-5 text-sm text-muted-foreground">На этой отметке в снимке нет помещений.</p>
						)}
						{bands.map((band) => (
							<div key={band.level}>
								{(canExportDailyReport || !active || bands.length > 1 || band.levelOrder !== active.mark) && (
									<div className="flex items-center justify-between gap-2 px-4 pt-3 text-xs">
										{(!active || bands.length > 1 || band.levelOrder !== active.mark) && (
											<strong className="wrap-anywhere">{band.level}</strong>
										)}
										{canExportDailyReport && (
											<Button
												variant="outline"
												size="sm"
												disabled={busy}
												onClick={() => void handleDailyReportExport(band.level)}>
												{exportingLevel === band.level ? (
													<LoaderCircleIcon className="animate-spin" />
												) : (
													<DownloadIcon />
												)}
												Отчёт по уровню
											</Button>
										)}
									</div>
								)}
								{groupsFor([band]).map((group) => (
									<div className="section-zone" key={group.id}>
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
										<div className="section-room section-labels">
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
