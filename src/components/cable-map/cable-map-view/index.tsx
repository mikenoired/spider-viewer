"use client";

import { Link } from "@tanstack/react-router";
import {
	DownloadIcon,
	FileUpIcon,
	LoaderCircleIcon,
	Maximize2Icon,
	Minimize2Icon,
	MinusIcon,
	PlusIcon,
	RefreshCcwIcon,
	StarIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { canUploadSnapshot, canViewAudit } from "@/lib/auth/shared";
import type { AuthSession, UserRole } from "@/lib/auth/shared";
import { downloadDailyHistoryDocx } from "@/lib/cable-map/functions";
import { buildDailyHistoryReportFileName } from "@/lib/cable-map/report-utils";
import type { DashboardData } from "@/lib/cable-map/shared";
import { cn, downloadResponseFile } from "@/lib/utils";

import { CableTaskImportCard } from "../cable-task-import-card";
import { InstallationKanbanBoard } from "../installation-kanban-board";
import { boardColumns } from "./config";
import { LevelBandView } from "./level-band-view";
import {
	LeftZoneHeader,
	MapTitle,
	PathHeader,
	RightZoneHeader,
	SummaryCard,
	ZoneConnections,
} from "./map-header";
import { BoardPathLayer } from "./path-layer";
import { type SectionProps, UnitSection } from "./section/unit-section";
import { MAP_ZOOM_MAX, MAP_ZOOM_MIN, MAP_ZOOM_STEP, useMapViewport } from "./use-map-viewport";
import { buildBoardMetrics, buildLevelBands } from "./utils";

function FloatingContrastPanel({ className, children }: { className?: string; children: React.ReactNode }) {
	return (
		<div className={cn("rounded-lg border border-border/80 bg-background/95", className)}>{children}</div>
	);
}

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

function getInteractiveMapTitle(snapshotKind: DashboardData["snapshotKind"]) {
	return snapshotKind === "installation" ? "Интерактивная карта монтажа" : "Интерактивная карта демонтажа";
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
	canEditProgress,
	canManageManualRooms,
	role,
	session,
}: {
	data: DashboardData;
	canEditProgress: boolean;
	canManageManualRooms: boolean;
	role: UserRole;
	session: AuthSession;
}) {
	const [exportingDailyReport, setExportingDailyReport] = useState(false);
	const [exportingLevel, setExportingLevel] = useState<string | null>(null);

	const canExportDailyReport = canViewAudit(role);
	const levelBands = useMemo(() => buildLevelBands(data.levels), [data.levels]);
	const [flat, setFlat] = useState(false);
	const handleDailyReportExport = useCallback(
		async (level?: string) => {
			if (!canExportDailyReport) {
				return;
			}

			startDailyReportExport(level, setExportingLevel, setExportingDailyReport);

			try {
				await exportDailyReport(data.snapshotKind, level);
			} catch (error) {
				toast.error(getDailyReportExportErrorMessage(error, level));
			} finally {
				finishDailyReportExport(level, setExportingLevel, setExportingDailyReport);
			}
		},
		[canExportDailyReport, data.snapshotKind]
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
	if (!data.snapshot) {
		return (
			<div className="grid gap-4 px-4">
				<Card className="border-dashed">
					<CardHeader>
						<CardTitle>Активный граф пока не загружен</CardTitle>
						<CardDescription>{getEmptySnapshotDescription(data.snapshotKind)}</CardDescription>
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
				<CableTaskImportCard session={session} />
				<InstallationKanbanBoard lists={data.priorityLists} session={session} />
			</div>
		);
	}

	return (
		<div className="flex min-w-0 flex-1 flex-col gap-4">
			<div className="grid gap-4 px-4 pt-4 md:grid-cols-2 xl:grid-cols-4">
				<SummaryCard
					title="Активный снимок"
					value={data.snapshot.fileName}
					description={`Загружено строк: ${data.snapshot.rowCount}`}
				/>
				<SummaryCard
					title="Отметки"
					value={String(data.snapshot.levelCount)}
					description={`Групп на карте: ${data.snapshot.groupCount}`}
				/>
				<SummaryCard
					title="Помещения"
					value={String(data.snapshot.roomCount)}
					description={`Импортировал: ${data.snapshot.importedByLogin}`}
				/>
				<Card>
					<CardHeader>
						<CardTitle className="text-sm font-medium text-muted-foreground">Общий прогресс</CardTitle>
						<CardDescription className="text-3xl font-semibold text-foreground">
							{data.snapshot.averageProgress}%
						</CardDescription>
					</CardHeader>
					<CardContent className="pt-0">
						<Progress value={data.snapshot.averageProgress} />
					</CardContent>
				</Card>
			</div>

			<div className="grid gap-4 px-4">
				<CableTaskImportCard session={session} />
				<InstallationKanbanBoard lists={data.priorityLists} session={session} />
				{data.zoneConnections ? <ZoneConnections connections={data.zoneConnections} /> : null}
			</div>

			<div className="px-4 pb-4">
				{flat ? (
					<>
						<Button variant="outline" className="mb-2" onClick={() => setFlat(false)}>
							Вернуться к 3D-модели
						</Button>
						<FlatMap {...mapProps} data={data} />
					</>
				) : (
					<UnitSection key={data.snapshot.id} {...mapProps} onFlat={() => setFlat(true)} />
				)}
			</div>
		</div>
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
		workspaceRef,
		viewportRef,
		contentMeasureRef,
		workspaceHeight,
		isFullscreen,
		setIsFullscreen,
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
		handleViewportWheel,
	} = useMapViewport(data.snapshot, levelBands.length);

	return (
		<div style={isFullscreen && workspaceHeight > 0 ? { minHeight: workspaceHeight } : undefined}>
			<AnimatePresence>
				{isFullscreen ? (
					<motion.div
						key="map-backdrop"
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
						className="fixed inset-0 z-80 bg-background/80"
					/>
				) : null}
			</AnimatePresence>

			<motion.div
				layout
				ref={workspaceRef}
				transition={{ layout: { duration: 0.34, ease: [0.23, 1, 0.32, 1] } }}
				role={isFullscreen ? "dialog" : undefined}
				aria-modal={isFullscreen ? true : undefined}
				aria-label={isFullscreen ? "Полноэкранная карта демонтажа" : undefined}
				tabIndex={isFullscreen ? -1 : undefined}
				className={cn(
					"relative overflow-hidden rounded-lg border border-border bg-card",
					isFullscreen &&
						"fixed inset-0 z-90 flex rounded-none border-none bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-none"
				)}>
				{!isFullscreen ? (
					<div className="border-b border-border/70 px-4 py-3">
						<div className="flex flex-wrap items-center justify-between gap-3">
							<div className="min-w-0">
								<div className="text-sm font-semibold text-foreground">
									{getInteractiveMapTitle(data.snapshotKind)}
								</div>
								<div className="text-sm text-muted-foreground">
									Перетягивайте карту в любом направлении, масштабируйте сцену и разворачивайте ее на весь
									экран.
								</div>
							</div>

							<div className="flex flex-wrap items-center gap-2">
								{data.snapshotKind === "installation" && data.priorityRoomCount > 0 ? (
									<Badge
										variant="outline"
										className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-100">
										<StarIcon className="mr-1 size-3.5" />
										Приоритетных помещений: {data.priorityRoomCount}
									</Badge>
								) : null}
								<div className="flex items-center gap-1 rounded-lg border border-border/80 bg-background/90 p-1">
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										data-map-pan-ignore="true"
										onClick={() => animateZoomTo(zoom - MAP_ZOOM_STEP)}
										disabled={zoom <= MAP_ZOOM_MIN}
										aria-label="Уменьшить карту">
										<MinusIcon />
									</Button>
									<div className="min-w-14 px-2 text-center text-sm font-semibold tabular-nums text-foreground select-none">
										{Math.round(zoom * 100)}%
									</div>
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										data-map-pan-ignore="true"
										onClick={() => animateZoomTo(zoom + MAP_ZOOM_STEP)}
										disabled={zoom >= MAP_ZOOM_MAX}
										aria-label="Увеличить карту">
										<PlusIcon />
									</Button>
								</div>

								<Button type="button" variant="outline" data-map-pan-ignore="true" onClick={fitMapToViewport}>
									По ширине
								</Button>

								<Button
									type="button"
									variant="outline"
									data-map-pan-ignore="true"
									onClick={() => animateZoomTo(1)}
									disabled={Math.abs(zoom - 1) < 0.001}>
									<RefreshCcwIcon data-icon="inline-start" />
									100%
								</Button>

								{canExportDailyReport ? (
									<Button
										type="button"
										variant="outline"
										data-map-pan-ignore="true"
										onClick={() => void handleDailyReportExport()}
										disabled={exportingDailyReport || exportingLevel !== null}>
										{exportingDailyReport ? (
											<LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
										) : (
											<DownloadIcon data-icon="inline-start" />
										)}
										Выгрузить DOCX за день
									</Button>
								) : null}

								<Button
									type="button"
									variant="outline"
									data-map-pan-ignore="true"
									onClick={() => setIsFullscreen(true)}>
									<Maximize2Icon data-icon="inline-start" />
									На весь экран
								</Button>
							</div>
						</div>
					</div>
				) : null}

				<AnimatePresence>
					{isFullscreen ? (
						<>
							<motion.div
								initial={{ opacity: 0, x: -24, scale: 0.96 }}
								animate={{ opacity: 1, x: 0, scale: 1 }}
								exit={{ opacity: 0, x: -18, scale: 0.98 }}
								transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
								className="pointer-events-none absolute top-4 left-4 z-95 flex max-w-[calc(100vw-2rem)] flex-col gap-3 sm:top-6 sm:left-6">
								<FloatingContrastPanel className="pointer-events-auto p-2">
									<Button
										type="button"
										variant="ghost"
										data-map-pan-ignore="true"
										onClick={() => setIsFullscreen(false)}
										className="h-11 rounded-[0.95rem] px-4 shadow-none">
										<Minimize2Icon data-icon="inline-start" />
										Свернуть
									</Button>
								</FloatingContrastPanel>
							</motion.div>

							<motion.div
								initial={{ opacity: 0, y: -18, scale: 0.96 }}
								animate={{ opacity: 1, y: 0, scale: 1 }}
								exit={{ opacity: 0, y: -14, scale: 0.98 }}
								transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1], delay: 0.02 }}
								className="pointer-events-none absolute top-4 right-4 z-95 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2 sm:top-6 sm:right-6">
								<FloatingContrastPanel className="pointer-events-auto p-2">
									<div className="flex items-center gap-1 rounded-lg">
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											data-map-pan-ignore="true"
											onClick={() => animateZoomTo(zoom - MAP_ZOOM_STEP)}
											disabled={zoom <= MAP_ZOOM_MIN}
											aria-label="Уменьшить карту">
											<MinusIcon />
										</Button>
										<div className="min-w-16 px-2 text-center text-sm font-semibold tabular-nums text-foreground select-none">
											{Math.round(zoom * 100)}%
										</div>
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											data-map-pan-ignore="true"
											onClick={() => animateZoomTo(zoom + MAP_ZOOM_STEP)}
											disabled={zoom >= MAP_ZOOM_MAX}
											aria-label="Увеличить карту">
											<PlusIcon />
										</Button>
									</div>
								</FloatingContrastPanel>

								<FloatingContrastPanel className="pointer-events-auto p-2">
									<div className="flex flex-wrap items-center justify-end gap-2">
										<Button
											type="button"
											variant="ghost"
											data-map-pan-ignore="true"
											onClick={fitMapToViewport}>
											По ширине
										</Button>
										<Button
											type="button"
											variant="ghost"
											data-map-pan-ignore="true"
											onClick={() => animateZoomTo(1)}
											disabled={Math.abs(zoom - 1) < 0.001}>
											<RefreshCcwIcon data-icon="inline-start" />
											100%
										</Button>
									</div>
								</FloatingContrastPanel>
							</motion.div>

							<motion.div
								initial={{ opacity: 0, y: 18, scale: 0.96 }}
								animate={{ opacity: 1, y: 0, scale: 1 }}
								exit={{ opacity: 0, y: 14, scale: 0.98 }}
								transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1], delay: 0.04 }}
								className="pointer-events-none absolute right-4 bottom-4 z-95 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2 sm:right-6 sm:bottom-6">
								{canExportDailyReport ? (
									<FloatingContrastPanel className="pointer-events-auto p-2">
										<Button
											type="button"
											variant="ghost"
											data-map-pan-ignore="true"
											onClick={() => void handleDailyReportExport()}
											disabled={exportingDailyReport || exportingLevel !== null}>
											{exportingDailyReport ? (
												<LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
											) : (
												<DownloadIcon data-icon="inline-start" />
											)}
											Выгрузить DOCX за день
										</Button>
									</FloatingContrastPanel>
								) : null}
							</motion.div>
						</>
					) : null}
				</AnimatePresence>

				<div className="min-h-0 flex-1">
					<div
						ref={viewportRef}
						onWheel={handleViewportWheel}
						onPointerDown={handleViewportPointerDown}
						onPointerMove={handleViewportPointerMove}
						onPointerUp={handleViewportPointerUp}
						onPointerCancel={handleViewportPointerCancel}
						onLostPointerCapture={handleViewportLostPointerCapture}
						className={cn(
							"relative overflow-hidden overscroll-contain bg-background touch-none",
							isFullscreen ? "h-full min-h-0" : "h-[min(72vh,48rem)] min-h-104",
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
				</div>
			</motion.div>
		</div>
	);
}
