import { RedisClient } from "bun";

import { createLogger } from "@/lib/logger";

const logger = createLogger({ module: "redis" });
const auditLimit = 1000;

// A script keeps the push and trim atomic without sharing transaction state on the connection.
const appendAudit = `
redis.call('LPUSH', KEYS[1], unpack(ARGV))
return redis.call('LTRIM', KEYS[1], 0, ${auditLimit - 1})
`;

declare global {
	var __spiderViewerRedis__: RedisClient | undefined;
}

export function getRedis() {
	return (globalThis.__spiderViewerRedis__ ??= makeClient());
}

function makeClient() {
	const client = new RedisClient(process.env.REDIS_URL ?? "redis://localhost:6379/0");
	client.onclose = (error) => {
		if (error) logger.error({ err: error }, "Redis client error");
	};
	return client;
}

export async function appendRedisAuditEntries(redis: RedisClient, key: string, payloads: string[]) {
	// Anything beyond this suffix would be discarded by LTRIM anyway.
	await redis.eval(appendAudit, 1, key, ...payloads.slice(-auditLimit));
}
