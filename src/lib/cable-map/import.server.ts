import { createHash } from "node:crypto";

import { eq, isNull, sql } from "drizzle-orm";
import * as Xlsx from "xlsx";

import type { AuthSession } from "@/lib/auth/shared";
import { getDb } from "@/lib/db";
import {
	cables,
	graphGroupRooms,
	graphGroups,
	type graphSideEnum,
	type graphSubzoneEnum,
	importedCableRows,
	importSnapshots,
} from "@/lib/db/schema";
import { archiveUpload } from "@/lib/uploads.server";
import { enToRuVisual } from "@/lib/utils";

import { buildPseRoomFloors, getPseRoomKey, type PseFloor, pseUnknownFloor } from "./pse-floors";
import { type SnapshotKind, supportedWorkbookExtensions, supportedWorkbookMimeTypes } from "./shared";

type GraphSide = (typeof graphSideEnum.enumValues)[number];
type GraphSubzone = (typeof graphSubzoneEnum.enumValues)[number] | null;

type ParsedCableRow = {
	identityMarking?: string;
	pseDestinationFloor?: PseFloor;
	pseZoned?: true;
	sourceRowIndex: number;
	cableLabel: string;
	cableJournal: string;
	cableNumber: string;
	repeatFrom: string;
	repeatTo: string;
	repeatKks: string;
	fromRoom: string;
	fromLocation: string;
	fromEquipment: string;
	toRoom: string;
	threadLength: number;
	threadCount: number;
	totalLength: number;
	level: string;
	levelOrder: number;
	fromZone: string;
	toZone: string;
	graphSide: GraphSide;
	graphSubzone: GraphSubzone;
	farthestShaft: number | null;
	shaftValues: Array<{
		column: number;
		label: string;
		value: string;
		shaft: number;
	}>;
	route: string;
	rawRow: string[];
};

type AggregatedRoom = {
	roomName: string;
	roomRole: "primary" | "secondary";
	cableCount: number;
	threadCount: number;
	totalLength: number;
	sortOrder: number;
};

type AggregatedGroup = {
	groupKey: string;
	graphSide: GraphSide;
	graphSubzone: GraphSubzone;
	sourceZone: string;
	level: string;
	levelOrder: number;
	primaryRooms: Map<string, AggregatedRoom>;
	secondaryRooms: Map<string, AggregatedRoom>;
	cableCount: number;
	threadCount: number;
	totalLength: number;
	bucketThreads: Record<0 | 1 | 2 | 3 | 4, number>;
};

type SideSummaryState = {
	groupCount: number;
	roomNames: Set<string>;
};

const workbookColumnIndexes = {
	cableLabel: 0,
	cableJournal: 1,
	cableNumber: 2,
	repeatFrom: 3,
	repeatTo: 4,
	repeatKks: 5,
	fromRoom: 7,
	fromLocation: 8,
	fromEquipment: 9,
	toRoom: 10,
	threadLength: 11,
	threadCount: 12,
	totalLength: 13,
	level: 14,
	fromZone: 15,
	toZone: 16,
	route: 31,
} as const;

const installationWorkbookColumnIndexes = {
	cableJournal: 0,
	threadNumber: 6,
	cableMarking: 7,
	cableType: 10,
	cableSection: 11,
	fromRoom: 13,
	fromEquipmentName: 14,
	fromRow: 15,
	fromEquipment: 16,
	toEquipment: 19,
	toEquipmentName: 20,
	toRow: 21,
	toRoom: 24,
	projectLength: 25,
	actualLength: 26,
	route: 30,
} as const;

const maxWorkbookFileSizeBytes = 15 * 1024 * 1024;
const maxWorkbookRowCount = 50_000;
const requiredWorkbookColumnIndexes = [
	workbookColumnIndexes.cableLabel,
	workbookColumnIndexes.fromRoom,
	workbookColumnIndexes.toRoom,
	workbookColumnIndexes.level,
	workbookColumnIndexes.fromZone,
] as const;

function getTodayInMoscow() {
	return new Intl.DateTimeFormat("sv-SE", {
		timeZone: "Europe/Moscow",
	}).format(new Date());
}

function normalizeCellValue(value: unknown) {
	return String(value ?? "").trim();
}

export function normalizeCableIdentityPart(value: string) {
	return enToRuVisual(value.toUpperCase()).replace(/\s+/g, " ").trim();
}

export function getCanonicalCableAttributes(
	row: Pick<ParsedCableRow, "cableLabel" | "fromRoom" | "toRoom" | "rawRow">,
	snapshotKind: SnapshotKind
) {
	return snapshotKind === "installation"
		? {
				cableMarking: normalizeCellValue(row.rawRow[installationWorkbookColumnIndexes.cableMarking]),
				fromRoom: normalizeCellValue(row.rawRow[installationWorkbookColumnIndexes.fromRoom]),
				toRoom: normalizeCellValue(row.rawRow[installationWorkbookColumnIndexes.toRoom]),
			}
		: { cableMarking: row.cableLabel, fromRoom: row.fromRoom, toRoom: row.toRoom };
}

export function getCableExternalKey(
	row: Pick<
		ParsedCableRow,
		"cableJournal" | "cableNumber" | "cableLabel" | "fromRoom" | "toRoom" | "identityMarking"
	>
) {
	const journal = normalizeCableIdentityPart(row.cableJournal);
	const number = normalizeCableIdentityPart(row.cableNumber);

	if (journal && number) {
		return `journal:${journal}|number:${number}${row.identityMarking ? `|marking:${normalizeCableIdentityPart(row.identityMarking)}` : ""}`;
	}

	return [row.cableLabel, row.fromRoom, row.toRoom].map(normalizeCableIdentityPart).join("|");
}

export function createCanonicalCableKeyResolver(
	existing: Array<
		Pick<
			typeof cables.$inferSelect,
			"externalKey" | "cableLabel" | "cableJournal" | "cableNumber" | "fromRoom" | "toRoom"
		>
	>
) {
	const storedKeys = new Set(existing.map((cable) => cable.externalKey));
	const normalizedKeys = new Map<string, string[]>();
	for (const cable of existing) {
		const key = getCableExternalKey(cable);
		const keys = normalizedKeys.get(key) ?? [];
		keys.push(cable.externalKey);
		normalizedKeys.set(key, keys);
	}
	return (row: Parameters<typeof getCableExternalKey>[0]) => {
		const key = getCableExternalKey(row);
		if (storedKeys.has(key)) return key;
		const keys = normalizedKeys.get(key) ?? [];
		if (keys.length > 1)
			throw new Error(`В базе несколько кабелей с идентификатором ${key}. Требуется проверить дубли.`);
		return keys[0] ?? key;
	};
}

function chunk<T>(values: T[], size: number) {
	const chunks: T[][] = [];

	for (let start = 0; start < values.length; start += size) {
		chunks.push(values.slice(start, start + size));
	}

	return chunks;
}

/**
 * Older installations stored cable data only inside import snapshots. Populate the
 * canonical base on demand and attach those rows without asking users to re-import
 * a 26k-row source workbook.
 */
export async function ensureCanonicalCableBase() {
	const db = getDb();
	// Fill attributes from the original workbook, never split a descriptive label heuristically.
	await db.execute(sql`
		update cables as cable
		set cable_marking = case when source.snapshot_kind = 'installation'
			then coalesce(source.raw_row ->> 7, '') else source.cable_label end,
			from_room = case when source.snapshot_kind = 'installation'
				then coalesce(source.raw_row ->> 13, '') else source.from_room end,
			to_room = case when source.snapshot_kind = 'installation'
				then coalesce(source.raw_row ->> 24, '') else source.to_room end
		from (
			select distinct on (source.cable_id)
				source.cable_id, source.raw_row, source.cable_label, source.from_room, source.to_room,
				snapshot.snapshot_kind
			from imported_cable_rows as source
			join import_snapshots as snapshot on snapshot.id = source.snapshot_id
			join cables as pending on pending.id = source.cable_id and pending.cable_marking = ''
			order by source.cable_id, snapshot.created_at desc, source.source_row_index desc, source.id desc
		) as source
		where cable.cable_marking = '' and source.cable_id = cable.id
	`);
	const sourceRows = await db
		.select({
			id: importedCableRows.id,
			cableLabel: importedCableRows.cableLabel,
			cableJournal: importedCableRows.cableJournal,
			cableNumber: importedCableRows.cableNumber,
			fromRoom: importedCableRows.fromRoom,
			toRoom: importedCableRows.toRoom,
			rawRow: importedCableRows.rawRow,
			snapshotKind: importSnapshots.snapshotKind,
		})
		.from(importedCableRows)
		.innerJoin(importSnapshots, eq(importSnapshots.id, importedCableRows.snapshotId))
		.where(isNull(importedCableRows.cableId));

	if (sourceRows.length === 0) return 0;

	const resolveKey = createCanonicalCableKeyResolver(await db.select().from(cables));
	const recordsByKey = new Map(
		sourceRows.map((row) => {
			const externalKey = resolveKey(row);
			return [externalKey, { ...row, externalKey }] as const;
		})
	);
	const now = new Date();

	return db.transaction(async (tx) => {
		const canonicalRows: Array<{ id: string; externalKey: string }> = [];
		for (const batch of chunk([...recordsByKey.values()], 500)) {
			const inserted = await tx
				.insert(cables)
				.values(
					batch.map((row) => ({
						externalKey: row.externalKey,
						cableLabel: row.cableLabel,
						cableJournal: row.cableJournal,
						cableNumber: row.cableNumber,
						...getCanonicalCableAttributes(row, row.snapshotKind),
						createdAt: now,
						updatedAt: now,
					}))
				)
				.onConflictDoUpdate({
					target: cables.externalKey,
					set: {
						externalKey: sql`excluded.external_key`,
						cableMarking: sql`case when cables.cable_marking = '' then excluded.cable_marking else cables.cable_marking end`,
						fromRoom: sql`case when cables.cable_marking = '' then excluded.from_room else cables.from_room end`,
						toRoom: sql`case when cables.cable_marking = '' then excluded.to_room else cables.to_room end`,
					},
				})
				.returning({ id: cables.id, externalKey: cables.externalKey });
			canonicalRows.push(...inserted);
		}
		const canonicalIdByKey = new Map(canonicalRows.map((row) => [row.externalKey, row.id]));
		const assignments = sourceRows.flatMap((row) => {
			const cableId = canonicalIdByKey.get(resolveKey(row));
			return cableId ? [{ rowId: row.id, cableId }] : [];
		});

		for (const values of chunk(assignments, 500)) {
			await tx.execute(sql`
				update imported_cable_rows as source
				set cable_id = assigned.cable_id
				from (values ${sql.join(
					values.map((value) => sql`(${value.rowId}::uuid, ${value.cableId}::uuid)`),
					sql`, `
				)}) as assigned(row_id, cable_id)
				where source.id = assigned.row_id
			`);
		}

		return assignments.length;
	});
}

function parseLocaleNumber(value: string) {
	const normalized = value.replaceAll(" ", "").replace(",", ".");
	const parsed = Number(normalized);

	return Number.isFinite(parsed) ? parsed : 0;
}

function parseInteger(value: string) {
	return Math.round(parseLocaleNumber(value));
}

function parseCableCoreCount(value: string) {
	const match = value.match(/(\d+)\s*[xх×]/i);

	return match ? Number(match[1]) : 1;
}

function getWorkbookCell(row: string[], columnIndex: number) {
	return row[columnIndex] ?? "";
}

function getWorkbookExtension(fileName: string) {
	return fileName.split(".").pop()?.toLowerCase() ?? "";
}

function hasZipWorkbookSignature(buffer: Buffer) {
	return (
		buffer.length >= 4 &&
		buffer[0] === 0x50 &&
		buffer[1] === 0x4b &&
		(buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
		(buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08)
	);
}

function hasLegacyExcelSignature(buffer: Buffer) {
	return (
		buffer.length >= 8 &&
		buffer[0] === 0xd0 &&
		buffer[1] === 0xcf &&
		buffer[2] === 0x11 &&
		buffer[3] === 0xe0 &&
		buffer[4] === 0xa1 &&
		buffer[5] === 0xb1 &&
		buffer[6] === 0x1a &&
		buffer[7] === 0xe1
	);
}

export function hasExpectedWorkbookSignature(fileType: "ods" | "xlsx" | "xls", buffer: Buffer) {
	if (fileType === "xls") {
		return hasLegacyExcelSignature(buffer);
	}

	return hasZipWorkbookSignature(buffer);
}

function resolveGraphSide(fromZone: string): GraphSide {
	return fromZone === "ЧЗ" ? "clean" : "dirty";
}

function resolveGraphSubzone(fromZone: string, graphSide: GraphSide): GraphSubzone {
	if (graphSide === "clean") {
		return "clean";
	}

	return fromZone === "ГЗ" ? "dirty" : "clean";
}

function isMeaningfulValue(value: string) {
	return value !== "" && value !== "0" && value !== "#Н/Д";
}

function sortRoomNames(values: Iterable<string>) {
	return [...values].sort((left, right) =>
		left.localeCompare(right, "ru", {
			numeric: true,
			sensitivity: "base",
		})
	);
}

function extractShaftValues(row: string[], headerRow: string[]) {
	const shaftValues: ParsedCableRow["shaftValues"] = [];

	for (const [columnIndex, header] of headerRow.entries()) {
		const label = normalizeCellValue(header);
		const cellValue = normalizeCellValue(row[columnIndex]);
		const match = label.match(/^Ш_(\d+)$/);

		if (!match || !cellValue) {
			continue;
		}

		shaftValues.push({
			column: columnIndex,
			label,
			value: cellValue,
			shaft: Number(match[1]),
		});
	}

	return shaftValues;
}

function getFarthestShaft(shaftValues: ParsedCableRow["shaftValues"]) {
	return shaftValues.length > 0 ? Math.max(...shaftValues.map((entry) => entry.shaft)) : null;
}

function getFarthestInstallationShaft(route: string, fromRow: string, toRow: string) {
	const routeShafts = [...route.matchAll(/\b([1-4])\b/g)].map((match) => Number(match[1]));
	const rowShafts = [fromRow, toRow].map(parseInteger).filter((value) => value >= 1 && value <= 4);
	const shafts = [...routeShafts, ...rowShafts];

	return shafts.length > 0 ? Math.max(...shafts) : null;
}

function hasRequiredRowData({
	cableLabel,
	level,
	fromZone,
	fromRoom,
	toRoom,
}: {
	cableLabel: string;
	level: string;
	fromZone: string;
	fromRoom: string;
	toRoom: string;
}) {
	return cableLabel !== "" && level !== "" && fromZone !== "" && (fromRoom !== "" || toRoom !== "");
}

function parseWorkbookDataRow(rawRow: string[], index: number, headerRow: string[]): ParsedCableRow | null {
	const row = rawRow.map(normalizeCellValue);
	const cableLabel = getWorkbookCell(row, workbookColumnIndexes.cableLabel);
	const level = getWorkbookCell(row, workbookColumnIndexes.level);
	const fromZone = getWorkbookCell(row, workbookColumnIndexes.fromZone);
	const fromRoom = getWorkbookCell(row, workbookColumnIndexes.fromRoom);
	const toRoom = getWorkbookCell(row, workbookColumnIndexes.toRoom);

	if (!hasRequiredRowData({ cableLabel, level, fromZone, fromRoom, toRoom })) {
		return null;
	}

	const graphSide = resolveGraphSide(fromZone);
	const graphSubzone = resolveGraphSubzone(fromZone, graphSide);
	const shaftValues = extractShaftValues(row, headerRow);

	return {
		sourceRowIndex: index + 2,
		cableLabel,
		cableJournal: getWorkbookCell(row, workbookColumnIndexes.cableJournal),
		cableNumber: getWorkbookCell(row, workbookColumnIndexes.cableNumber),
		repeatFrom: getWorkbookCell(row, workbookColumnIndexes.repeatFrom),
		repeatTo: getWorkbookCell(row, workbookColumnIndexes.repeatTo),
		repeatKks: getWorkbookCell(row, workbookColumnIndexes.repeatKks),
		fromRoom: enToRuVisual(fromRoom),
		fromLocation: getWorkbookCell(row, workbookColumnIndexes.fromLocation),
		fromEquipment: getWorkbookCell(row, workbookColumnIndexes.fromEquipment),
		toRoom,
		threadLength: parseLocaleNumber(getWorkbookCell(row, workbookColumnIndexes.threadLength)),
		threadCount: parseInteger(getWorkbookCell(row, workbookColumnIndexes.threadCount)),
		totalLength: parseLocaleNumber(getWorkbookCell(row, workbookColumnIndexes.totalLength)),
		level,
		levelOrder: parseLocaleNumber(level),
		fromZone,
		toZone: getWorkbookCell(row, workbookColumnIndexes.toZone),
		graphSide,
		graphSubzone,
		farthestShaft: getFarthestShaft(shaftValues),
		shaftValues,
		route: getWorkbookCell(row, workbookColumnIndexes.route),
		rawRow: row,
	} satisfies ParsedCableRow;
}

function getInstallationLevel(fromRow: string, toRow: string) {
	const row = fromRow || toRow;

	return row ? `Ряд ${row}` : "Ряд не указан";
}

function createInstallationCableLabel(row: string[]) {
	const marking = getWorkbookCell(row, installationWorkbookColumnIndexes.cableMarking);
	const cableType = getWorkbookCell(row, installationWorkbookColumnIndexes.cableType);
	const cableSection = getWorkbookCell(row, installationWorkbookColumnIndexes.cableSection);

	return [marking, cableType, cableSection].filter(Boolean).join(" ");
}

function parseInstallationSideRow(rawRow: string[], index: number, side: GraphSide): ParsedCableRow | null {
	const row = rawRow.map(normalizeCellValue);
	const cableLabel = createInstallationCableLabel(row);
	const cableNumber = getWorkbookCell(row, installationWorkbookColumnIndexes.threadNumber);
	const fromRoom = enToRuVisual(getWorkbookCell(row, installationWorkbookColumnIndexes.fromRoom));
	const toRoom = enToRuVisual(getWorkbookCell(row, installationWorkbookColumnIndexes.toRoom));
	const fromRow = getWorkbookCell(row, installationWorkbookColumnIndexes.fromRow);
	const toRow = getWorkbookCell(row, installationWorkbookColumnIndexes.toRow);
	const fromEquipment = getWorkbookCell(row, installationWorkbookColumnIndexes.fromEquipment);
	const toEquipment = getWorkbookCell(row, installationWorkbookColumnIndexes.toEquipment);
	const primaryRoom = side === "dirty" ? fromEquipment : toEquipment;
	const secondaryRoom = side === "dirty" ? toEquipment : fromEquipment;
	const route = getWorkbookCell(row, installationWorkbookColumnIndexes.route);
	const level = getInstallationLevel(side === "dirty" ? fromRow : toRow, side === "dirty" ? toRow : fromRow);
	const levelOrder =
		parseLocaleNumber(side === "dirty" ? fromRow : toRow) || parseLocaleNumber(fromRow || toRow);
	const actualLength = parseLocaleNumber(
		getWorkbookCell(row, installationWorkbookColumnIndexes.actualLength)
	);
	const projectLength = parseLocaleNumber(
		getWorkbookCell(row, installationWorkbookColumnIndexes.projectLength)
	);
	const totalLength = actualLength > 0 ? actualLength : projectLength;
	const cableSection = getWorkbookCell(row, installationWorkbookColumnIndexes.cableSection);
	const sourceZone = side === "dirty" ? fromRoom : toRoom;
	const farthestShaft = getFarthestInstallationShaft(route, fromRow, toRow);

	if (!cableLabel || !primaryRoom || !sourceZone) {
		return null;
	}

	return {
		sourceRowIndex: index + 3,
		cableLabel,
		cableJournal: getWorkbookCell(row, installationWorkbookColumnIndexes.cableJournal),
		cableNumber,
		repeatFrom: "",
		repeatTo: "",
		repeatKks: "",
		fromRoom: primaryRoom,
		fromLocation: side === "dirty" ? fromRoom : toRoom,
		fromEquipment: side === "dirty" ? fromEquipment : toEquipment,
		toRoom: secondaryRoom,
		threadLength: totalLength,
		threadCount: Math.max(1, parseCableCoreCount(cableSection)),
		totalLength,
		level,
		levelOrder,
		fromZone: sourceZone,
		toZone: side === "dirty" ? toRoom : fromRoom,
		graphSide: side,
		graphSubzone: side === "dirty" ? "dirty" : "clean",
		farthestShaft,
		shaftValues: [],
		route,
		rawRow: row,
	} satisfies ParsedCableRow;
}

function validateWorkbookStructure(headerRow: string[]) {
	const lastRequiredColumnIndex = Math.max(...requiredWorkbookColumnIndexes);

	if (headerRow.length <= lastRequiredColumnIndex) {
		throw new Error('Структура листа "Общ" не соответствует ожидаемому шаблону.');
	}
}

function validateWorkbookRowCount(dataRowCount: number) {
	if (dataRowCount > maxWorkbookRowCount) {
		throw new Error(
			`Файл содержит слишком много строк для безопасного импорта (${dataRowCount}). Лимит: ${maxWorkbookRowCount}.`
		);
	}
}

function groupKeyForRow(row: ParsedCableRow) {
	return [row.graphSide, row.graphSubzone ?? "none", row.fromZone || "unknown", row.level].join(":");
}

function createAggregatedGroup(row: ParsedCableRow): AggregatedGroup {
	return {
		groupKey: groupKeyForRow(row),
		graphSide: row.graphSide,
		graphSubzone: row.graphSubzone,
		sourceZone: row.fromZone,
		level: row.level,
		levelOrder: row.levelOrder,
		primaryRooms: new Map(),
		secondaryRooms: new Map(),
		cableCount: 0,
		threadCount: 0,
		totalLength: 0,
		bucketThreads: {
			0: 0,
			1: 0,
			2: 0,
			3: 0,
			4: 0,
		},
	};
}

function upsertGroupRoom(
	rooms: Map<string, AggregatedRoom>,
	roomName: string,
	roomRole: "primary" | "secondary"
) {
	const current = rooms.get(roomName);

	if (current) {
		return current;
	}

	const nextRoom: AggregatedRoom = {
		roomName,
		roomRole,
		cableCount: 0,
		threadCount: 0,
		totalLength: 0,
		sortOrder: rooms.size,
	};

	rooms.set(roomName, nextRoom);
	return nextRoom;
}

function chunkValues<T>(values: T[], size: number) {
	const chunks: T[][] = [];

	for (let index = 0; index < values.length; index += size) {
		chunks.push(values.slice(index, index + size));
	}

	return chunks;
}

const pseMissingRoom = "Помещение не указано";

function isPseRoom(room: string) {
	return isMeaningfulValue(room) && !/^[-–—]+$/.test(room);
}

function getPseMarkingColumn(headers: string[]) {
	const explicitMarking = headers.indexOf("марка кабеля (монтажная)");
	if (explicitMarking >= 0) return explicitMarking;
	// In the zoned register the two identical headings mean mounting mark, then factory type.
	if (headers.includes("откуда (зона)") && headers.includes("куда (зона)")) {
		const firstMarking = headers.indexOf("марка кабеля");
		if (firstMarking !== headers.lastIndexOf("марка кабеля")) return firstMarking;
	}
	return -1;
}

function getPseZonePlacement(zone: string): { graphSide: GraphSide; graphSubzone: GraphSubzone } {
	return zone === "ЗКД"
		? { graphSide: "dirty", graphSubzone: "dirty" }
		: { graphSide: "clean", graphSubzone: zone === "ЗСД" ? "clean" : null };
}

function parsePseWorkbookRows(workbook: Xlsx.WorkBook): ParsedCableRow[] | null {
	const requiredHeaders = [
		"наименование",
		"№ кабеля",
		"откуда (оборудование)",
		"откуда (помещение)",
		"куда (помещение)",
		"z начало",
		"длина проектная, м",
		"трассировка",
	];
	for (const name of workbook.SheetNames) {
		const sheet = workbook.Sheets[name];
		const rows = Xlsx.utils.sheet_to_json<string[]>(sheet, {
			header: 1,
			raw: false,
			defval: "",
			blankrows: true,
		});
		const headerIndex = rows.slice(0, 6).findIndex((row) => {
			const headers = row.map((cell) => normalizeCellValue(cell).toLowerCase().replace(/\s+/g, " "));
			return getPseMarkingColumn(headers) >= 0 && requiredHeaders.every((header) => headers.includes(header));
		});
		if (headerIndex < 0) continue;
		validateWorkbookRowCount(rows.length - headerIndex - 1);
		const headers = rows[headerIndex]!.map((cell) =>
			normalizeCellValue(cell).toLowerCase().replace(/\s+/g, " ")
		);
		const start = Xlsx.utils.decode_range(sheet["!ref"]!).s;
		const markingColumn = getPseMarkingColumn(headers);
		const hasZones = headers.includes("откуда (зона)") || headers.includes("куда (зона)");
		const startZColumn = headers.indexOf("z начало");
		const endZColumn = headers.indexOf("z конец");
		const cablesWithHeights = rows.slice(headerIndex + 1).flatMap((source, offset) => {
			const cell = (header: string) => normalizeCellValue(source[headers.indexOf(header)]);
			const marking = normalizeCellValue(source[markingColumn]);
			if (!marking) return [];
			const row = Array<string>(32).fill("");
			row[0] = marking;
			row[1] = cell("наименование");
			row[2] = cell("№ кабеля");
			row[7] = enToRuVisual(cell("откуда (помещение)"));
			row[9] = cell("откуда (оборудование)");
			row[10] = enToRuVisual(cell("куда (помещение)"));
			if (hasZones && !isPseRoom(row[7]!)) row[7] = pseMissingRoom;
			if (!row[7] && !row[10]) row[7] = pseMissingRoom;
			row[11] = row[13] = cell("длина проектная, м");
			row[12] = "1";
			row[14] = cell("z начало") || "Уровень не указан";
			row[15] = hasZones ? cell("откуда (зона)") || "Зона не указана" : "ЧЗ";
			row[16] = hasZones ? cell("куда (зона)") : "ЧЗ";
			row[31] = cell("трассировка");
			const parsed = parseWorkbookDataRow(row, start.r + headerIndex + offset, []);
			const coordinate = (column: number) =>
				column < 0
					? undefined
					: sheet[Xlsx.utils.encode_cell({ r: start.r + headerIndex + 1 + offset, c: start.c + column })]?.v;
			return parsed
				? [{ parsed, marking, startZ: coordinate(startZColumn), endZ: coordinate(endZColumn) }]
				: [];
		});
		const roomFloors = buildPseRoomFloors(
			cablesWithHeights
				.flatMap(({ parsed, startZ, endZ }) => [
					{ room: parsed.fromRoom, zone: hasZones ? parsed.fromZone : undefined, z: startZ },
					{ room: parsed.toRoom, zone: hasZones ? parsed.toZone : undefined, z: endZ },
				])
				.filter(({ room }) => isPseRoom(room) && room !== pseMissingRoom)
		);
		return cablesWithHeights.map(({ parsed, marking }) => {
			const sourceRoom = hasZones || isPseRoom(parsed.fromRoom) ? parsed.fromRoom : parsed.toRoom;
			const sourceKey = getPseRoomKey(sourceRoom, hasZones ? parsed.fromZone : undefined);
			const destinationKey = getPseRoomKey(parsed.toRoom, hasZones ? parsed.toZone : undefined);
			return {
				...parsed,
				...(hasZones ? { ...getPseZonePlacement(parsed.fromZone), pseZoned: true as const } : {}),
				...(roomFloors.get(sourceKey) ?? pseUnknownFloor),
				identityMarking: marking,
				pseDestinationFloor: roomFloors.get(destinationKey) ?? pseUnknownFloor,
			};
		});
	}
	return null;
}

export function parseWorkbookRows(fileName: string, buffer: Buffer): ParsedCableRow[] {
	const workbook = Xlsx.read(buffer, {
		type: "buffer",
		cellDates: false,
		raw: false,
	});
	const pseRows = parsePseWorkbookRows(workbook);
	if (pseRows !== null) {
		if (pseRows.length === 0) throw new Error(`В "${fileName}" не найдены строки кабельной базы.`);
		return pseRows;
	}
	const sheet = workbook.Sheets.Общ;

	if (!sheet) {
		throw new Error('В файле отсутствует лист "Общ".');
	}

	const rawRows = Xlsx.utils.sheet_to_json<string[]>(sheet, {
		header: 1,
		raw: false,
		defval: "",
		blankrows: false,
	});

	if (rawRows.length < 2) {
		throw new Error('Лист "Общ" не содержит данных для импорта.');
	}

	const headerRow = rawRows[0].map(normalizeCellValue);
	validateWorkbookStructure(headerRow);

	const dataRowCount = rawRows.length - 1;
	validateWorkbookRowCount(dataRowCount);

	const parsedRows = rawRows
		.slice(1)
		.map((rawRow, index) => parseWorkbookDataRow(rawRow, index, headerRow))
		.filter((row): row is ParsedCableRow => row !== null);

	if (parsedRows.length === 0) {
		throw new Error(`В "${fileName}" не удалось найти валидные строки на листе "Общ".`);
	}

	return parsedRows;
}

function getInstallationWorkbookSheet(workbook: Xlsx.WorkBook) {
	const sheet = workbook.Sheets.УСБТ ?? workbook.Sheets["Лист1"];

	if (!sheet) {
		throw new Error('В файле монтажа отсутствует лист "УСБТ".');
	}

	return sheet;
}

export function parseInstallationWorkbookRows(fileName: string, buffer: Buffer): ParsedCableRow[] {
	const workbook = Xlsx.read(buffer, {
		type: "buffer",
		cellDates: false,
		raw: false,
	});
	const sheet = getInstallationWorkbookSheet(workbook);
	const rawRows = Xlsx.utils.sheet_to_json<string[]>(sheet, {
		header: 1,
		raw: false,
		defval: "",
		blankrows: false,
	});

	if (rawRows.length < 3) {
		throw new Error("Файл монтажа не содержит данных для импорта карты.");
	}

	validateWorkbookRowCount(rawRows.length - 2);

	const parsedRows = rawRows
		.slice(2)
		.flatMap((rawRow, index) => [
			parseInstallationSideRow(rawRow, index, "dirty"),
			parseInstallationSideRow(rawRow, index, "clean"),
		])
		.filter((row): row is ParsedCableRow => row !== null);

	if (parsedRows.length === 0) {
		throw new Error(`В "${fileName}" не удалось найти валидные строки монтажа.`);
	}

	return parsedRows;
}

function aggregateGroups(rows: ParsedCableRow[]) {
	const groups = new Map<string, AggregatedGroup>();
	const sideSummary = new Map<GraphSide, SideSummaryState>();
	const showDestinationRooms = Boolean(rows[0]?.pseDestinationFloor);
	const sourceRooms = new Set(
		showDestinationRooms
			? rows.map((row) => getPseRoomKey(row.fromRoom, row.pseZoned ? row.fromZone : undefined))
			: []
	);

	function getGroup(row: ParsedCableRow) {
		const groupKey = groupKeyForRow(row);
		const existing = groups.get(groupKey);
		if (existing) return existing;
		const group = createAggregatedGroup(row);
		groups.set(groupKey, group);
		return group;
	}

	function updateGroupTotals(group: AggregatedGroup, row: ParsedCableRow) {
		group.cableCount += 1;
		group.threadCount += row.threadCount;
		group.totalLength += row.totalLength;

		const bucket = (row.farthestShaft ?? 0) as 0 | 1 | 2 | 3 | 4;
		group.bucketThreads[bucket] += row.threadCount;
	}

	function updatePrimaryRoom(group: AggregatedGroup, row: ParsedCableRow) {
		if (!isMeaningfulValue(row.fromRoom)) {
			return;
		}

		const room = upsertGroupRoom(group.primaryRooms, row.fromRoom, "primary");
		room.cableCount += 1;
		room.threadCount += row.threadCount;
		room.totalLength += row.totalLength;
	}

	function updateSecondaryRoom(group: AggregatedGroup, row: ParsedCableRow) {
		if (
			!isMeaningfulValue(row.toRoom) ||
			(row.toRoom === row.fromRoom && group.sourceZone === row.fromZone) ||
			group.primaryRooms.has(row.toRoom)
		) {
			return;
		}

		const room = upsertGroupRoom(group.secondaryRooms, row.toRoom, "secondary");
		room.cableCount += 1;
		room.threadCount += row.threadCount;
		room.totalLength += row.totalLength;
	}

	function updateSideSummary(row: ParsedCableRow, room: string) {
		const sideState = sideSummary.get(row.graphSide) ?? {
			groupCount: 0,
			roomNames: new Set<string>(),
		};

		sideState.roomNames.add(room);
		sideSummary.set(row.graphSide, sideState);
	}

	for (const row of rows) {
		const group = getGroup(row);
		updateGroupTotals(group, row);
		if (!showDestinationRooms || isPseRoom(row.fromRoom)) {
			updatePrimaryRoom(group, row);
			updateSideSummary(row, row.fromRoom);
		}
		if (!row.pseDestinationFloor) {
			updateSecondaryRoom(group, row);
		} else if (
			isPseRoom(row.toRoom) &&
			(!row.pseZoned || row.toZone) &&
			!sourceRooms.has(getPseRoomKey(row.toRoom, row.pseZoned ? row.toZone : undefined))
		) {
			const destination = row.pseZoned
				? { ...row, ...getPseZonePlacement(row.toZone), fromZone: row.toZone, ...row.pseDestinationFloor }
				: { ...row, ...row.pseDestinationFloor };
			updateSecondaryRoom(getGroup(destination), row);
			updateSideSummary(destination, row.toRoom);
		}
	}

	for (const group of groups.values()) {
		const sideState = sideSummary.get(group.graphSide);

		if (sideState) sideState.groupCount += 1;
	}

	const levelOrders = new Map<string, number>();
	for (const group of groups.values()) {
		levelOrders.set(group.level, showDestinationRooms ? group.levelOrder : parseLocaleNumber(group.level));
	}
	const orderedLevels = [...levelOrders].sort((left, right) => right[1] - left[1]).map(([level]) => level);

	return {
		orderedLevels,
		showDestinationRooms,
		groups: [...groups.values()].sort((left, right) => {
			if (left.levelOrder !== right.levelOrder) {
				return right.levelOrder - left.levelOrder;
			}

			if (left.graphSide !== right.graphSide) {
				return left.graphSide.localeCompare(right.graphSide);
			}

			return left.sourceZone.localeCompare(right.sourceZone, "ru");
		}),
		sideSummary: [...sideSummary.entries()].map(([side, value]) => ({
			side,
			groupCount: value.groupCount,
			roomCount: value.roomNames.size,
		})),
	};
}

function getFileType(fileName: string) {
	const extension = getWorkbookExtension(fileName);

	if (!supportedWorkbookExtensions.includes(extension as never)) {
		throw new Error(`Неподдерживаемый формат файла. Разрешены: ${supportedWorkbookExtensions.join(", ")}.`);
	}

	return extension as (typeof supportedWorkbookExtensions)[number];
}

export async function ensureUploadFile(formData: FormData, fieldName = "file") {
	const file = formData.get(fieldName);

	if (!(file instanceof File)) throw new Error("Выберите файл для импорта.");

	if (file.size === 0) throw new Error("Файл для импорта пустой.");

	if (file.size > maxWorkbookFileSizeBytes) {
		throw new Error(
			`Файл слишком большой. Максимальный размер: ${Math.floor(maxWorkbookFileSizeBytes / (1024 * 1024))} МБ.`
		);
	}

	const fileType = getFileType(file.name);
	const fileMimeType = file.type.trim().toLowerCase();

	if (
		fileMimeType &&
		fileMimeType !== "application/octet-stream" &&
		!supportedWorkbookMimeTypes.includes(fileMimeType as (typeof supportedWorkbookMimeTypes)[number])
	) {
		throw new Error(`Неверный MIME-тип файла: ${file.type}. Разрешены только таблицы Excel или LibreOffice.`);
	}

	const buffer = Buffer.from(await file.arrayBuffer());

	if (!hasExpectedWorkbookSignature(fileType, buffer)) {
		throw new Error("Файл не похож на корректный workbook выбранного формата.");
	}

	return {
		file,
		fileType,
		buffer,
	};
}

function parseRowsForSnapshotKind(
	fileName: string,
	buffer: Buffer,
	snapshotKind: SnapshotKind
): ParsedCableRow[] {
	return snapshotKind === "installation"
		? parseInstallationWorkbookRows(fileName, buffer)
		: parseWorkbookRows(fileName, buffer);
}

export async function importWorkbookFromFormData(
	formData: FormData,
	session: AuthSession,
	options: {
		snapshotKind?: SnapshotKind;
	} = {}
) {
	const { file, fileType, buffer } = await ensureUploadFile(formData);
	const snapshotKind = options.snapshotKind ?? "demolition";
	const parsedRows = parseRowsForSnapshotKind(file.name, buffer, snapshotKind);
	await archiveUpload(file, session.id, `cable-map:${snapshotKind}`);
	const db = getDb();
	const resolveKey = createCanonicalCableKeyResolver(await db.select().from(cables));
	const canonicalCableRows = [
		...new Map(
			parsedRows.map(
				(row) =>
					[
						resolveKey(row),
						{
							externalKey: resolveKey(row),
							cableLabel: row.cableLabel,
							cableJournal: row.cableJournal,
							cableNumber: row.cableNumber,
							...getCanonicalCableAttributes(row, snapshotKind),
						},
					] as const
			)
		).values(),
	];
	const { groups, orderedLevels, sideSummary, showDestinationRooms } = aggregateGroups(parsedRows);
	const checksum = createHash("sha256").update(buffer).digest("hex");
	const now = new Date();

	const [snapshot] = await db.transaction(async (tx) => {
		await tx
			.update(importSnapshots)
			.set({
				isActive: false,
				updatedAt: now,
			})
			.where(eq(importSnapshots.snapshotKind, snapshotKind));

		const [createdSnapshot] = await tx
			.insert(importSnapshots)
			.values({
				snapshotKind,
				fileName: file.name,
				fileType,
				checksum,
				importedByUserId: session.id,
				rowCount: parsedRows.length,
				isActive: true,
				summary: {
					levels: orderedLevels,
					sides: sideSummary,
					...(showDestinationRooms ? { showDestinationRooms: true } : {}),
					...(parsedRows[0]?.pseZoned ? { showZones: true } : {}),
				},
				createdAt: now,
				updatedAt: now,
			})
			.returning();

		const canonicalRows: Array<{ id: string; externalKey: string }> = [];
		for (const batch of chunk(canonicalCableRows, 500)) {
			const inserted = await tx
				.insert(cables)
				.values(
					batch.map((row) => ({
						...row,
						createdAt: now,
						updatedAt: now,
					}))
				)
				.onConflictDoUpdate({
					target: cables.externalKey,
					set: {
						cableLabel: sql`excluded.cable_label`,
						cableMarking: sql`excluded.cable_marking`,
						cableJournal: sql`excluded.cable_journal`,
						cableNumber: sql`excluded.cable_number`,
						fromRoom: sql`excluded.from_room`,
						toRoom: sql`excluded.to_room`,
						updatedAt: now,
					},
				})
				.returning({ id: cables.id, externalKey: cables.externalKey });
			canonicalRows.push(...inserted);
		}
		const cableIdByKey = new Map(canonicalRows.map((row) => [row.externalKey, row.id]));

		for (const chunk of chunkValues(
			parsedRows.map((parsedRow) => {
				const {
					identityMarking: _identityMarking,
					pseDestinationFloor: _pseDestinationFloor,
					pseZoned: _pseZoned,
					...row
				} = parsedRow;
				return {
					snapshotId: createdSnapshot.id,
					cableId: cableIdByKey.get(resolveKey(parsedRow)) ?? null,
					...row,
					createdAt: now,
				};
			}),
			500
		)) {
			await tx.insert(importedCableRows).values(chunk);
		}

		const insertedGroups = await tx
			.insert(graphGroups)
			.values(
				groups.map((group) => ({
					snapshotId: createdSnapshot.id,
					groupKey: group.groupKey,
					graphSide: group.graphSide,
					graphSubzone: group.graphSubzone,
					sourceZone: group.sourceZone,
					level: group.level,
					levelOrder: group.levelOrder,
					primaryRooms: sortRoomNames(group.primaryRooms.keys()),
					secondaryRooms: sortRoomNames(group.secondaryRooms.keys()),
					cableCount: group.cableCount,
					threadCount: group.threadCount,
					totalLength: group.totalLength,
					noShaftThreads: group.bucketThreads[0],
					shaft1Threads: group.bucketThreads[1],
					shaft2Threads: group.bucketThreads[2],
					shaft3Threads: group.bucketThreads[3],
					shaft4Threads: group.bucketThreads[4],
					createdAt: now,
				}))
			)
			.returning({
				id: graphGroups.id,
				groupKey: graphGroups.groupKey,
			});

		const groupIdByKey = new Map(insertedGroups.map((group) => [group.groupKey, group.id]));
		const roomRows = groups.flatMap((group) => {
			const groupId = groupIdByKey.get(group.groupKey);

			if (!groupId) return [];

			const primaryRooms = sortRoomNames(group.primaryRooms.keys()).map((roomName, index) => {
				const room = group.primaryRooms.get(roomName);

				return {
					snapshotId: createdSnapshot.id,
					groupId,
					roomName,
					roomRole: "primary" as const,
					sortOrder: index,
					cableCount: room?.cableCount ?? 0,
					threadCount: room?.threadCount ?? 0,
					totalLength: room?.totalLength ?? 0,
					progress: 0,
					effectiveDate: getTodayInMoscow(),
					updatedAt: now,
					createdAt: now,
				};
			});
			const secondaryRooms = sortRoomNames(group.secondaryRooms.keys()).map((roomName, index) => {
				const room = group.secondaryRooms.get(roomName);

				return {
					snapshotId: createdSnapshot.id,
					groupId,
					roomName,
					roomRole: "secondary" as const,
					sortOrder: index,
					cableCount: room?.cableCount ?? 0,
					threadCount: room?.threadCount ?? 0,
					totalLength: room?.totalLength ?? 0,
					progress: 0,
					effectiveDate: getTodayInMoscow(),
					updatedAt: now,
					createdAt: now,
				};
			});

			return [...primaryRooms, ...secondaryRooms];
		});

		for (const chunk of chunkValues(roomRows, 500)) {
			await tx.insert(graphGroupRooms).values(chunk);
		}

		return [createdSnapshot];
	});

	return {
		snapshotId: snapshot.id,
		fileName: snapshot.fileName,
		rowCount: snapshot.rowCount,
		groupCount: groups.length,
		levelCount: orderedLevels.length,
	};
}
