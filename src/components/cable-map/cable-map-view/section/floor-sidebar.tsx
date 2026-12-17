import {
	ChevronDownIcon,
	ChevronUpIcon,
	DownloadIcon,
	LoaderCircleIcon,
	PinIcon,
	PinOffIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { GroupProgressSheet } from "../../group-progress-sheet";
import { ManualRoomBlock } from "../manual-room-block";
import type { LevelBand } from "../types";
import { buildings, type Floor, formatMark, groupsFor, sharedLevels } from "./levels";
import { roomRow } from "./map-selection";
import { groupProgress, type ProgressCounts } from "./progress";
import { InstallationProgress } from "./progress-bar";
import type { SectionProps } from "./unit-section";

type SidebarProps = {
	active?: Floor;
	floors: Floor[];
	bands: LevelBand[];
	counts: ProgressCounts;
	pinned: boolean;
	pin: () => void;
	choose: (floor: Floor) => void;
	controls: SectionProps;
	overlayChanged: (id: string, open: boolean) => void;
};

function FloorReport({ bands, controls }: { bands: LevelBand[]; controls: SectionProps }) {
	const { canExportDailyReport, exportingLevel, exportingDailyReport, handleDailyReportExport } = controls;
	if (!canExportDailyReport || !bands.length) return null;
	const busy = exportingLevel !== null || exportingDailyReport;
	if (bands.length === 1)
		return (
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
		);
	return (
		<select
			aria-label="Отчёт по уровню"
			className="max-w-40 cursor-pointer truncate rounded-lg border bg-card p-1 text-xs"
			value=""
			disabled={busy}
			onChange={(event) => void handleDailyReportExport(event.target.value)}>
			<option disabled value="">
				Отчёт по уровню
			</option>
			{bands.map((b) => (
				<option key={b.level}>{b.level}</option>
			))}
		</select>
	);
}

export function FloorSidebar({
	active,
	floors,
	bands,
	counts,
	pinned,
	pin,
	choose,
	controls,
	overlayChanged,
}: SidebarProps) {
	const { canEditProgress, canManageManualRooms } = controls;
	const floorList = sharedLevels(floors, active?.building);
	const index = active ? floorList.findIndex((f) => f.id === active.id) : -1;
	const groups = groupsFor(bands);
	return (
		<>
			<div className="section-controls shrink-0 border-b bg-[linear-gradient(110deg,var(--card),color-mix(in_srgb,var(--mist)_25%,var(--card)))] px-4 py-3">
				<div className="flex flex-wrap items-center justify-between gap-1 text-sm font-medium">
					<span className="text-muted-foreground">{active ? buildings[active.building] : "Вне шкалы"}</span>
					<FloorReport bands={bands} controls={controls} />
				</div>
				{active && (
					<div className="flex items-center justify-between gap-1">
						<div className="section-select relative flex min-w-0 items-center">
							<select
								className="w-[5.25em] max-w-full cursor-pointer appearance-none pr-5 text-[clamp(21px,5.6vw,26px)] font-semibold tracking-tight [&_option]:bg-card [&_option]:text-base"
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
							<ChevronDownIcon className="pointer-events-none absolute right-0 size-4" />
						</div>
						<div className="flex gap-1">
							<Button
								size="icon"
								variant={pinned ? "secondary" : "ghost"}
								aria-label={pinned ? "Открепить этаж" : "Закрепить этаж"}
								aria-pressed={pinned}
								onClick={pin}>
								{pinned ? <PinOffIcon /> : <PinIcon />}
							</Button>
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
					</div>
				)}
				<div className="flex flex-wrap justify-between gap-1 text-xs">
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
						Исходящие нитки <b>{groups.reduce((n, g) => n + g.threadCount, 0).toLocaleString("ru-RU")}</b>
					</span>
				</div>
				<InstallationProgress counts={counts} />
			</div>
			<div
				className="section-details scrollbar-soft min-h-0 flex-1 overflow-y-auto motion-safe:animate-in motion-safe:fade-in"
				key={active?.id ?? "extra"}>
				{!groups.length && (
					<p className="p-5 text-sm text-muted-foreground">На этой отметке в снимке нет помещений.</p>
				)}
				{bands.map((band) => (
					<div key={band.level}>
						{(!active || bands.length > 1 || band.levelOrder !== active.mark) && (
							<strong className="block wrap-anywhere px-4 pt-2 text-xs">{band.level}</strong>
						)}
						{groupsFor([band]).map((group) => (
							<div className="section-zone border-b px-4 py-3" key={group.id}>
								<div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
									<strong className="text-sm wrap-anywhere">{group.sourceZone || "Без зоны"}</strong>
									<span className="text-muted-foreground">
										{group.threadCount} н ·{" "}
										{group.primaryRooms.length ? groupProgress([group]).mountPercent + "%" : "—"} ·{" "}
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
								<div className={cn(roomRow, "pt-3 text-[11px] text-muted-foreground")}>
									<span>Помещение</span>
									<span>Нитки</span>
									<span className="text-right">Готовность</span>
								</div>
								<GroupProgressSheet
									group={group}
									canEdit={canEditProgress}
									variant="section"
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
		</>
	);
}
