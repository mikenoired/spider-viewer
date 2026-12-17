"use client";

import { Link } from "@tanstack/react-router";
import {
	BoxIcon,
	DownloadIcon,
	FileUpIcon,
	LayersIcon,
	LoaderCircleIcon,
	MinusIcon,
	PlusIcon,
	RefreshCcwIcon,
	StarIcon,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { canUploadSnapshot, canViewAudit } from "@/lib/auth/shared";
import type { AuthSession, UserRole } from "@/lib/auth/shared";
import { downloadDailyHistoryDocx } from "@/lib/cable-map/functions";
import { buildDailyHistoryReportFileName } from "@/lib/cable-map/report-utils";
import type { DashboardData, PriorityRoomListView } from "@/lib/cable-map/shared";
import { cn, downloadResponseFile } from "@/lib/utils";

import { CableTaskImportCard } from "../cable-task-import-card";
import { InstallationKanbanBoard, KanbanHeader } from "../installation-kanban-board";
import { boardColumns } from "./config";
import { LevelBandView } from "./level-band-view";
import { LeftZoneHeader, MapTitle, PathHeader, RightZoneHeader } from "./map-header";
import { BoardPathLayer } from "./path-layer";
import { type SectionProps, UnitSection } from "./section/unit-section";
import { MAP_ZOOM_MAX, MAP_ZOOM_MIN, MAP_ZOOM_STEP, useMapViewport } from "./use-map-viewport";
import { buildBoardMetrics, buildLevelBands } from "./utils";

function startDailyReportExport(
	level: string | undefined,
	setExportingLevel: React.Dispatch<React.SetStateAction<string | null>>,
	setExportingDailyReport: React.Dispatch<React.SetStateAction<boolean>>
) {
	if (level) {
		setExportingLevel(level);
		return;
	}

	setExportingDailyReport(true);
}

function finishDailyReportExport(
	level: string | undefined,
	setExportingLevel: React.Dispatch<React.SetStateAction<string | null>>,
	setExportingDailyReport: React.Dispatch<React.SetStateAction<boolean>>
) {
	if (level) {
		setExportingLevel((current) => (current === level ? null : current));
		return;
	}

	setExportingDailyReport(false);
}

function getDailyReportExportErrorMessage(error: unknown, level?: string) {
	if (error instanceof Error) {
		return error.message;
	}

	return level ? `Не удалось выгрузить отчёт по уровню ${level}.` : "Не удалось выгрузить ежедневный отчёт.";
}

function getEmptySnapshotDescription(snapshotKind: DashboardData["snapshotKind"]) {
	return snapshotKind === "installation"
		? "Сначала нужно импортировать файл монтажа, после чего появится интерактивная карта монтажа."
		: 'Сначала нужно импортировать файл с листом "Общ", после чего появится интерактивная карта демонтажа.';
}

async function exportDailyReport(snapshotKind: DashboardData["snapshotKind"], level?: string) {
	const fileName = buildDailyHistoryReportFileName(level);
	const response = await downloadDailyHistoryDocx({
		data: {
			fileName,
			level: level ?? null,
			snapshotKind,
		},
	});

	if (!(response instanceof Response)) {
		throw new Error("Сервер вернул неожиданный ответ при экспорте.");
	}

	await downloadResponseFile(response, fileName);
}

export function CableMapView({
	data,
	onViewChange,
	canEditProgress,
	canManageManualRooms,
	role,
	session,
}: {
	data: DashboardData | Pick<DashboardData, "priorityLists" | "zoneConnections">;
	onViewChange: (view: string) => void;
	canEditProgress: boolean;
	canManageManualRooms: boolean;
	role: UserRole;
	session: AuthSession;
}) {
	const [exportingDailyReport, setExportingDailyReport] = useState(false);
	const [exportingLevel, setExportingLevel] = useState<string | null>(null);

	const canExportDailyReport = canViewAudit(role);
	const map = "levels" in data ? data : null;
	const levels = map?.levels;
	const levelBands = useMemo(() => (levels ? buildLevelBands(levels) : []), [levels]);
	const [flat, setFlat] = useState(false);
	const view = map ? "map" : "kanban";
	const snapshotKind = map?.snapshotKind ?? "demolition";
	const [selectedList, setSelectedList] = useState<PriorityRoomListView | null>(null);
	const handleDailyReportExport = useCallback(
		async (level?: string) => {
			if (!canExportDailyReport) {
				return;
			}

			startDailyReportExport(level, setExportingLevel, setExportingDailyReport);

			try {
				await exportDailyReport(snapshotKind, level);
			} catch (error) {
				toast.error(getDailyReportExportErrorMessage(error, level));
			} finally {
				finishDailyReportExport(level, setExportingLevel, setExportingDailyReport);
			}
		},
		[canExportDailyReport, snapshotKind]
	);

	const mapProps = {
		levelBands,
		canEditProgress,
		canManageManualRooms,
		canExportDailyReport,
		exportingDailyReport,
		exportingLevel,
		handleDailyReportExport,
	};
	return (
		<Tabs value={view} onValueChange={onViewChange} className="min-h-0 min-w-0 flex-1 gap-0">
			<div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-4">
				<TabsList aria-label="Вид карты демонтажа">
					<TabsTrigger value="kanban" className="px-3">
						Канбан
					</TabsTrigger>
					<TabsTrigger value="map" className="px-3">
						Карта
					</TabsTrigger>
				</TabsList>
				<CableTaskImportCard session={session} />
				{view === "kanban" ? (
					<KanbanHeader
						connections={data.zoneConnections}
						lists={data.priorityLists}
						onSelectList={setSelectedList}
					/>
				) : map?.snapshot ? (
					<div className="ml-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
						<h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
							<BoxIcon className="size-5 text-sky-600 dark:text-sky-300" aria-hidden="true" />
							ВВЭР-1000
						</h2>
						<div className="flex items-center gap-1">
							{canExportDailyReport && (
								<Button
									variant="ghost"
									disabled={exportingDailyReport || exportingLevel !== null}
									onClick={() => void handleDailyReportExport()}
									aria-label="Выгрузить DOCX за день"
									title="Выгрузить DOCX за день">
									{exportingDailyReport ? <LoaderCircleIcon className="animate-spin" /> : <DownloadIcon />}
									<span className="hidden sm:inline">За день</span>
								</Button>
							)}
							<Button variant="ghost" className="w-28" onClick={() => setFlat((current) => !current)}>
								{flat ? <BoxIcon /> : <LayersIcon />}
								{flat ? "3D-модель" : "Схема"}
							</Button>
						</div>
					</div>
				) : null}
			</div>
			<TabsContent value="kanban" className="min-h-0 min-w-0 overflow-hidden">
				<InstallationKanbanBoard
					lists={data.priorityLists}
					session={session}
					selectedList={selectedList}
					setSelectedList={setSelectedList}
				/>
			</TabsContent>
			<TabsContent value="map" className="min-h-0 min-w-0 overflow-auto [container-type:size]">
				{!map?.snapshot ? (
					<div className="px-4 pt-4">
						<Card className="border-dashed">
							<CardHeader>
								<CardTitle>Активный граф пока не загружен</CardTitle>
								<CardDescription>{getEmptySnapshotDescription(snapshotKind)}</CardDescription>
							</CardHeader>
							<CardContent className="flex flex-wrap items-center gap-3">
								<Badge variant="secondary">Ожидание данных</Badge>
								{canUploadSnapshot(role) ? (
									<Link
										to="/app/import"
										className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition hover:bg-muted">
										<FileUpIcon />
										Перейти к загрузке
									</Link>
								) : null}
							</CardContent>
						</Card>
					</div>
				) : (
					<div className="flex h-[100cqh] flex-col">
						{flat ? (
							<FlatMap {...mapProps} data={map} />
						) : (
							<UnitSection key={map.snapshot.id} {...mapProps} />
						)}
					</div>
				)}
			</TabsContent>
		</Tabs>
	);
}

function FlatMap({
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
	} = useMapViewport(data.snapshot, levelBands.length);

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
