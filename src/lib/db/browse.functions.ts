import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { and, asc, desc, eq, gt, ilike, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";

import { requireSession } from "@/lib/auth/guards";

import { getDb } from "./index";
import { cables } from "./schema";

export const CABLE_SEARCH_MAX_LENGTH = 160;
const pageSize = 50;
const sortInput = z.strictObject({
	field: z.enum([
		"cableJournal",
		"cableNumber",
		"cableMarking",
		"cableLabel",
		"fromRoom",
		"toRoom",
		"progress",
		"progressUpdatedAt",
	]),
	direction: z.enum(["asc", "desc"]),
});
const cursorInput = z.strictObject({
	id: z.guid(),
	value: z.union([z.string(), z.int32(), z.null()]),
});
const timestampInput = z.iso.datetime();
const searchInput = z
	.strictObject({
		query: z
			.string()
			.max(CABLE_SEARCH_MAX_LENGTH)
			.trim()
			.refine((value) => !value.includes("\0")),
		after: cursorInput.optional(),
		sort: sortInput.optional(),
	})
	.refine(
		({ after, query, sort }) => {
			if (!after || query || !sort) return true;
			if (sort.field === "progress") return typeof after.value === "number";
			if (sort.field === "progressUpdatedAt") {
				return after.value === null || timestampInput.safeParse(after.value).success;
			}
			return typeof after.value === "string";
		},
		{ path: ["after"], message: "Курсор не соответствует столбцу сортировки." }
	);

export type CableSort = z.infer<typeof sortInput>;
export type CableCursor = z.infer<typeof cursorInput>;

export type CableSearchRow = {
	id: string;
	cableJournal: string;
	cableNumber: string;
	cableMarking: string;
	cableLabel: string;
	fromRoom: string;
	toRoom: string;
	progress: number;
	progressUpdatedAt: string | null;
};

export type CableSearchPage = { rows: CableSearchRow[]; nextCursor: CableCursor | null };

function afterCursor(cursor: CableCursor, sort: CableSort | undefined) {
	const nextId = gt(cables.id, cursor.id);
	if (!sort) return nextId;

	const column = cables[sort.field];
	if (cursor.value === null) return and(isNull(column), nextId);

	const value = sort.field === "progressUpdatedAt" ? sql`${cursor.value}::timestamptz` : sql`${cursor.value}`;
	return or(
		sort.direction === "asc" ? gt(column, value) : lt(column, value),
		and(eq(column, value), nextId),
		sort.field === "progressUpdatedAt" ? isNull(column) : undefined
	);
}

export const searchCables = createServerFn({ method: "POST" })
	.inputValidator(searchInput)
	.handler(async ({ data }): Promise<CableSearchPage> => {
		setResponseHeader("cache-control", "private, no-store");
		await requireSession();
		const pattern = data.query ? `%${data.query.replace(/[\\%_]/g, "\\$&")}%` : undefined;
		const sort = pattern ? undefined : data.sort;
		const order = sort && (sort.direction === "asc" ? asc : desc)(cables[sort.field]);
		const rows = await getDb()
			.select({
				id: cables.id,
				cableJournal: cables.cableJournal,
				cableNumber: cables.cableNumber,
				cableMarking: cables.cableMarking,
				cableLabel: cables.cableLabel,
				fromRoom: cables.fromRoom,
				toRoom: cables.toRoom,
				progress: cables.progress,
				// Keep PostgreSQL's microseconds in the seek cursor, beyond JS Date precision.
				progressUpdatedAt: sql<
					string | null
				>`to_char(${cables.progressUpdatedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
			})
			.from(cables)
			.where(
				and(
					data.after ? afterCursor(data.after, sort) : undefined,
					pattern
						? or(
								ilike(cables.cableJournal, pattern),
								ilike(cables.cableNumber, pattern),
								ilike(cables.cableMarking, pattern),
								ilike(cables.cableLabel, pattern),
								ilike(cables.fromRoom, pattern),
								ilike(cables.toRoom, pattern)
							)
						: undefined
				)
			)
			.orderBy(order ? sql`${order} nulls last, ${asc(cables.id)}` : asc(cables.id))
			.limit(pageSize + 1);
		if (rows.length <= pageSize) return { rows, nextCursor: null };
		rows.pop();
		const last = rows[rows.length - 1];
		return { rows, nextCursor: { id: last.id, value: sort ? last[sort.field] : null } };
	});
