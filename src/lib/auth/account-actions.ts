import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getAccountActions = createServerFn({ method: "GET" })
	.inputValidator(z.object({ time: z.iso.datetime(), id: z.uuid() }).optional())
	.handler(async ({ data }) => {
		const { requireRole } = await import("./guards");
		await requireRole(["super-admin"]);
		const { listAccountActions } = await import("./account-actions.server");
		return listAccountActions(data);
	});
