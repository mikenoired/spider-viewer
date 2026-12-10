import { and, desc, eq, lt, or } from "drizzle-orm";

import { getDb } from "@/lib/db";
import { accountActionLogs } from "@/lib/db/schema";

import type { AuthSession } from "./shared";

export async function startAccountAction(
	session: Pick<AuthSession, "id" | "login">,
	action: string,
	outcome = "started"
) {
	const [entry] = await getDb()
		.insert(accountActionLogs)
		.values({
			accountId: session.id,
			accountLogin: session.login,
			action,
			outcome,
		})
		.returning({ id: accountActionLogs.id });
	return entry.id;
}

export async function finishAccountAction(id: string, outcome: "succeeded" | "failed") {
	await getDb().update(accountActionLogs).set({ outcome }).where(eq(accountActionLogs.id, id));
}

export async function listAccountActions(cursor: { time: string; id: string } | undefined) {
	const limit = 100;
	const time = cursor ? new Date(cursor.time) : null;
	const rows = await getDb()
		.select()
		.from(accountActionLogs)
		.where(
			cursor && time
				? or(
						lt(accountActionLogs.createdAt, time),
						and(eq(accountActionLogs.createdAt, time), lt(accountActionLogs.id, cursor.id))
					)
				: undefined
		)
		.orderBy(desc(accountActionLogs.createdAt), desc(accountActionLogs.id))
		.limit(limit + 1);
	return {
		rows: rows.slice(0, limit).map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
		hasMore: rows.length > limit,
	};
}
