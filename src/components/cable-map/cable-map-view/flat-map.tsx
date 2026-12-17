import { MinusIcon, PlusIcon, RefreshCcwIcon, StarIcon } from "lucide-react";
import { useContext, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { DashboardData } from "@/lib/cable-map/shared";
import { cn } from "@/lib/utils";

import { boardColumns } from "./config";
import { LevelBandView } from "./level-band-view";
import { LeftZoneHeader, MapTitle, PathHeader, RightZoneHeader } from "./map-header";
import { BoardPathLayer } from "./path-layer";
import { MapSelection } from "./section/map-selection";
import type { SectionProps } from "./section/unit-section";
import { MAP_ZOOM_MAX, MAP_ZOOM_MIN, MAP_ZOOM_STEP, useMapViewport } from "./use-map-viewport";
import { buildBoardMetrics } from "./utils";

export function FlatMap({
	data,
	levelBands,
	canEditProgress,
	canManageManualRooms,
	canExportDailyReport,
	exportingDailyReport,
	exportingLevel,
	handleDailyReportExport,
}: SectionProps & { data: DashboardData }) {
	const [highlightedRoomId, setHighlightedRoomId] = useState<string | null>(null);
	const selection = useContext(MapSelection);
	const boardMetrics = useMemo(() => buildBoardMetrics(levelBands), [levelBands]);
	const {
		viewportRef,
		contentMeasureRef,
		isDragging,
		isOverlayOpen,
		zoom,
		offset,
		canvasSidePadding,
		canvasTopPadding,
		canvasBottomPadding,
		contentWidth,
		handleOverlayOpenChange,
		animateZoomTo,
		fitMapToViewport,
		handleViewportPointerDown,
		handleViewportPointerMove,
		handleViewportPointerUp,
		handleViewportPointerCancel,
		handleViewportLostPointerCapture,
	} = useMapViewport(data.snapshot, levelBands.length, selection?.activeLevels.values().next().value);

	return (
		<div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
			<div
				ref={viewportRef}
				onPointerDown={handleViewportPointerDown}
				onPointerMove={handleViewportPointerMove}
				onPointerUp={handleViewportPointerUp}
				onPointerCancel={handleViewportPointerCancel}
				onLostPointerCapture={handleViewportLostPointerCapture}
				className={cn(
					"relative min-h-0 flex-1 overflow-hidden overscroll-contain bg-background touch-none",
					isOverlayOpen ? "cursor-default" : isDragging ? "cursor-grabbing" : "cursor-grab"
				)}>
				<div
					ref={contentMeasureRef}
					className="absolute top-0 left-0 origin-top-left will-change-transform"
					style={{
						minWidth: contentWidth,
						transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${zoom})`,
						transformOrigin: "top left",
					}}>
					<div
						className="space-y-5"
						style={{
							paddingTop: canvasTopPadding,
							paddingRight: canvasSidePadding,
							paddingBottom: canvasBottomPadding,
							paddingLeft: canvasSidePadding,
						}}>
						<MapTitle snapshotKind={data.snapshotKind} showZones={Boolean(data.zoneConnections)} />

						<div className="border-b-2 border-dashed border-zinc-400/90 pb-3 pt-6 dark:border-zinc-700">
							<div
								className="grid items-center"
								style={{
									gridTemplateColumns: boardColumns,
								}}>
								{data.zoneConnections ? <div /> : <LeftZoneHeader snapshotKind={data.snapshotKind} />}
								<div />
								<PathHeader side="dirty" />
								<span className="pb-1 text-center text-base font-semibold text-zinc-900 dark:text-zinc-100 select-none">
									Отметка
								</span>
								<PathHeader side="clean" />
								<div />
								{data.zoneConnections ? <div /> : <RightZoneHeader snapshotKind={data.snapshotKind} />}
							</div>
						</div>

						<div className="relative overflow-hidden">
							<BoardPathLayer metrics={boardMetrics} />
							<div className="relative z-10">
								{levelBands.map((band, index) => (
									<LevelBandView
										key={`${band.level}:${band.levelOrder}`}
										band={band}
										bandIndex={index}
										canEditProgress={canEditProgress}
										canManageManualRooms={canManageManualRooms}
										onOverlayOpenChange={handleOverlayOpenChange}
										canExportDailyReport={canExportDailyReport}
										isExportDisabled={exportingDailyReport || exportingLevel !== null}
										isExportingReport={exportingLevel === band.level}
										onExportDailyReport={handleDailyReportExport}
										isLast={index === levelBands.length - 1}
										highlightedRoomId={highlightedRoomId}
										onHoverRoom={setHighlightedRoomId}
									/>
								))}
							</div>
						</div>
					</div>
				</div>
			</div>
			{data.snapshotKind === "installation" && data.priorityRoomCount > 0 ? (
				<Badge
					variant="outline"
					className="pointer-events-none absolute top-3 left-3 z-20 border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-100">
					<StarIcon className="mr-1 size-3.5" />
					Приоритетных помещений: {data.priorityRoomCount}
				</Badge>
			) : null}
			<div
				role="group"
				aria-label="Масштаб карты"
				className="absolute right-3 bottom-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-end gap-1.5 rounded-xl border bg-background p-1.5 shadow-sm">
				<div className="flex items-center gap-1 rounded-lg border border-border/80 bg-background/90 p-1">
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						onClick={() => animateZoomTo(zoom - MAP_ZOOM_STEP)}
						disabled={zoom <= MAP_ZOOM_MIN}
						aria-label="Уменьшить карту">
						<MinusIcon />
					</Button>
					<div className="min-w-12 text-center text-sm font-semibold tabular-nums text-foreground select-none">
						{Math.round(zoom * 100)}%
					</div>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						onClick={() => animateZoomTo(zoom + MAP_ZOOM_STEP)}
						disabled={zoom >= MAP_ZOOM_MAX}
						aria-label="Увеличить карту">
						<PlusIcon />
					</Button>
				</div>

				<Button type="button" variant="outline" onClick={fitMapToViewport}>
					По ширине
				</Button>

				<Button
					type="button"
					variant="outline"
					onClick={() => animateZoomTo(1)}
					disabled={Math.abs(zoom - 1) < 0.001}>
					<RefreshCcwIcon data-icon="inline-start" />
					100%
				</Button>
			</div>
		</div>
	);
}
