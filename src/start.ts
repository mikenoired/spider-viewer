import { createMiddleware, createStart } from "@tanstack/react-start";

const recordAccountActions = createMiddleware({ type: "function" }).server(
	async ({ next, method, serverFnMeta }) => {
		if (method !== "POST") return next();
		const { getCurrentSession } = await import("@/lib/auth/server");
		const session = await getCurrentSession();
		if (!session) return next();
		const { startAccountAction, finishAccountAction } = await import("@/lib/auth/account-actions.server");
		const id = await startAccountAction(session, serverFnMeta.name);
		const finish = (outcome: "succeeded" | "failed") =>
			finishAccountAction(id, outcome).catch(() => {
				process.stderr.write("Unable to finalize account audit record.\\n");
			});
		try {
			const result = await next();
			await finish("error" in result && result.error ? "failed" : "succeeded");
			return result;
		} catch (error) {
			await finish("failed");
			throw error;
		}
	}
);

export const startInstance = createStart(() => ({ functionMiddleware: [recordAccountActions] }));
