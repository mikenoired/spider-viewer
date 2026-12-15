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
