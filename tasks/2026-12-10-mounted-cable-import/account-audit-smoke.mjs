import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { hashPassword } from "../../src/lib/auth/password.ts";
const require = createRequire(path.join(process.cwd(), "package.json"));
const postgres = require("postgres").default;
const tools = process.env.SPIDER_BROWSER_TOOLS;
assert.ok(tools, "Set SPIDER_BROWSER_TOOLS with a local playwright-core install");
const { chromium } = await import(
	pathToFileURL(path.join(tools, "node_modules/playwright-core/index.mjs")).href
);
const dbUrl = new URL(process.env.SPIDER_AUDIT_TEST_DATABASE_URL);
assert.equal(dbUrl.hostname, "127.0.0.1");
assert.match(dbUrl.pathname, /test/i);
const base = process.env.SPIDER_OCR_BASE ?? "http://127.0.0.1:4319";
assert.equal(new URL(base).hostname, "127.0.0.1");
const sql = postgres(dbUrl.href);
const browser = await chromium.launch({ executablePath: process.env.SPIDER_CHROMIUM_BINARY });
try {
	const ordinary = { id: randomUUID(), name: `test-skm-${Date.now()}`, password: "mounting-test-secret" };
	const admin = { id: randomUUID(), name: `test-master-${Date.now()}`, password: "master-test-secret" };
	const taskId = randomUUID();
	const snapshotId = randomUUID();
	const cableId = randomUUID();
	await sql`insert into users (id,login,password_hash,role,department)
    values (${ordinary.id},${ordinary.name},${await hashPassword(ordinary.password)},'user','skm'),
    (${admin.id},${admin.name},${await hashPassword(admin.password)},'super-admin','tai')`;
	await sql`insert into import_snapshots (id,file_name,file_type,checksum,imported_by_user_id)
		values (${snapshotId},'fixture.xlsx','xlsx',${snapshotId},${ordinary.id})`;
	await sql`insert into cables (id,external_key,cable_label,from_room,to_room)
		values (${cableId},${cableId},'1HX98K181','A101','A102')`;
	await sql`insert into imported_cable_rows (cable_id,snapshot_id,source_row_index,cable_label,from_room,to_room,level,level_order,graph_side)
		values (${cableId},${snapshotId},1,'1HX98K181','A101','A102','19,2',19.2,'clean')`;
	await sql`insert into priority_room_lists (id,snapshot_id,author_name,file_name,file_type,title,imported_by_user_id,status,room_count)
		values (${taskId},${snapshotId},${ordinary.name},'fixture.xlsx','xlsx','Тест аудита',${ordinary.id},'curator_review',1)`;
	await sql`insert into cable_list_items (list_id,cable_id,is_completed) values (${taskId},${cableId},true)`;
	async function login(person) {
		const context = await browser.newContext({ serviceWorkers: "block" });
		const page = await context.newPage();
		await page.addInitScript(() => {
			globalThis.process ??= { env: { NODE_ENV: "development", TSS_SERVER_FN_BASE: "/_serverFn/" } };
		});
		await page.route(base + "/audit-test", (route) =>
			route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Audit test</title>" })
		);
		await page.goto(base + "/audit-test");
		const result = await page.evaluate(async ({ name, password }) => {
			const { login } = await import("/src/lib/auth/auth.functions.ts");
			return login({ data: { login: name, password } });
		}, person);
		assert.equal(result.login, person.name);
		return page;
	}
	const user = await login(ordinary);
	await user.evaluate(async (id) => {
		const { createTaskComment } = await import("/src/lib/cable-map/functions.ts");
		await createTaskComment({ data: { listId: id, content: "Контрольное действие" } });
	}, taskId);
	const denied = await user.evaluate(async () => {
		const { getAccountActions } = await import("/src/lib/auth/account-actions.ts");
		try {
			await getAccountActions({ data: undefined });
			return false;
		} catch (error) {
			return error.message.includes("Недостаточно прав");
		}
	});
	assert.equal(denied, true);
	const supervisor = await login(admin);
	const audit = await supervisor.evaluate(async (id) => {
		const { getAccountActions } = await import("/src/lib/auth/account-actions.ts");
		return (await getAccountActions({ data: undefined })).rows
			.filter((e) => e.accountId === id)
			.map((e) => [e.action, e.outcome, Date.parse(e.createdAt) > 0]);
	}, ordinary.id);
	assert.deepEqual(audit, [
		["createTaskComment", "succeeded", true],
		["login", "succeeded", true],
	]);
	const blocked = await user.evaluate(async () => {
		const { logout } = await import("/src/lib/auth/auth.functions.ts");
		await logout();
		return true;
	});
	assert.ok(blocked);
	const results =
		await sql`select action, outcome from account_action_logs where account_id=${ordinary.id} order by created_at`;
	assert.deepEqual(
		results.map((r) => [r.action, r.outcome]),
		[
			["login", "succeeded"],
			["createTaskComment", "succeeded"],
			["logout", "succeeded"],
		]
	);
	const positions = await supervisor.evaluate(async (id) => {
		const { getKanbanTaskData } = await import("/src/lib/cable-map/functions.ts");
		return (await getKanbanTaskData({ data: id })).items.map(({ room, level, isCompleted }) => [
			room,
			level,
			isCompleted,
		]);
	}, taskId);
	assert.deepEqual(positions, [["A101", "19,2", true]]);
	await supervisor.goto(base + "/app");
	await supervisor.waitForLoadState("networkidle");
	await supervisor.locator(`#kanban-task-${taskId}`).getByRole("button", { name: "Открыть" }).click();
	const floor = supervisor.getByText("Этаж 19,2 · 1 помещ.", { exact: true });
	const room = supervisor.getByText("Помещение A101 · 1 каб.", { exact: true });
	assert.equal(await room.isVisible(), false);
	await floor.click();
	assert.equal(await room.isVisible(), true);
	const installed = supervisor.getByText("Выполнено монтажем", { exact: true });
	assert.equal(await installed.isVisible(), false);
	await room.click();
	assert.equal(await installed.isVisible(), true);
	await supervisor.goto(base + "/app/history");
	await supervisor.getByText("Журнал действий аккаунтов", { exact: true }).click();
	const entry = supervisor
		.getByRole("row")
		.filter({ hasText: ordinary.name })
		.filter({ hasText: "createTaskComment" });
	assert.ok(await entry.isVisible());
	process.stdout.write(
		"Audit browser passed: authenticated POST, login and logout, stored actor and outcome, ordinary account blocked, super-admin history visible, floor and room expanded.\n"
	);
} finally {
	await sql.end();
	await browser.close();
}
