"use client";

import { Link } from "@tanstack/react-router";
import { BoxIcon, DownloadIcon, FileUpIcon, LayersIcon, LoaderCircleIcon } from "lucide-react";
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
import { downloadResponseFile } from "@/lib/utils";

import { CableTaskImportCard } from "../cable-task-import-card";
import { InstallationKanbanBoard, KanbanHeader } from "../installation-kanban-board";
import { UnitSection } from "./section/unit-section";
import { buildLevelBands } from "./utils";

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
		: 'Сначала нужно импортировать файл с листом "Общ", после чего появится интерактивная карта монтажа.';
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
				<TabsList aria-label="Вид карты монтажа">
					<TabsTrigger value="kanban" className="px-3">
						Канбан
					</TabsTrigger>
					<TabsTrigger value="map" className="px-3">
						Карта
					</TabsTrigger>
				</TabsList>
				<CableTaskImportCard session={session} />

				<KanbanHeader
					connections={data.zoneConnections}
					lists={data.priorityLists}
					onSelectList={(list) => {
						setSelectedList(list);
						if (map) onViewChange("kanban");
					}}
				/>
				{map?.snapshot ? (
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
								{flat ? "3D-карта" : "Схема"}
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
						<UnitSection key={map.snapshot.id} {...mapProps} data={map} flat={flat} />
					</div>
				)}
			</TabsContent>
		</Tabs>
	);
}
