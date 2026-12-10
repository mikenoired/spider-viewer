import { createHash } from "node:crypto";

import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import * as Xlsx from "xlsx";

import type { AuthSession, UserDepartment } from "@/lib/auth/shared";
import { getDb } from "@/lib/db";
import {
	cableListItems,
	cables,
	importedCableRows,
	importSnapshots,
	notifications,
	priorityRoomLists,
	remarkCableItems,
	remarks,
	taskComments,
	taskEvents,
	users,
} from "@/lib/db/schema";
import { readImportComment } from "@/lib/import-comment";
import { archiveUpload } from "@/lib/uploads.server";

import {
	ensureCanonicalCableBase,
	ensureUploadFile,
	getCableExternalKey,
	normalizeCableIdentityPart,
} from "./import.server";
import { remarkVisibility } from "./remarks.server";
import type {
	CreateKanbanRemarkInput,
	CreateTaskCommentInput,
	PriorityListKanbanStatus,
	RevertKanbanTaskEventInput,
	SplitKanbanTaskInput,
	TransitionKanbanTaskInput,
	UpdateTaskItemCompletionInput,
} from "./shared";
import {
	addTaskAttachment,
	archiveTaskDocument,
	getTaskAttachments,
	linkTaskDocument,
} from "./task-attachments.server";
import {
	documentCableRowsSchema,
	type DocumentRowError,
	getAllowedImportStages,
	getTaskDocumentImportStages,
	isTaskDocument,
	validateTaskDocument,
} from "./task-documents";

const stageRecipient: Record<PriorityListKanbanStatus, UserDepartment> = {
	formed: "skm",
	in_progress: "skm",
	curator_review: "tai",
	adjustment: "commissioning",
	done: "tai",
};

const stageTitles: Record<PriorityListKanbanStatus, string> = {
	formed: "Список сформирован",
	in_progress: "Список в работе",
	curator_review: "На проверку куратору",
	adjustment: "Список в наладке",
	done: "Список выполнен",
};

type ParsedTaskCable = {
	rowIndex: number;
	sheetName?: string;
	cableLabel: string;
	cableJournal: string;
	cableNumber: string;
	fromRoom: string;
	toRoom: string;
	progress: number | null;
	mounted?: boolean;
	identityAmbiguous?: boolean;
	markIssue?: string;
	unlocatedMark?: boolean;
};

type TaskCableHeaderProfile = {
	rowIndex: number;
	cableIndex: number | null;
	journalIndex: number | null;
	numberIndex: number | null;
	fromIndex: number | null;
	toIndex: number | null;
	progressIndex: number | null;
	completionColumn: boolean;
};

function normalize(value: unknown) {
	return String(value ?? "")
		.replace(/\s+/g, " ")
		.trim();
}

function normalizeHeader(value: unknown) {
	return normalize(value).toLowerCase();
}

function isCableLabelHeader(header: string) {
	if (!header) return false;
	if (header.includes("журнал")) return false;
	if (header.includes("сечение")) return false;
	if (header.includes("тип каб")) return false;
	if (header.includes("марка кабеля проект")) return false;
	if (header.includes("класс безопасности")) return false;

	return (
		header === "кабель" ||
		header.includes("маркировка кабеля") ||
		header.includes("монтажная марка") ||
		header.startsWith("кабель от") ||
		header.startsWith("кабель до")
	);
}

function getColumnIndex(headers: string[], predicate: (header: string) => boolean) {
	const index = headers.findIndex(predicate);

	return index >= 0 ? index : null;
}

function getPreferredColumnIndex(headers: string[], predicates: Array<(header: string) => boolean>) {
	for (const predicate of predicates) {
		const index = getColumnIndex(headers, predicate);

		if (index !== null) return index;
	}

	return null;
}

function isJournalHeader(header: string) {
	return header === "журнал" || header.includes("кабельный журнал") || header.includes("кабельного журнала");
}

function isNumberHeader(header: string) {
	return (
		header === "номер" ||
		header === "№ кабеля" ||
		header.includes("№ нит") ||
		header.includes("номер каб") ||
		header.includes("номер нит") ||
		header.includes("нитк")
	);
}

function isFromHeader(header: string) {
	return (
		header === "откуда" || header.startsWith("откуда ") || header === "from" || header.startsWith("from ")
	);
}

function isFromRoomHeader(header: string) {
	return header.startsWith("откуда") && header.includes("помещ");
}

function isToHeader(header: string) {
	return header === "куда" || header.startsWith("куда ") || header === "to" || header.startsWith("to ");
}

function isToRoomHeader(header: string) {
	return header.startsWith("куда") && header.includes("помещ");
}

function isProgressHeader(header: string) {
	return header.includes("прогресс") || header.includes("готов") || header.includes("выполн");
}

function getTaskCableHeaderProfile(row: unknown[], rowIndex: number): TaskCableHeaderProfile | null {
	const headers = row.map(normalizeHeader);
	const completionColumn = /отметка.*выполн/u.test(headers[0] ?? "");
	const cableIndex = getPreferredColumnIndex(headers, [
		isCableLabelHeader,
		(header) => completionColumn && /^(марка кабеля|ккс|ккс код)$/u.test(header),
	]);

	const numberIndex = getColumnIndex(headers, isNumberHeader);
	if (cableIndex === null && (!completionColumn || numberIndex === null)) return null;

	const profile = {
		rowIndex,
		cableIndex,
		journalIndex: getPreferredColumnIndex(headers, [
			isJournalHeader,
			(header) => completionColumn && header === "наименование",
		]),
		numberIndex,
		fromIndex: getPreferredColumnIndex(headers, [isFromRoomHeader, isFromHeader]),
		toIndex: getPreferredColumnIndex(headers, [isToRoomHeader, isToHeader]),
		progressIndex: getColumnIndex(headers, isProgressHeader),
		completionColumn,
	} satisfies TaskCableHeaderProfile;

	if (
		profile.journalIndex === null &&
		profile.numberIndex === null &&
		profile.fromIndex === null &&
		profile.toIndex === null
	) {
		return null;
	}

	return profile;
}

function findHeaderProfiles(rows: unknown[][]) {
	return rows.flatMap((row, rowIndex) => {
		const profile = getTaskCableHeaderProfile(row, rowIndex);

		return profile ? [profile] : [];
	});
}

function parseProgress(value: unknown) {
	const raw = normalize(value).replace("%", "").replace(",", ".");

	if (!raw) return null;
	if (["да", "готово", "выполнено", "done", "true"].includes(raw.toLowerCase())) return 100;
	const parsed = Number(raw);

	return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? Math.round(parsed) : null;
}

function createParsedTaskCable(row: unknown[], rowIndex: number, profile: TaskCableHeaderProfile) {
	const values = row.map(normalize);
	const cableLabel = profile.cableIndex === null ? "" : (values[profile.cableIndex] ?? "");
	const cableJournal = profile.journalIndex === null ? "" : (values[profile.journalIndex] ?? "");
	const cableNumber = profile.numberIndex === null ? "" : (values[profile.numberIndex] ?? "");
	const fromRoom = profile.fromIndex === null ? "" : (values[profile.fromIndex] ?? "");
	const toRoom = profile.toIndex === null ? "" : (values[profile.toIndex] ?? "");

	const value = profile.completionColumn ? (values[0] ?? "") : "";
	const mounted = /^[+＋]$/u.test(value);
	const markIssue =
		value && !mounted && !/^[-–—]$/u.test(value)
			? "Значение в первом столбце не распознано как плюс"
			: undefined;
	if (!cableLabel && !cableJournal && !cableNumber && !mounted && !markIssue) return null;

	return {
		rowIndex,
		cableLabel,
		cableJournal,
		cableNumber,
		fromRoom,
		toRoom,
		progress:
			profile.completionColumn || profile.progressIndex === null
				? null
				: parseProgress(values[profile.progressIndex]),
		...(profile.completionColumn ? { mounted, markIssue } : {}),
	} satisfies ParsedTaskCable;
}

function addParsedTaskCable(unique: Map<string, ParsedTaskCable>, item: ParsedTaskCable) {
	const key =
		item.mounted !== undefined
			? JSON.stringify([item.sheetName, item.rowIndex, item.cableLabel, item.cableNumber])
			: getCableExternalKey(item);
	const existing = unique.get(key);

	if (!existing || (existing.progress === null && item.progress !== null)) {
		unique.set(key, item);
	}
}

function parseTaskCableSheetRows(rows: unknown[][], unique: Map<string, ParsedTaskCable>, topOffset: number) {
	const profiles = findHeaderProfiles(rows);

	for (const [index, profile] of profiles.entries()) {
		const nextHeaderRowIndex = profiles[index + 1]?.rowIndex ?? rows.length;
		const dataRows = rows.slice(profile.rowIndex + 1, nextHeaderRowIndex);

		for (const [offset, row] of dataRows.entries()) {
			const item = createParsedTaskCable(row, topOffset + profile.rowIndex + offset + 2, profile);

			if (item) addParsedTaskCable(unique, item);
		}
	}
}

export function parseTaskCableWorkbook(fileName: string, buffer: Buffer) {
	const workbook = Xlsx.read(buffer, { type: "buffer", raw: false, cellDates: false });
	const unique = new Map<string, ParsedTaskCable>();
	const skippedSheets: Array<{ sheetName: string; cablePositionCount: number }> = [];

	for (const sheetName of workbook.SheetNames) {
		const sheet = workbook.Sheets[sheetName];

		if (!sheet) continue;

		const rows = Xlsx.utils.sheet_to_json<unknown[]>(sheet, {
			header: 1,
			raw: false,
			defval: "",
			blankrows: true,
		});
		if (findHeaderProfiles(rows).length === 0) {
			const headerIndex = rows.findIndex((row) =>
				row.some((cell) => isCableLabelHeader(normalizeHeader(cell)))
			);
			if (headerIndex >= 0) {
				const columns = rows[headerIndex].flatMap((cell, index) =>
					isCableLabelHeader(normalizeHeader(cell)) ? [index] : []
				);
				const cablePositionCount = rows
					.slice(headerIndex + 1)
					.reduce(
						(count, row) =>
							count +
							columns.filter(
								(index) => normalize(row[index]) && !isCableLabelHeader(normalizeHeader(row[index]))
							).length,
						0
					);
				skippedSheets.push({ sheetName, cablePositionCount });
			}
			continue;
		}
		const sheetCables = new Map<string, ParsedTaskCable>();
		parseTaskCableSheetRows(rows, sheetCables, Xlsx.utils.decode_range(sheet["!ref"] ?? "A1").s.r);
		for (const item of sheetCables.values()) addParsedTaskCable(unique, { ...item, sheetName });
	}

	if (unique.size === 0)
		throw new Error(
			`В "${fileName}" не найдены кабельные нитки.${skippedSheets.length ? ` Пропущены листы без журнала, номера или направления: ${skippedSheets.map((sheet) => sheet.sheetName).join(", ")}.` : ""}`
		);

	return { parsed: [...unique.values()], skippedSheets };
}

export function parseTaskCableRows(fileName: string, buffer: Buffer): ParsedTaskCable[] {
	return parseTaskCableWorkbook(fileName, buffer).parsed;
}

type TaskBaseCable = Pick<
	typeof cables.$inferSelect,
	| "id"
	| "externalKey"
	| "cableLabel"
	| "cableMarking"
	| "cableJournal"
	| "cableNumber"
	| "fromRoom"
	| "toRoom"
>;

export function matchParsedTaskCables(
	parsed: ParsedTaskCable[],
	baseCables: TaskBaseCable[],
	reviewDocument = false
) {
	const cablesByKey = new Map<string, TaskBaseCable[]>();
	const cablesByLabel = new Map<string, TaskBaseCable[]>();
	const cablesByNumber = new Map<string, TaskBaseCable[]>();

	for (const cable of baseCables) {
		const number = normalizeCableIdentityPart(cable.cableNumber);
		if (number) {
			const items = cablesByNumber.get(number) ?? [];
			items.push(cable);
			cablesByNumber.set(number, items);
		}
		for (const key of new Set([cable.externalKey, getCableExternalKey(cable)])) {
			const items = cablesByKey.get(key) ?? [];
			items.push(cable);
			cablesByKey.set(key, items);
		}
		for (const label of new Set(
			[cable.cableMarking, cable.cableLabel].map(normalizeCableIdentityPart).filter(Boolean)
		)) {
			const items = cablesByLabel.get(label) ?? [];
			items.push(cable);
			cablesByLabel.set(label, items);
		}
	}

	const matched: Array<{ parsed: ParsedTaskCable; cableId: string }> = [];
	const missing: string[] = [];
	const ambiguous: string[] = [];
	const documentReview: Array<{ rowIndex: number; suggestedLabel: string | null }> | undefined =
		reviewDocument ? [] : undefined;
	const rowErrors: DocumentRowError[] = [];
	const seenStrict = new Set<string>();
	const warnings: Array<{
		rowIndex: number;
		sheetName?: string;
		cableId: string;
		cableLabel: string;
		cableJournal: string;
		cableNumber: string;
		differences: Array<{ field: string; source: string; matched: string }>;
	}> = [];

	for (const [sourceIndex, parsedCable] of parsed.entries()) {
		if (parsedCable.markIssue) {
			rowErrors.push({
				rowIndex: parsedCable.unlocatedMark ? null : parsedCable.rowIndex,
				sheetName: parsedCable.sheetName,
				reason: parsedCable.markIssue,
				kind: "mark",
			});
			if (parsedCable.unlocatedMark) continue;
		}
		const exact = cablesByKey.get(getCableExternalKey(parsedCable)) ?? [];
		const labelMatches = cablesByLabel.get(normalizeCableIdentityPart(parsedCable.cableLabel)) ?? [];
		const strict = reviewDocument || parsedCable.mounted !== undefined;
		const number = normalizeCableIdentityPart(parsedCable.cableNumber);
		const numericMatches = cablesByNumber.get(number) ?? [];
		const journal = normalizeCableIdentityPart(parsedCable.cableJournal);
		const label = normalizeCableIdentityPart(parsedCable.cableLabel);
		const candidates = strict
			? (label ? labelMatches : numericMatches).filter(
					(cable) =>
						(!number || normalizeCableIdentityPart(cable.cableNumber) === number) &&
						(!journal || normalizeCableIdentityPart(cable.cableJournal) === journal)
				)
			: exact.length
				? exact
				: labelMatches;
		if (
			strict &&
			(parsedCable.identityAmbiguous || candidates.length !== 1 || seenStrict.has(candidates[0]!.id))
		) {
			const duplicate = !parsedCable.identityAmbiguous && candidates.length === 1;
			const isAmbiguous = parsedCable.identityAmbiguous || candidates.length > 1 || duplicate;
			const reason = parsedCable.identityAmbiguous
				? "В строке найдено несколько идентификаторов"
				: duplicate
					? "Повтор кабеля"
					: candidates.length > 1
						? "Неоднозначный ККС или номер"
						: !label && !number
							? "ККС и номер не распознаны"
							: labelMatches.length && numericMatches.length
								? "ККС и номер относятся к разным кабелям"
								: "ККС или номер не совпадает с базой";
			rowErrors.push({
				rowIndex: parsedCable.rowIndex,
				sheetName: parsedCable.sheetName,
				reason,
				kind: "identity",
			});
			(isAmbiguous ? ambiguous : missing).push(parsedCable.cableLabel || parsedCable.cableNumber || reason);
			if (documentReview) {
				const shortened = parsedCable.cableLabel.startsWith("1") ? parsedCable.cableLabel.slice(1) : "";
				const suggestion =
					!isAmbiguous && shortened && cablesByLabel.get(normalizeCableIdentityPart(shortened))?.length === 1
						? shortened
						: null;
				documentReview.push({ rowIndex: sourceIndex + 1, suggestedLabel: suggestion });
			}
			continue;
		}
		if (strict) seenStrict.add(candidates[0]!.id);
		const roomMatches = candidates.filter((cable) =>
			(["fromRoom", "toRoom"] as const).every(
				(field) =>
					!parsedCable[field] ||
					normalizeCableIdentityPart(parsedCable[field]) === normalizeCableIdentityPart(cable[field])
			)
		);
		const narrowed = roomMatches.length ? roomMatches : candidates;
		const match = narrowed.length === 1 ? narrowed[0] : null;

		if (match) {
			matched.push({ parsed: parsedCable, cableId: match.id });
			const fields = {
				cableJournal: "Журнал",
				cableNumber: "Номер нитки",
				fromRoom: "Откуда",
				toRoom: "Куда",
			};
			const differences = (Object.keys(fields) as Array<keyof typeof fields>).flatMap((field) =>
				parsedCable[field] &&
				match[field] &&
				normalizeCableIdentityPart(parsedCable[field]) !== normalizeCableIdentityPart(match[field])
					? [{ field: fields[field], source: parsedCable[field], matched: match[field] }]
					: []
			);
			if (
				parsedCable.cableLabel &&
				![match.cableMarking, match.cableLabel].some(
					(label) => normalizeCableIdentityPart(label) === normalizeCableIdentityPart(parsedCable.cableLabel)
				)
			) {
				differences.push({
					field: "Маркировка",
					source: parsedCable.cableLabel,
					matched: match.cableMarking || match.cableLabel,
				});
			}
			if (differences.length)
				warnings.push({
					rowIndex: parsedCable.rowIndex,
					sheetName: parsedCable.sheetName,
					cableId: match.id,
					cableLabel: match.cableLabel,
					cableJournal: match.cableJournal,
					cableNumber: match.cableNumber,
					differences,
				});
		} else {
			const isAmbiguous = candidates.length > 1;
			(isAmbiguous ? ambiguous : missing).push(
				parsedCable.cableLabel || parsedCable.cableJournal || parsedCable.cableNumber
			);
		}
	}

	return { matched, missing, ambiguous, warnings, documentReview, rowErrors, baseCount: baseCables.length };
}

async function analyzeParsedTaskCables(parsed: ParsedTaskCable[], reviewDocument = false) {
	await ensureCanonicalCableBase();
	const baseCables = await getDb()
		.select({
			id: cables.id,
			externalKey: cables.externalKey,
			cableLabel: cables.cableLabel,
			cableMarking: cables.cableMarking,
			cableJournal: cables.cableJournal,
			cableNumber: cables.cableNumber,
			fromRoom: cables.fromRoom,
			toRoom: cables.toRoom,
		})
		.from(cables);
	return matchParsedTaskCables(parsed, baseCables, reviewDocument);
}

export function createImportableTaskMatches(matched: Array<{ parsed: ParsedTaskCable; cableId: string }>) {
	const matchesByCableId = new Map<string, { parsed: ParsedTaskCable; cableId: string }>();

	for (const match of matched) {
		if (!matchesByCableId.has(match.cableId)) {
			matchesByCableId.set(match.cableId, match);
		}
	}

	return {
		matches: [...matchesByCableId.values()],
		duplicateCount: matched.length - matchesByCableId.size,
	};
}

function getTaskUploadStages(
	session: AuthSession,
	scan: boolean,
	parsed: ParsedTaskCable[]
): PriorityListKanbanStatus[] {
	return scan || parsed.some((row) => row.mounted !== undefined)
		? getTaskDocumentImportStages(session)
		: getAllowedImportStages(session);
}

async function readTaskListUpload(formData: FormData, session: AuthSession) {
	const file = formData.get("file");
	if (file instanceof File && isTaskDocument(file)) {
		if (!getTaskDocumentImportStages(session).length)
			throw new Error("Для вашего подразделения загрузка PDF/сканов не разрешена.");
		const { fileType } = await validateTaskDocument(file);
		const input = formData.get("reviewedRows");
		if (typeof input !== "string" || input.length > 4_000_000)
			throw new Error("Сначала распознайте и проверьте строки документа.");
		const rawRows: unknown = JSON.parse(input);
		if (!Array.isArray(rawRows) || rawRows.length === 0 || rawRows.length > 5000)
			throw new Error("Подтвердите от 1 до 5000 строк документа.");
		const reviewedRows = documentCableRowsSchema.parse(rawRows);
		const parsed: ParsedTaskCable[] = reviewedRows.map((row, index) => ({
			rowIndex: row.sourceRow ?? index + 1,
			sheetName: `Страница ${row.page}`,
			cableLabel: row.cableLabel,
			cableNumber: row.cableNumber,
			cableJournal: "",
			fromRoom: row.fromRoom,
			toRoom: row.toRoom,
			progress: null,
			mounted: row.completed && !row.markIssue,
			markIssue: row.markIssue,
			unlocatedMark: Boolean(row.markIssue && !row.sourceRow && !row.cableLabel && !row.cableNumber),
			identityAmbiguous: row.identityAmbiguous,
		}));
		return {
			file,
			fileType,
			buffer: Buffer.from(await file.arrayBuffer()),
			parsed,
			reviewedRows,
			skippedSheets: [] as Array<{ sheetName: string; cablePositionCount: number }>,
			scan: true as const,
		};
	}
	const upload = await ensureUploadFile(formData);
	const { parsed, skippedSheets } = parseTaskCableWorkbook(upload.file.name, upload.buffer);
	return { ...upload, parsed, skippedSheets, reviewedRows: null, scan: false as const };
}

export async function analyzeCableTaskListFromFormData(formData: FormData, session: AuthSession) {
	const { file, parsed, skippedSheets, scan } = await readTaskListUpload(formData, session);
	const stages = getTaskUploadStages(session, scan, parsed);
	const result = await analyzeParsedTaskCables(parsed, scan);
	const importable = createImportableTaskMatches(result.matched);

	return {
		fileName: file.name,
		totalCount: parsed.filter((row) => !row.unlocatedMark).length,
		matchedCount: importable.matches.length,
		missing: result.missing.slice(0, 100),
		ambiguous: [
			...result.ambiguous,
			...Array.from({ length: importable.duplicateCount }, () => "Дубль найденного кабеля"),
		].slice(0, 100),
		documentReview: result.documentReview ?? [],
		rowErrors: result.rowErrors,
		baseCount: result.baseCount,
		warnings: result.warnings,
		skippedSheets,
		allowedStages: stages,
	};
}

async function addDepartmentNotifications(
	department: UserDepartment | null,
	listId: string,
	type: string,
	message: string,
	dedupePrefix: string,
	excludeUserId?: string,
	remarkId?: string
) {
	if (!department) return;

	const db = getDb();
	const recipients = await db
		.select({ id: users.id })
		.from(users)
		.where(and(eq(users.department, department), eq(users.status, "active")));
	const values = recipients
		.filter((recipient) => recipient.id !== excludeUserId)
		.map((recipient) => ({
			userId: recipient.id,
			listId,
			remarkId,
			type,
			message,
			dedupeKey: `${dedupePrefix}:${recipient.id}`,
		}));

	if (values.length > 0) await db.insert(notifications).values(values).onConflictDoNothing();
}

async function addTaskEvent(
	listId: string,
	eventType: string,
	message: string,
	actorUserId: string,
	payload: Record<string, unknown> = {}
) {
	const db = getDb();
	const [event] = await db
		.insert(taskEvents)
		.values({ listId, eventType, message, actorUserId, payload })
		.returning({ id: taskEvents.id });

	return event;
}

type TaskImportTransaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

export async function insertTaskImportComment(
	tx: TaskImportTransaction,
	listId: string,
	userId: string,
	content: string
) {
	if (!content) return;
	const [existing] = await tx
		.select({ id: taskComments.id })
		.from(taskComments)
		.where(
			and(
				eq(taskComments.listId, listId),
				eq(taskComments.createdByUserId, userId),
				eq(taskComments.content, content)
			)
		)
		.limit(1);
	if (!existing) await tx.insert(taskComments).values({ listId, createdByUserId: userId, content });
}

export async function importCableTaskListFromFormData(formData: FormData, session: AuthSession) {
	const { file, fileType, buffer, parsed, scan, reviewedRows } = await readTaskListUpload(formData, session);
	const stage = String(formData.get("stage") ?? "formed") as PriorityListKanbanStatus;
	const comment = readImportComment(formData);
	const title = normalize(formData.get("title")) || file.name;
	const priority = normalize(formData.get("priority")) || "normal";
	const deadline = normalize(formData.get("deadline")) || null;
	if (!["high", "normal", "low"].includes(priority)) throw new Error("Неизвестный приоритет списка.");
	if (title.length > 240) throw new Error("Название списка не должно быть длиннее 240 символов.");

	if (!getTaskUploadStages(session, scan, parsed).includes(stage)) {
		throw new Error("У вашей роли нет права добавить список в выбранный этап.");
	}

	const result = await analyzeParsedTaskCables(parsed, scan);
	const importable = createImportableTaskMatches(result.matched);
	const ambiguousCount = result.ambiguous.length + importable.duplicateCount;

	if (importable.matches.length === 0)
		throw new Error("Ни одна позиция списка не найдена в генеральной кабельной базе.");

	const checksum = createHash("sha256")
		.update(buffer)
		.update(scan ? stage : "")
		.digest("hex");
	const db = getDb();
	const [existing] = await db
		.select({ id: priorityRoomLists.id })
		.from(priorityRoomLists)
		.where(eq(priorityRoomLists.sourceChecksum, checksum))
		.limit(1);

	if (!scan) await archiveUpload(file, session.id, "kanban-list");
	if (existing) {
		if (scan) {
			formData.set("listId", existing.id);
			await addTaskAttachment(formData, session, { checksum, stage, comment });
		} else if (comment) {
			await db.transaction(async (tx) => {
				const [target] = await tx
					.select({ status: priorityRoomLists.status })
					.from(priorityRoomLists)
					.where(eq(priorityRoomLists.id, existing.id))
					.for("update");
				if (target?.status !== stage)
					throw new Error("Выберите текущий столбец карточки исходного файла для сохранения комментария.");
				await insertTaskImportComment(tx, existing.id, session.id, comment);
			});
		}
		return {
			id: existing.id,
			reused: true,
			matchedCount: importable.matches.length,
			missingCount: result.missing.length,
			ambiguousCount,
		};
	}

	const attachment = scan ? await archiveTaskDocument(file, session) : null;
	const now = new Date();
	const recipientDepartment = stageRecipient[stage];
	let reused = false;
	const [list] = await db.transaction(async (tx) => {
		if (scan) {
			await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${checksum}))`);
			const [same] = await tx
				.select({ id: priorityRoomLists.id })
				.from(priorityRoomLists)
				.where(eq(priorityRoomLists.sourceChecksum, checksum));
			if (same) {
				reused = true;
				return [same];
			}
		}
		const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(priorityRoomLists);
		const taskCode = String(count + 1);
		const [created] = await tx
			.insert(priorityRoomLists)
			.values({
				authorName: session.login,
				fileName: file.name,
				fileType,
				title,
				priority,
				taskCode,
				deadline,
				roomCount: importable.matches.length,
				sourceChecksum: checksum,
				senderDepartment: session.department,
				recipientDepartment,
				status: stage,
				responsibleUserId:
					stage === "in_progress" && (scan || session.department === "skm") ? session.id : null,
				acceptedAt: stage === "in_progress" && (scan || session.department === "skm") ? now : null,
				statusUpdatedByUserId: session.id,
				statusUpdatedAt: now,
				importedByUserId: session.id,
				createdAt: now,
				updatedAt: now,
			})
			.returning({ id: priorityRoomLists.id });

		if (attachment) {
			await linkTaskDocument(tx, created.id, attachment);
			await tx.insert(taskEvents).values({
				listId: created.id,
				actorUserId: session.id,
				eventType: "attachment_added",
				message: `${session.login} прикрепил исходный документ «${file.name}».`,
				payload: { uploadId: attachment.uploadId, fileName: attachment.fileName },
			});
		}
		if (reviewedRows || parsed.some((row) => row.mounted !== undefined))
			await tx.insert(taskEvents).values({
				listId: created.id,
				actorUserId: session.id,
				eventType: "document_reviewed",
				message: `${session.login} проверил распознанные строки (${parsed.length}). Выполнены отмеченные при проверке позиции.`,
				payload: { recognized: importable.matches.length, rowErrors: result.rowErrors },
			});

		for (let start = 0; start < importable.matches.length; start += 500) {
			await tx.insert(cableListItems).values(
				importable.matches.slice(start, start + 500).map(({ parsed: item, cableId }) => ({
					listId: created.id,
					cableId,
					sourceRowIndex: item.rowIndex,
					importedProgress: item.progress,
					...(item.mounted ? { isCompleted: true, completedAt: now, completedByUserId: session.id } : {}),
					createdAt: now,
				}))
			);
		}

		const progressUpdates = importable.matches.filter((match) => match.parsed.progress !== null);
		for (let start = 0; start < progressUpdates.length; start += 500) {
			const batch = progressUpdates.slice(start, start + 500);
			await tx.execute(sql`
				update cables as cable set progress = patch.progress,
					progress_updated_by_user_id = ${session.id}::uuid,
					progress_updated_at = ${now.toISOString()}::timestamptz, updated_at = ${now.toISOString()}::timestamptz
				from (values ${sql.join(
					batch.map(({ parsed: item, cableId }) => sql`(${cableId}::uuid, ${item.progress}::integer)`),
					sql`, `
				)}) as patch(id, progress)
				where cable.id = patch.id
			`);
		}

		await tx.insert(taskEvents).values({
			listId: created.id,
			eventType: "created",
			message: `${session.login} создал список и передал его: ${stageTitles[stage]}.`,
			actorUserId: session.id,
			payload: { toStatus: stage },
			createdAt: now,
		});

		await insertTaskImportComment(tx, created.id, session.id, comment);

		return [created];
	});

	if (scan && reused) {
		formData.set("listId", list.id);
		await addTaskAttachment(formData, session, { checksum, stage, comment });
	}
	await addDepartmentNotifications(
		recipientDepartment,
		list.id,
		"task_assigned",
		`Вам назначен список «${file.name}».`,
		`task-created:${list.id}`,
		session.id
	);

	return {
		id: list.id,
		reused,
		matchedCount: importable.matches.length,
		missingCount: result.missing.length,
		ambiguousCount,
	};
}

function canTransition(
	input: TransitionKanbanTaskInput,
	session: AuthSession,
	current: PriorityListKanbanStatus
) {
	if (session.role === "super-admin") return true;
	if (input.action === "accept") return session.department === "skm" && current === "formed";
	if (input.action === "complete") return session.department === "skm" && current === "in_progress";
	if (input.action === "confirm" || input.action === "return") {
		return (session.department === "tai" || session.department === "curator") && current === "curator_review";
	}
	return (
		input.action === "move" &&
		input.status === "done" &&
		session.department === "commissioning" &&
		current === "adjustment" &&
		(!input.recipientDepartment || input.recipientDepartment === stageRecipient.done)
	);
}

function transitionTarget(input: TransitionKanbanTaskInput, current: PriorityListKanbanStatus) {
	if (input.action === "accept") return { status: "in_progress" as const, department: "skm" as const };
	if (input.action === "complete") return { status: "curator_review" as const, department: "tai" as const };
	if (input.action === "confirm")
		return { status: "adjustment" as const, department: "commissioning" as const };
	if (input.action === "return")
		return { status: "in_progress" as const, department: input.recipientDepartment ?? "skm" };
	return {
		status: input.status ?? current,
		department: input.recipientDepartment ?? stageRecipient[input.status ?? current],
	};
}

export async function transitionKanbanTask(input: TransitionKanbanTaskInput, session: AuthSession) {
	const db = getDb();
	const [list] = await db
		.select({
			id: priorityRoomLists.id,
			fileName: priorityRoomLists.fileName,
			status: priorityRoomLists.status,
			responsibleUserId: priorityRoomLists.responsibleUserId,
		})
		.from(priorityRoomLists)
		.where(eq(priorityRoomLists.id, input.listId))
		.limit(1);
	if (!list) throw new Error("Карточка Kanban не найдена.");
	if (!canTransition(input, session, list.status)) throw new Error("Этот переход недоступен вашей роли.");
	if (
		input.action === "complete" &&
		session.role !== "super-admin" &&
		list.responsibleUserId !== session.id
	) {
		throw new Error("Отметить выполненной может только назначенный исполнитель.");
	}

	const target = transitionTarget(input, list.status);
	if (target.status === list.status && input.action === "move") return { id: list.id, status: list.status };
	const now = new Date();
	const updateValues = {
		status: target.status,
		recipientDepartment: target.department,
		statusUpdatedByUserId: session.id,
		statusUpdatedAt: now,
		updatedAt: now,
		...(input.action === "accept" ? { responsibleUserId: session.id, acceptedAt: now } : {}),
		...(input.action === "complete" ? { completedAt: now } : {}),
		...(input.action === "confirm" ? { verifiedAt: now } : {}),
	};
	const { updated, event } = await db.transaction(async (tx) => {
		if (input.action === "complete") {
			const [locked] = await tx
				.select()
				.from(priorityRoomLists)
				.where(eq(priorityRoomLists.id, list.id))
				.for("update");
			if (!locked || locked.status !== list.status || locked.responsibleUserId !== list.responsibleUserId) {
				throw new Error("Карточка уже изменена. Обновите доску и повторите действие.");
			}
			const items = await tx.select().from(cableListItems).where(eq(cableListItems.listId, list.id));
			const mounted = items.filter((item) => item.isCompleted);
			if (!mounted.length) throw new Error("Отметьте хотя бы один смонтированный кабель.");
			if (mounted.length < items.length) {
				const [{ childCount }] = await tx
					.select({ childCount: sql<number>`count(*)::int` })
					.from(priorityRoomLists)
					.where(eq(priorityRoomLists.parentListId, list.id));
				const [child] = await tx
					.insert(priorityRoomLists)
					.values({
						parentListId: list.id,
						taskCode: `${locked.taskCode || locked.id.slice(0, 8)}.${childCount + 2}`,
						snapshotId: locked.snapshotId,
						title: locked.title,
						authorName: session.login,
						fileName: locked.fileName,
						fileType: locked.fileType,
						priority: locked.priority,
						deadline: locked.deadline,
						roomCount: mounted.length,
						status: "curator_review",
						senderDepartment: "skm",
						recipientDepartment: "tai",
						importedByUserId: session.id,
						responsibleUserId: locked.responsibleUserId,
						statusUpdatedByUserId: session.id,
						statusUpdatedAt: now,
						completedAt: now,
					})
					.returning({ id: priorityRoomLists.id, status: priorityRoomLists.status });
				for (let start = 0; start < mounted.length; start += 500) {
					await tx
						.update(cableListItems)
						.set({ listId: child.id })
						.where(
							inArray(
								cableListItems.id,
								mounted.slice(start, start + 500).map((item) => item.id)
							)
						);
				}
				await tx
					.update(priorityRoomLists)
					.set({ roomCount: items.length - mounted.length, updatedAt: now })
					.where(eq(priorityRoomLists.id, list.id));
				const [event] = await tx
					.insert(taskEvents)
					.values([
						{
							listId: child.id,
							eventType: "mounted_handoff",
							message: `${session.login} передал ${mounted.length} смонтированных кабелей куратору.`,
							actorUserId: session.id,
							payload: { parentId: list.id },
						},
						{
							listId: list.id,
							eventType: "mounted_handoff",
							message: `${session.login} передал смонтированную часть куратору.`,
							actorUserId: session.id,
							payload: { childId: child.id },
						},
					])
					.returning({ id: taskEvents.id });
				return { updated: child, event };
			}
		}
		const [updated] = await tx
			.update(priorityRoomLists)
			.set(updateValues)
			.where(and(eq(priorityRoomLists.id, list.id), eq(priorityRoomLists.status, list.status)))
			.returning({ id: priorityRoomLists.id, status: priorityRoomLists.status });
		if (!updated) throw new Error("Карточка уже изменена. Обновите доску и повторите действие.");
		if (input.action === "confirm") {
			const mounted = await tx
				.select({ cableId: cableListItems.cableId })
				.from(cableListItems)
				.where(and(eq(cableListItems.listId, list.id), eq(cableListItems.isCompleted, true)));
			await markAcceptedCables(
				tx,
				mounted.map((item) => item.cableId),
				session.id,
				now
			);
		}
		const [event] = await tx
			.insert(taskEvents)
			.values({
				listId: list.id,
				eventType: input.action,
				message: `${session.login}: ${stageTitles[list.status]} → ${stageTitles[target.status]}.`,
				actorUserId: session.id,
				payload: { fromStatus: list.status, toStatus: target.status, action: input.action },
			})
			.returning({ id: taskEvents.id });
		return { updated, event };
	});
	await addDepartmentNotifications(
		target.department,
		updated.id,
		"task_status_changed",
		`Список «${list.fileName}» переведён в этап «${stageTitles[target.status]}».`,
		`task-event:${event?.id ?? `${list.id}:${target.status}`}`,
		session.id
	);
	if (input.action === "complete") {
		await addDepartmentNotifications(
			"curator",
			updated.id,
			"task_status_changed",
			`Смонтированные кабели списка «${list.fileName}» ждут проверки.`,
			`mounted:${event?.id ?? updated.id}`,
			session.id
		);
	}
	return updated;
}

type TaskTransaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

async function markAcceptedCables(tx: TaskTransaction, ids: string[], userId: string, now: Date) {
	const ordered = [...new Set(ids)].sort();
	for (let start = 0; start < ordered.length; start += 500) {
		await tx
			.update(cables)
			.set({ progress: 100, progressUpdatedByUserId: userId, progressUpdatedAt: now, updatedAt: now })
			.where(inArray(cables.id, ordered.slice(start, start + 500)));
	}
}

export async function updateTaskItemCompletion(input: UpdateTaskItemCompletionInput, session: AuthSession) {
	return getDb().transaction(async (db) => {
		const [list] = await db
			.select({ status: priorityRoomLists.status, responsibleUserId: priorityRoomLists.responsibleUserId })
			.from(priorityRoomLists)
			.where(eq(priorityRoomLists.id, input.listId))
			.for("update");
		if (!list) throw new Error("Карточка Kanban не найдена.");
		if (
			session.role !== "super-admin" &&
			(list.status !== "in_progress" || session.department !== "skm" || list.responsibleUserId !== session.id)
		) {
			throw new Error("Изменять позиции может только назначенный исполнитель СКМ.");
		}
		const now = new Date();
		const [updated] = await db
			.update(cableListItems)
			.set({
				isCompleted: input.isCompleted,
				completedAt: input.isCompleted ? now : null,
				completedByUserId: input.isCompleted ? session.id : null,
			})
			.where(and(eq(cableListItems.listId, input.listId), eq(cableListItems.cableId, input.cableId)))
			.returning({ id: cableListItems.id });
		if (!updated) throw new Error("Позиция не входит в этот список.");
		await db.insert(taskEvents).values({
			listId: input.listId,
			eventType: "item_completion",
			actorUserId: session.id,
			message: `${session.login} ${input.isCompleted ? "отметил выполненной" : "снял выполнение с"} позиции.`,
			payload: { cableId: input.cableId, isCompleted: input.isCompleted },
		});
		return updated;
	});
}

export async function splitKanbanTask(input: SplitKanbanTaskInput, session: AuthSession) {
	const db = getDb();
	const [list] = await db
		.select()
		.from(priorityRoomLists)
		.where(eq(priorityRoomLists.id, input.listId))
		.limit(1);
	if (!list) throw new Error("Карточка Kanban не найдена.");
	if (
		session.role !== "super-admin" &&
		(list.status !== "curator_review" || !(session.department === "tai" || session.department === "curator"))
	) {
		throw new Error("Разделять список может только цех или куратор на этапе проверки.");
	}
	const items = await db.select().from(cableListItems).where(eq(cableListItems.listId, list.id));
	const rejected = [...new Set(input.rejectedCableIds)];
	if (!rejected.every((cableId) => items.some((item) => item.cableId === cableId))) {
		throw new Error("В список разделения попала позиция из другой карточки.");
	}
	const accepted = items.filter((item) => !rejected.includes(item.cableId));
	if (accepted.length === 0 || rejected.length === 0) {
		throw new Error("Для разделения должны остаться и принятые, и возвращённые позиции.");
	}
	const now = new Date();
	const [child] = await db.transaction(async (tx) => {
		const [locked] = await tx
			.select({ status: priorityRoomLists.status })
			.from(priorityRoomLists)
			.where(eq(priorityRoomLists.id, list.id))
			.for("update");
		if (locked?.status !== list.status) throw new Error("Карточка уже изменена.");
		await markAcceptedCables(
			tx,
			accepted.filter((item) => item.isCompleted).map((item) => item.cableId),
			session.id,
			now
		);
		const [{ childCount }] = await tx
			.select({ childCount: sql<number>`count(*)::int` })
			.from(priorityRoomLists)
			.where(eq(priorityRoomLists.parentListId, list.id));
		const taskCode = `${list.taskCode || list.id.slice(0, 8)}.${childCount + 2}`;
		const [created] = await tx
			.insert(priorityRoomLists)
			.values({
				authorName: list.authorName,
				fileName: list.fileName,
				fileType: list.fileType,
				title: list.title,
				priority: list.priority,
				taskCode,
				parentListId: list.id,
				deadline: list.deadline,
				roomCount: accepted.length,
				senderDepartment: list.senderDepartment,
				recipientDepartment: "commissioning",
				status: "adjustment",
				statusUpdatedByUserId: session.id,
				statusUpdatedAt: now,
				importedByUserId: list.importedByUserId,
				createdAt: now,
				updatedAt: now,
			})
			.returning({ id: priorityRoomLists.id });
		await tx.insert(cableListItems).values(
			accepted.map((item) => ({
				listId: created.id,
				cableId: item.cableId,
				sourceRowIndex: item.sourceRowIndex,
				importedProgress: item.importedProgress,
				isCompleted: item.isCompleted,
				completedAt: item.completedAt,
				completedByUserId: item.completedByUserId,
				createdAt: now,
			}))
		);
		await tx.delete(cableListItems).where(
			and(
				eq(cableListItems.listId, list.id),
				inArray(
					cableListItems.cableId,
					accepted.map((item) => item.cableId)
				)
			)
		);
		await tx
			.update(cableListItems)
			.set({ isCompleted: false, completedAt: null, completedByUserId: null })
			.where(and(eq(cableListItems.listId, list.id), inArray(cableListItems.cableId, rejected)));
		await tx
			.update(priorityRoomLists)
			.set({
				roomCount: rejected.length,
				status: "in_progress",
				recipientDepartment: "skm",
				statusUpdatedByUserId: session.id,
				statusUpdatedAt: now,
				updatedAt: now,
			})
			.where(eq(priorityRoomLists.id, list.id));
		await tx.insert(taskEvents).values([
			{
				listId: list.id,
				eventType: "split",
				message: `${session.login} вернул ${rejected.length} позиций на доработку и создал дочернюю часть.`,
				actorUserId: session.id,
				payload: { childListId: created.id, rejectedCableIds: rejected },
				createdAt: now,
			},
			{
				listId: created.id,
				eventType: "split_created",
				message: `${session.login} принял ${accepted.length} позиций из карточки ${list.taskCode || list.id.slice(0, 8)}.`,
				actorUserId: session.id,
				payload: { parentListId: list.id, acceptedCableIds: accepted.map((item) => item.cableId) },
				createdAt: now,
			},
		]);
		return [created];
	});
	if (input.remark) {
		await createKanbanRemark(
			{
				listId: list.id,
				cableIds: rejected,
				content: input.remark,
				assignedDepartment: "skm",
			},
			session
		);
	}
	await addDepartmentNotifications(
		"commissioning",
		child.id,
		"task_partially_accepted",
		"Вам передана принятая часть списка.",
		`task-split:${child.id}`,
		session.id
	);
	return child;
}

export async function revertKanbanTaskEvent(input: RevertKanbanTaskEventInput, session: AuthSession) {
	if (session.role !== "super-admin") throw new Error("Отменять действия может только администратор.");
	const db = getDb();
	const [event] = await db
		.select()
		.from(taskEvents)
		.where(and(eq(taskEvents.id, input.eventId), eq(taskEvents.listId, input.listId)))
		.limit(1);
	if (!event || event.revertedAt) throw new Error("Действие недоступно для отмены.");
	const payload = event.payload as {
		fromStatus?: PriorityListKanbanStatus;
		toStatus?: PriorityListKanbanStatus;
	};
	if (!payload.fromStatus || !payload.toStatus) throw new Error("Можно отменить только переход карточки.");
	const [list] = await db
		.select()
		.from(priorityRoomLists)
		.where(eq(priorityRoomLists.id, input.listId))
		.limit(1);
	if (!list || list.status !== payload.toStatus) {
		throw new Error("Переход уже перекрыт последующим действием и не может быть отменён точечно.");
	}
	const now = new Date();
	await db.transaction(async (tx) => {
		await tx
			.update(priorityRoomLists)
			.set({
				status: payload.fromStatus!,
				recipientDepartment: stageRecipient[payload.fromStatus!],
				statusUpdatedByUserId: session.id,
				statusUpdatedAt: now,
				updatedAt: now,
			})
			.where(eq(priorityRoomLists.id, input.listId));
		await tx
			.update(taskEvents)
			.set({ revertedAt: now, revertedByUserId: session.id })
			.where(eq(taskEvents.id, event.id));
		await tx.insert(taskEvents).values({
			listId: input.listId,
			eventType: "revert",
			message: `${session.login} отменил действие: ${event.message}`,
			actorUserId: session.id,
			payload: { revertedEventId: event.id, fromStatus: payload.toStatus, toStatus: payload.fromStatus },
			createdAt: now,
		});
	});
	return { id: input.listId, status: payload.fromStatus };
}

export async function createTaskComment(input: CreateTaskCommentInput, session: AuthSession) {
	const db = getDb();
	const [comment] = await db
		.insert(taskComments)
		.values({ listId: input.listId, content: input.content, createdByUserId: session.id })
		.returning({ id: taskComments.id, createdAt: taskComments.createdAt });
	if (!comment) throw new Error("Не удалось сохранить комментарий.");
	await addTaskEvent(input.listId, "comment", `${session.login} добавил комментарий.`, session.id);
	return comment;
}

export async function createKanbanRemark(input: CreateKanbanRemarkInput, session: AuthSession) {
	const db = getDb();
	const [list] = await db
		.select({ status: priorityRoomLists.status })
		.from(priorityRoomLists)
		.where(eq(priorityRoomLists.id, input.listId))
		.limit(1);
	if (!list) throw new Error("Карточка Kanban не найдена.");

	const selectedCableIds = input.applyToAll
		? (
				await db
					.select({ cableId: cableListItems.cableId })
					.from(cableListItems)
					.where(eq(cableListItems.listId, input.listId))
			).map((item) => item.cableId)
		: [...new Set(input.cableIds ?? (input.cableId ? [input.cableId] : []))];
	if (selectedCableIds.length > 0) {
		const validItems = await db
			.select({ cableId: cableListItems.cableId })
			.from(cableListItems)
			.where(and(eq(cableListItems.listId, input.listId), inArray(cableListItems.cableId, selectedCableIds)));
		if (validItems.length !== selectedCableIds.length)
			throw new Error("Выбранная позиция не входит в этот список.");
	}

	if (input.assignedUserId) {
		const [recipient] = await db
			.select({ department: users.department, status: users.status })
			.from(users)
			.where(eq(users.id, input.assignedUserId))
			.limit(1);
		if (!recipient || recipient.status !== "active") throw new Error("Получатель замечания недоступен.");
		if (input.assignedDepartment && recipient.department !== input.assignedDepartment) {
			throw new Error("Получатель не относится к выбранному подразделению.");
		}
	}
	const remark = await db.transaction(async (tx) => {
		const [created] = await tx
			.insert(remarks)
			.values({
				targetType: selectedCableIds.length > 0 ? "cable" : "priority_list",
				targetId: selectedCableIds[0] ?? input.listId,
				listId: input.listId,
				content: input.content,
				comment: input.comment || null,
				stage: list.status,
				assignedDepartment: input.assignedDepartment,
				assignedUserId: input.assignedUserId,
				createdByUserId: session.id,
			})
			.returning({ id: remarks.id });
		if (!created) throw new Error("Не удалось создать замечание.");
		if (selectedCableIds.length > 0) {
			await tx
				.insert(remarkCableItems)
				.values(selectedCableIds.map((cableId) => ({ remarkId: created.id, cableId })))
				.onConflictDoNothing();
		}
		return created;
	});

	const event = await addTaskEvent(
		input.listId,
		"remark",
		`${session.login} создал замечание${selectedCableIds.length ? ` для ${selectedCableIds.length} позиций` : ""}.`,
		session.id,
		{ remarkId: remark.id, cableIds: selectedCableIds }
	);
	if (input.assignedUserId) {
		await db
			.insert(notifications)
			.values({
				userId: input.assignedUserId,
				listId: input.listId,
				remarkId: remark.id,
				type: "remark_assigned",
				message: "Вам адресовано замечание по списку кабелей.",
				dedupeKey: `remark:${remark.id}:${input.assignedUserId}`,
			})
			.onConflictDoNothing();
	}
	await addDepartmentNotifications(
		input.assignedDepartment ?? null,
		input.listId,
		"remark_assigned",
		"Вашему подразделению адресовано замечание по списку кабелей.",
		`remark-event:${event?.id ?? remark.id}`,
		session.id,
		remark.id
	);
	return remark;
}

export async function seedKanbanDemo(session: AuthSession) {
	if (session.role !== "super-admin")
		throw new Error("Демонстрационные списки может создавать только администратор.");
	await ensureCanonicalCableBase();
	const db = getDb();
	const base = await db.select({ id: cables.id }).from(cables).orderBy(asc(cables.externalKey)).limit(60);
	if (base.length < 60) throw new Error("Для демо требуется не менее 60 кабелей в генеральной базе.");
	const demo = [
		{ title: "Первый приоритет", priority: "high" },
		{ title: "Второй приоритет", priority: "normal" },
		{ title: "Третий приоритет", priority: "low" },
	] as const;
	const existing = await db
		.select({ sourceChecksum: priorityRoomLists.sourceChecksum })
		.from(priorityRoomLists)
		.where(
			inArray(
				priorityRoomLists.sourceChecksum,
				demo.map((_, index) => `kanban-demo:${index + 1}`)
			)
		);
	if (existing.length > 0) return { created: 0, message: "Демонстрационные списки уже существуют." };
	const now = new Date();
	await db.transaction(async (tx) => {
		const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(priorityRoomLists);
		for (const [index, item] of demo.entries()) {
			const [list] = await tx
				.insert(priorityRoomLists)
				.values({
					authorName: session.login,
					fileName: "База контроля кабеля",
					fileType: "xlsx",
					title: item.title,
					priority: item.priority,
					taskCode: String(count + index + 1),
					roomCount: 20,
					sourceChecksum: `kanban-demo:${index + 1}`,
					senderDepartment: "tai",
					recipientDepartment: "skm",
					status: "formed",
					statusUpdatedByUserId: session.id,
					statusUpdatedAt: now,
					importedByUserId: session.id,
					createdAt: now,
					updatedAt: now,
				})
				.returning({ id: priorityRoomLists.id });
			await tx.insert(cableListItems).values(
				base.slice(index * 20, index * 20 + 20).map((cable, sourceRowIndex) => ({
					listId: list.id,
					cableId: cable.id,
					sourceRowIndex: sourceRowIndex + 1,
					createdAt: now,
				}))
			);
			await tx.insert(taskEvents).values({
				listId: list.id,
				eventType: "created",
				message: `${session.login} создал демонстрационный список «${item.title}».`,
				actorUserId: session.id,
				payload: { toStatus: "formed", demo: true },
				createdAt: now,
			});
		}
	});
	return { created: 3, message: "Созданы три демонстрационных списка по 20 позиций." };
}

export async function getKanbanTaskData(listId: string, session?: AuthSession) {
	const db = getDb();
	const [list] = await db.select().from(priorityRoomLists).where(eq(priorityRoomLists.id, listId)).limit(1);
	if (!list) throw new Error("Карточка Kanban не найдена.");

	const [items, comments, events, taskRemarks, children] = await Promise.all([
		db
			.select({
				id: cableListItems.id,
				cableId: cables.id,
				cableLabel: cables.cableLabel,
				cableJournal: cables.cableJournal,
				cableNumber: cables.cableNumber,
				fromRoom: cables.fromRoom,
				progress: cables.progress,
				importedProgress: cableListItems.importedProgress,
				isCompleted: cableListItems.isCompleted,
				completedAt: cableListItems.completedAt,
			})
			.from(cableListItems)
			.innerJoin(cables, eq(cables.id, cableListItems.cableId))
			.where(eq(cableListItems.listId, listId))
			.orderBy(asc(cableListItems.sourceRowIndex)),
		db
			.select({
				id: taskComments.id,
				content: taskComments.content,
				createdAt: taskComments.createdAt,
				login: users.login,
			})
			.from(taskComments)
			.innerJoin(users, eq(users.id, taskComments.createdByUserId))
			.where(eq(taskComments.listId, listId))
			.orderBy(asc(taskComments.createdAt)),
		session?.role === "super-admin"
			? db
					.select({
						id: taskEvents.id,
						eventType: taskEvents.eventType,
						message: taskEvents.message,
						payload: taskEvents.payload,
						revertedAt: taskEvents.revertedAt,
						createdAt: taskEvents.createdAt,
						login: users.login,
					})
					.from(taskEvents)
					.leftJoin(users, eq(users.id, taskEvents.actorUserId))
					.where(eq(taskEvents.listId, listId))
					.orderBy(asc(taskEvents.createdAt))
			: Promise.resolve([]),
		db
			.select()
			.from(remarks)
			.where(and(eq(remarks.listId, listId), session ? remarkVisibility(session) : undefined))
			.orderBy(desc(remarks.createdAt)),
		db
			.select({
				id: priorityRoomLists.id,
				taskCode: priorityRoomLists.taskCode,
				title: priorityRoomLists.title,
				status: priorityRoomLists.status,
			})
			.from(priorityRoomLists)
			.where(eq(priorityRoomLists.parentListId, listId)),
	]);
	const parent = list.parentListId
		? await db
				.select({
					id: priorityRoomLists.id,
					taskCode: priorityRoomLists.taskCode,
					title: priorityRoomLists.title,
					status: priorityRoomLists.status,
				})
				.from(priorityRoomLists)
				.where(eq(priorityRoomLists.id, list.parentListId))
				.limit(1)
		: [];
	const remarkIds = taskRemarks.map((remark) => remark.id);
	const linkedCables = remarkIds.length
		? await db
				.select({ remarkId: remarkCableItems.remarkId, cableId: remarkCableItems.cableId })
				.from(remarkCableItems)
				.where(inArray(remarkCableItems.remarkId, remarkIds))
		: [];
	const cablesByRemark = new Map<string, string[]>();
	for (const linked of linkedCables)
		cablesByRemark.set(linked.remarkId, [...(cablesByRemark.get(linked.remarkId) ?? []), linked.cableId]);

	const metadata = items.length
		? await db
				.select({
					cableId: importedCableRows.cableId,
					snapshotId: importSnapshots.id,
					room: importedCableRows.fromRoom,
					level: importedCableRows.level,
					levelOrder: importedCableRows.levelOrder,
				})
				.from(importedCableRows)
				.innerJoin(importSnapshots, eq(importSnapshots.id, importedCableRows.snapshotId))
				.where(
					and(
						inArray(
							importedCableRows.cableId,
							items.map((item) => item.cableId)
						),
						or(
							eq(importSnapshots.isActive, true),
							list.snapshotId ? eq(importSnapshots.id, list.snapshotId) : undefined
						)
					)
				)
				.orderBy(desc(importSnapshots.createdAt), asc(importedCableRows.sourceRowIndex))
		: [];
	const locations = new Map<string, (typeof metadata)[number]>();
	for (const entry of metadata) {
		if (!entry.cableId) continue;
		if (
			!locations.has(entry.cableId) ||
			(entry.snapshotId === list.snapshotId && locations.get(entry.cableId)?.snapshotId !== list.snapshotId)
		) {
			locations.set(entry.cableId, entry);
		}
	}

	return {
		list,
		attachments: [
			...(await getTaskAttachments(listId)),
			...(list.parentListId ? await getTaskAttachments(list.parentListId) : []),
		],
		items: items.map((item) => {
			const location = locations.get(item.cableId);
			return {
				...item,
				room: location?.room || item.fromRoom,
				level: location?.level || "",
				levelOrder: location?.levelOrder ?? Number.MIN_SAFE_INTEGER,
				completedAt: item.completedAt?.toISOString() ?? null,
			};
		}),
		parent: parent[0] ?? null,
		children,
		comments: comments.map((comment) => ({ ...comment, createdAt: comment.createdAt.toISOString() })),
		events: events.map((event) => ({
			...event,
			payload: event.eventType === "attachment_added" ? "{}" : JSON.stringify(event.payload),
			login: event.login ?? "Система",
			createdAt: event.createdAt.toISOString(),
			revertedAt: event.revertedAt?.toISOString() ?? null,
		})),
		remarks: taskRemarks.map((remark) => ({
			...remark,
			cableIds: cablesByRemark.get(remark.id) ?? (remark.targetType === "cable" ? [remark.targetId] : []),
			createdAt: remark.createdAt.toISOString(),
		})),
	};
}

export async function getMyNotifications(session: AuthSession) {
	const db = getDb();
	const rows = await db
		.select({ notification: notifications, remarkId: remarks.id })
		.from(notifications)
		.leftJoin(
			taskEvents,
			and(
				eq(notifications.type, "remark_assigned"),
				eq(taskEvents.eventType, "remark"),
				eq(taskEvents.listId, notifications.listId),
				sql`${notifications.remarkId} is null`,
				sql`${notifications.dedupeKey} = concat('remark-event:', ${taskEvents.id}, ':', ${notifications.userId})`
			)
		)
		.leftJoin(
			remarks,
			and(
				eq(remarks.listId, notifications.listId),
				remarkVisibility(session),
				sql`${remarks.id}::text = coalesce(${notifications.remarkId}::text, ${taskEvents.payload}->>'remarkId')`
			)
		)
		.where(eq(notifications.userId, session.id))
		.orderBy(desc(notifications.createdAt))
		.limit(50);
	return rows.map(({ notification, remarkId }) => ({
		...notification,
		remarkId,
		createdAt: notification.createdAt.toISOString(),
		readAt: notification.readAt?.toISOString() ?? null,
	}));
}

export async function getTaskRecipients() {
	const db = getDb();
	return db
		.select({ id: users.id, login: users.login, department: users.department })
		.from(users)
		.where(eq(users.status, "active"))
		.orderBy(asc(users.login));
}
