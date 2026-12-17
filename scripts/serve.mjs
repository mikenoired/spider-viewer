import path from "node:path";
import { pathToFileURL } from "node:url";

import { RedisClient } from "bun";
import postgres from "postgres";

import { logger } from "./logger.mjs";

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const host = process.env.HOST ?? "127.0.0.1";
const shutdownTimeoutMs = Number.parseInt(process.env.SHUTDOWN_TIMEOUT_MS ?? "30000", 10);
const healthcheckRedisRequired = process.env.HEALTHCHECK_REDIS_REQUIRED === "true";
const releaseId = process.env.RELEASE_ID ?? "dev";
const serverLogger = logger.child({ module: "http-server", releaseId });

const clientDir = path.resolve("dist/client");
const entryUrl = pathToFileURL(path.resolve("dist/server/server.js")).href;
const { default: serverEntry } = await import(entryUrl);

async function runReadinessChecks() {
	if (!process.env.DATABASE_URL) {
		throw new Error("DATABASE_URL is not configured.");
	}

	const sql = postgres(process.env.DATABASE_URL, {
		max: 1,
		prepare: false,
		idle_timeout: 1,
		connect_timeout: 5,
	});

	try {
		await sql`select 1`;
	} finally {
		await sql.end({ timeout: 1 });
	}

	if (process.env.REDIS_URL) {
		const redis = new RedisClient(process.env.REDIS_URL, { connectionTimeout: 5000, autoReconnect: false });
		try {
			await redis.ping();
		} finally {
			redis.close();
		}
	} else if (healthcheckRedisRequired) {
		throw new Error("REDIS_URL is not configured.");
	}
}

async function serveStatic(pathname, head) {
	const filePath = path.join(clientDir, pathname === "/" ? "index.html" : pathname);
	if (!filePath.startsWith(clientDir + path.sep)) return;

	const file = Bun.file(filePath);
	if (!(await file.exists())) return;

	const headers = new Headers({ "content-type": file.type, "content-length": String(file.size) });
	switch (path.extname(filePath).toLowerCase()) {
		case ".js":
			headers.set("cache-control", "public, max-age=31536000, immutable");
			break;
		case ".css":
		case ".woff":
		case ".woff2":
			headers.set("cache-control", "public, max-age=31536000, immutable");
			break;
		case ".webmanifest":
		case ".html":
			headers.set("cache-control", "no-cache");
			break;
	}
	return new Response(head ? null : file, { headers });
}

let isShuttingDown = false;
const server = Bun.serve({
	hostname: host,
	port,
	idleTimeout: 65,
	// Upload limits are enforced by the application's individual handlers.
	maxRequestBodySize: Number.MAX_SAFE_INTEGER,
	async fetch(request) {
		const url = new URL(request.url);
		if (url.pathname === "/healthz" && !url.search) {
			return Response.json({ ok: true, releaseId, status: "alive" });
		}
		if (url.pathname === "/readyz" && !url.search) {
			try {
				await runReadinessChecks();
				return Response.json({ ok: true, releaseId, status: "ready" });
			} catch (error) {
				serverLogger.warn({ err: error }, "Readiness check failed");
				return Response.json(
					{
						ok: false,
						releaseId,
						status: "not-ready",
						error: error instanceof Error ? error.message : "Unknown readiness error.",
					},
					{ status: 503 }
				);
			}
		}
		if (isShuttingDown) {
			return Response.json(
				{ ok: false, error: "Server is shutting down." },
				{ status: 503, headers: { connection: "close" } }
			);
		}

		try {
			if (request.method === "GET" || request.method === "HEAD") {
				const response = await serveStatic(url.pathname, request.method === "HEAD");
				if (response) return response;
			}
			return await serverEntry.fetch(request);
		} catch (error) {
			serverLogger.error({ err: error, method: request.method, url: request.url }, "Unhandled server error");
			return Response.json({ ok: false, error: "Internal server error." }, { status: 500 });
		}
	},
});

async function shutdown(signal) {
	if (isShuttingDown) return;
	isShuttingDown = true;
	serverLogger.info({ signal, shutdownTimeoutMs }, "Starting graceful shutdown");
	const timeout = setTimeout(() => {
		serverLogger.warn("Graceful shutdown timed out; destroying open connections");
		void server.stop(true);
		process.exit(1);
	}, shutdownTimeoutMs);

	try {
		await server.stop();
		serverLogger.info("HTTP server closed");
		process.exit(0);
	} catch (error) {
		serverLogger.error({ err: error }, "Error while closing HTTP server");
		process.exit(1);
	} finally {
		clearTimeout(timeout);
	}
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

serverLogger.info({ host, port: server.port, url: server.url.href }, "Spider Viewer listening");
