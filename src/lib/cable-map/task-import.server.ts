import { and, eq } from "drizzle-orm";

import type { getDb } from "@/lib/db";
import { type cables, taskComments } from "@/lib/db/schema";

import { getCableExternalKey, normalizeCableIdentityPart } from "./import.server";
import type { DocumentRowError } from "./task-documents";

export type ParsedTaskCable = {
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

type CableBuckets = Map<string, TaskBaseCable[]>;

type CableIndex = {
	byKey: CableBuckets;
	byLabel: CableBuckets;
	byNumber: CableBuckets;
};

function indexCable(buckets: CableBuckets, key: string, cable: TaskBaseCable) {
	const bucket = buckets.get(key);
	if (bucket) bucket.push(cable);
	else buckets.set(key, [cable]);
}

function buildCableIndex(baseCables: TaskBaseCable[]): CableIndex {
	const byKey: CableBuckets = new Map();
	const byLabel: CableBuckets = new Map();
	const byNumber: CableBuckets = new Map();

	for (const cable of baseCables) {
		indexCable(byKey, cable.externalKey, cable);
		const canonicalKey = getCableExternalKey(cable);
		if (canonicalKey !== cable.externalKey) indexCable(byKey, canonicalKey, cable);

		const number = normalizeCableIdentityPart(cable.cableNumber);
		if (number) indexCable(byNumber, number, cable);

		const marking = normalizeCableIdentityPart(cable.cableMarking);
		const label = normalizeCableIdentityPart(cable.cableLabel);
		if (marking) indexCable(byLabel, marking, cable);
		if (label && label !== marking) indexCable(byLabel, label, cable);
	}

	return { byKey, byLabel, byNumber };
}

const strictMatchIssues = {
	multipleIdentifiers: { reason: "В строке найдено несколько идентификаторов", ambiguous: true },
	duplicate: { reason: "Повтор кабеля", ambiguous: true },
	multipleCandidates: { reason: "Неоднозначный ККС или номер", ambiguous: true },
	noIdentifiers: { reason: "ККС и номер не распознаны", ambiguous: false },
	conflict: { reason: "ККС и номер относятся к разным кабелям", ambiguous: false },
	notFound: { reason: "ККС или номер не совпадает с базой", ambiguous: false },
};

function matchStrictCable(
	row: ParsedTaskCable,
	label: string,
	index: CableIndex,
	seen: ReadonlySet<string>
): TaskBaseCable | keyof typeof strictMatchIssues {
	if (row.identityAmbiguous) return "multipleIdentifiers";
	const number = normalizeCableIdentityPart(row.cableNumber);
	if (!label && !number) return "noIdentifiers";

	const journal = normalizeCableIdentityPart(row.cableJournal);
	const labelMatches = index.byLabel.get(label);
	const numberMatches = index.byNumber.get(number);
	// A recognized label must agree with the number and journal; rooms cannot resolve a strict match.
	const candidates = label ? labelMatches : numberMatches;
	let match: TaskBaseCable | undefined;
	if (candidates) {
		for (const cable of candidates) {
			if (number && normalizeCableIdentityPart(cable.cableNumber) !== number) continue;
			if (journal && normalizeCableIdentityPart(cable.cableJournal) !== journal) continue;
			if (match) return "multipleCandidates";
			match = cable;
		}
	}

	if (match) return seen.has(match.id) ? "duplicate" : match;
	return labelMatches && numberMatches ? "conflict" : "notFound";
}

function findCableByRooms(row: ParsedTaskCable, candidates: TaskBaseCable[] | undefined) {
	// Rooms only break ties; a sole candidate is retained even if its rooms differ.
	if (!candidates || candidates.length === 1) return candidates?.[0];

	const from = row.fromRoom ? normalizeCableIdentityPart(row.fromRoom) : undefined;
	const to = row.toRoom ? normalizeCableIdentityPart(row.toRoom) : undefined;
	let match: TaskBaseCable | undefined;
	for (const cable of candidates) {
		if (from !== undefined && from !== normalizeCableIdentityPart(cable.fromRoom)) continue;
		if (to !== undefined && to !== normalizeCableIdentityPart(cable.toRoom)) continue;
		if (match) return undefined;
		match = cable;
	}
	return match;
}

const warningFields = [
	["cableJournal", "Журнал"],
	["cableNumber", "Номер нитки"],
	["fromRoom", "Откуда"],
	["toRoom", "Куда"],
] as const;

type CableMatchWarning = {
	rowIndex: number;
	sheetName?: string;
	cableId: string;
	cableLabel: string;
	cableJournal: string;
	cableNumber: string;
	differences: Array<{ field: string; source: string; matched: string }>;
};

function getCableMatchWarning(
	row: ParsedTaskCable,
	match: TaskBaseCable,
	label: string
): CableMatchWarning | undefined {
	let differences: CableMatchWarning["differences"] | undefined;
	for (const [key, field] of warningFields) {
		const source = row[key];
		const matched = match[key];
		if (source && matched && normalizeCableIdentityPart(source) !== normalizeCableIdentityPart(matched)) {
			(differences ??= []).push({ field, source, matched });
		}
	}
	if (
		row.cableLabel &&
		label !== normalizeCableIdentityPart(match.cableMarking) &&
		label !== normalizeCableIdentityPart(match.cableLabel)
	) {
		(differences ??= []).push({
			field: "Маркировка",
			source: row.cableLabel,
			matched: match.cableMarking || match.cableLabel,
		});
	}
	if (!differences) return undefined;
	return {
		rowIndex: row.rowIndex,
		sheetName: row.sheetName,
		cableId: match.id,
		cableLabel: match.cableLabel,
		cableJournal: match.cableJournal,
		cableNumber: match.cableNumber,
		differences,
	};
}

function suggestDocumentLabel(label: string, labels: CableBuckets) {
	if (!label.startsWith("1") || label.length === 1) return null;
	const shortened = label.slice(1);
	return labels.get(normalizeCableIdentityPart(shortened))?.length === 1 ? shortened : null;
}

export function matchParsedTaskCables(
	parsed: ParsedTaskCable[],
	baseCables: TaskBaseCable[],
	reviewDocument = false
) {
	const index = buildCableIndex(baseCables);
	const seenStrict = new Set<string>();
	const matched: Array<{ parsed: ParsedTaskCable; cableId: string }> = [];
	const missing: string[] = [];
	const ambiguous: string[] = [];
	const warnings: CableMatchWarning[] = [];
	const rowErrors: DocumentRowError[] = [];
	const documentReview: Array<{ rowIndex: number; suggestedLabel: string | null }> | undefined =
		reviewDocument ? [] : undefined;

	for (const [sourceIndex, row] of parsed.entries()) {
		if (row.markIssue) {
			rowErrors.push({
				rowIndex: row.unlocatedMark ? null : row.rowIndex,
				sheetName: row.sheetName,
				reason: row.markIssue,
				kind: "mark",
			});
			if (row.unlocatedMark) continue;
		}

		const label = normalizeCableIdentityPart(row.cableLabel);
		let match: TaskBaseCable | undefined;
		if (reviewDocument || row.mounted !== undefined) {
			const result = matchStrictCable(row, label, index, seenStrict);
			if (typeof result === "string") {
				const issue = strictMatchIssues[result];
				rowErrors.push({
					rowIndex: row.rowIndex,
					sheetName: row.sheetName,
					reason: issue.reason,
					kind: "identity",
				});
				(issue.ambiguous ? ambiguous : missing).push(row.cableLabel || row.cableNumber || issue.reason);
				documentReview?.push({
					rowIndex: sourceIndex + 1,
					suggestedLabel: issue.ambiguous ? null : suggestDocumentLabel(row.cableLabel, index.byLabel),
				});
				continue;
			}
			match = result;
			seenStrict.add(match.id);
		} else {
			const candidates = index.byKey.get(getCableExternalKey(row)) ?? index.byLabel.get(label);
			match = findCableByRooms(row, candidates);
			if (!match) {
				(candidates ? ambiguous : missing).push(row.cableLabel || row.cableJournal || row.cableNumber);
				continue;
			}
		}

		matched.push({ parsed: row, cableId: match.id });
		const warning = getCableMatchWarning(row, match, label);
		if (warning) warnings.push(warning);
	}

	return { matched, missing, ambiguous, warnings, documentReview, rowErrors, baseCount: baseCables.length };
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
