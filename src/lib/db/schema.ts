import { sql } from "drizzle-orm";
import {
	type AnyPgColumn,
	boolean,
	customType,
	date,
	doublePrecision,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

import { userDepartments, userRoles, userStatuses } from "@/lib/auth/shared";
import { complaintCategories, complaintStatuses } from "@/lib/complaints/shared";
import type { InstallationImportComment } from "@/lib/installation/shared";

export const userRoleEnum = pgEnum("user_role", userRoles);
export const userStatusEnum = pgEnum("user_status", userStatuses);
export const userDepartmentEnum = pgEnum("user_department", userDepartments);
export const snapshotSourceTypeEnum = pgEnum("snapshot_source_type", [
	// Keep ODS for already stored snapshots; new uploads are limited in app code.
	"ods",
	"xlsx",
	"xls",
]);
export const snapshotKindEnum = pgEnum("snapshot_kind", ["demolition", "installation"]);
export const graphSideEnum = pgEnum("graph_side", ["dirty", "clean"]);
export const graphSubzoneEnum = pgEnum("graph_subzone", ["dirty", "clean"]);
export const roomRoleEnum = pgEnum("graph_room_role", ["primary", "secondary"]);
export const installationPendingStatusEnum = pgEnum("installation_pending_status", [
	"pending",
	"applied",
	"discarded",
]);
export const installationKksItemTypeEnum = pgEnum("installation_kks_item_type", ["mechanism", "cable"]);
export const priorityRoomKanbanStatusEnum = pgEnum("priority_room_kanban_status", [
	"in_progress",
	"done",
	"checked",
]);
export const priorityListKanbanStatusEnum = pgEnum("priority_list_kanban_status", [
	"formed",
	"in_progress",
	"curator_review",
	"adjustment",
	"done",
]);
export const remarkTargetTypeEnum = pgEnum("remark_target_type", [
	"cable_change",
	"room_change",
	"priority_list",
	"cable",
]);
export const remarkStatusEnum = pgEnum("remark_status", ["open", "resolved"]);
export const complaintStatusEnum = pgEnum("complaint_status", complaintStatuses);
export const complaintCategoryEnum = pgEnum("complaint_category", complaintCategories);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
	dataType: () => "bytea",
});

export const users = pgTable(
	"users",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		login: text("login").notNull(),
		passwordHash: text("password_hash").notNull(),
		sessionVersion: integer("session_version").notNull().default(0),
		deletedAt: timestamp("deleted_at", { withTimezone: true }),
		role: userRoleEnum("role").notNull().default("user"),
		department: userDepartmentEnum("department").notNull().default("tai"),
		status: userStatusEnum("status").notNull().default("active"),
		reviewedByUserId: uuid("reviewed_by_user_id").references((): AnyPgColumn => users.id, {
			onDelete: "set null",
		}),
		reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [uniqueIndex("users_login_unique").on(table.login), index("users_status_idx").on(table.status)]
);

export const complaints = pgTable(
	"complaints",
	{
		id: serial("id").primaryKey(),
		text: text("text").notNull(),
		category: complaintCategoryEnum("category").notNull(),
		authorId: uuid("author_id")
			.notNull()
			.references(() => users.id, { onDelete: "restrict" }),
		authorName: text("author_name").notNull(),
		status: complaintStatusEnum("status").notNull().default("new"),
		viewedById: uuid("viewed_by_id").references(() => users.id, { onDelete: "set null" }),
		viewedByName: text("viewed_by_name"),
		viewedAt: timestamp("viewed_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [index("complaints_viewed_at_idx").on(table.viewedAt)]
);

export const complaintImages = pgTable(
	"complaint_images",
	{
		id: serial("id").primaryKey(),
		complaintId: integer("complaint_id")
			.notNull()
			.references(() => complaints.id, { onDelete: "cascade" }),
		mimeType: text("mime_type").notNull(),
		data: bytea("data").notNull(),
	},
	(table) => [index("complaint_images_complaint_id_idx").on(table.complaintId)]
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export const accountActionLogs = pgTable(
	"account_action_logs",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		accountId: uuid("account_id").notNull(),
		accountLogin: text("account_login").notNull(),
		action: text("action").notNull(),
		outcome: text("outcome").notNull().default("started"),
		createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
	},
	(table) => [index("account_action_logs_created_idx").on(table.createdAt, table.id)]
);

export const uploadedFiles = pgTable("uploaded_files", {
	id: uuid("id").defaultRandom().primaryKey(),
	objectKey: text("object_key").notNull(),
	fileName: text("file_name").notNull(),
	contentType: text("content_type").notNull(),
	checksum: text("checksum").notNull(),
	sizeBytes: integer("size_bytes").notNull(),
	purpose: text("purpose").notNull(),
	uploadedByUserId: uuid("uploaded_by_user_id")
		.notNull()
		.references(() => users.id, { onDelete: "restrict" }),
	createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const importSnapshots = pgTable(
	"import_snapshots",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		snapshotKind: snapshotKindEnum("snapshot_kind").notNull().default("demolition"),
		fileName: text("file_name").notNull(),
		fileType: snapshotSourceTypeEnum("file_type").notNull(),
		checksum: text("checksum").notNull(),
		importedByUserId: uuid("imported_by_user_id")
			.notNull()
			.references(() => users.id, { onDelete: "restrict" }),
		rowCount: integer("row_count").notNull().default(0),
		isActive: boolean("is_active").notNull().default(false),
		summary: jsonb("summary")
			.$type<{
				levels: string[];
				showDestinationRooms?: boolean;
				showZones?: boolean;
				sides: Array<{
					side: "dirty" | "clean";
					groupCount: number;
					roomCount: number;
				}>;
			}>()
			.notNull()
			.default({
				levels: [],
				sides: [],
			}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("import_snapshots_kind_active_idx").on(table.snapshotKind, table.isActive),
		uniqueIndex("import_snapshots_kind_single_active_unique")
			.on(table.snapshotKind, table.isActive)
			.where(sql`${table.isActive} = true`),
	]
);

export const cables = pgTable(
	"cables",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		externalKey: text("external_key").notNull(),
		cableLabel: text("cable_label").notNull(),
		cableMarking: text("cable_marking").notNull().default(""),
		cableJournal: text("cable_journal").notNull().default(""),
		cableNumber: text("cable_number").notNull().default(""),
		fromRoom: text("from_room").notNull().default(""),
		toRoom: text("to_room").notNull().default(""),
		progress: integer("progress").notNull().default(0),
		progressUpdatedByUserId: uuid("progress_updated_by_user_id").references(() => users.id, {
			onDelete: "set null",
		}),
		progressUpdatedAt: timestamp("progress_updated_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("cables_external_key_unique").on(table.externalKey),
		index("cables_label_idx").on(table.cableLabel),
	]
);

export const importedCableRows = pgTable(
	"imported_cable_rows",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		cableId: uuid("cable_id").references(() => cables.id, { onDelete: "set null" }),
		snapshotId: uuid("snapshot_id")
			.notNull()
			.references(() => importSnapshots.id, { onDelete: "cascade" }),
		sourceRowIndex: integer("source_row_index").notNull(),
		cableLabel: text("cable_label").notNull(),
		cableJournal: text("cable_journal").notNull().default(""),
		cableNumber: text("cable_number").notNull().default(""),
		repeatFrom: text("repeat_from").notNull().default(""),
		repeatTo: text("repeat_to").notNull().default(""),
		repeatKks: text("repeat_kks").notNull().default(""),
		fromRoom: text("from_room").notNull().default(""),
		fromLocation: text("from_location").notNull().default(""),
		fromEquipment: text("from_equipment").notNull().default(""),
		toRoom: text("to_room").notNull().default(""),
		threadLength: doublePrecision("thread_length").notNull().default(0),
		threadCount: integer("thread_count").notNull().default(0),
		totalLength: doublePrecision("total_length").notNull().default(0),
		level: text("level").notNull().default(""),
		levelOrder: doublePrecision("level_order").notNull().default(0),
		fromZone: text("from_zone").notNull().default(""),
		toZone: text("to_zone").notNull().default(""),
		graphSide: graphSideEnum("graph_side").notNull(),
		graphSubzone: graphSubzoneEnum("graph_subzone"),
		farthestShaft: integer("farthest_shaft"),
		shaftValues: jsonb("shaft_values")
			.$type<
				Array<{
					column: number;
					label: string;
					value: string;
					shaft: number;
				}>
			>()
			.notNull()
			.default([]),
		route: text("route").notNull().default(""),
		rawRow: jsonb("raw_row").$type<string[]>().notNull().default([]),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [index("imported_cable_rows_snapshot_id_idx").on(table.snapshotId)]
);

export const graphGroups = pgTable(
	"graph_groups",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		snapshotId: uuid("snapshot_id")
			.notNull()
			.references(() => importSnapshots.id, { onDelete: "cascade" }),
		groupKey: text("group_key").notNull(),
		graphSide: graphSideEnum("graph_side").notNull(),
		graphSubzone: graphSubzoneEnum("graph_subzone"),
		sourceZone: text("source_zone").notNull().default(""),
		level: text("level").notNull(),
		levelOrder: doublePrecision("level_order").notNull().default(0),
		primaryRooms: jsonb("primary_rooms").$type<string[]>().notNull().default([]),
		secondaryRooms: jsonb("secondary_rooms").$type<string[]>().notNull().default([]),
		cableCount: integer("cable_count").notNull().default(0),
		threadCount: integer("thread_count").notNull().default(0),
		totalLength: doublePrecision("total_length").notNull().default(0),
		noShaftThreads: integer("no_shaft_threads").notNull().default(0),
		shaft1Threads: integer("shaft1_threads").notNull().default(0),
		shaft2Threads: integer("shaft2_threads").notNull().default(0),
		shaft3Threads: integer("shaft3_threads").notNull().default(0),
		shaft4Threads: integer("shaft4_threads").notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("graph_groups_snapshot_sort_idx").on(
			table.snapshotId,
			table.levelOrder,
			table.graphSide,
			table.sourceZone
		),
		uniqueIndex("graph_groups_snapshot_group_key_unique").on(table.snapshotId, table.groupKey),
	]
);

export const graphGroupRooms = pgTable(
	"graph_group_rooms",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		snapshotId: uuid("snapshot_id")
			.notNull()
			.references(() => importSnapshots.id, { onDelete: "cascade" }),
		groupId: uuid("group_id")
			.notNull()
			.references(() => graphGroups.id, { onDelete: "cascade" }),
		roomName: text("room_name").notNull(),
		roomRole: roomRoleEnum("room_role").notNull(),
		sortOrder: integer("sort_order").notNull().default(0),
		cableCount: integer("cable_count").notNull().default(0),
		threadCount: integer("thread_count").notNull().default(0),
		totalLength: doublePrecision("total_length").notNull().default(0),
		progress: integer("progress").notNull().default(0),
		effectiveDate: date("effective_date", { mode: "string" }),
		updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
			onDelete: "set null",
		}),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("graph_group_rooms_snapshot_group_sort_idx").on(
			table.snapshotId,
			table.groupId,
			table.roomRole,
			table.sortOrder
		),
		uniqueIndex("graph_group_rooms_unique").on(table.groupId, table.roomRole, table.roomName),
	]
);

export const cableProgress = pgTable(
	"cable_progress",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		snapshotId: uuid("snapshot_id")
			.notNull()
			.references(() => importSnapshots.id, { onDelete: "cascade" }),
		groupId: uuid("group_id")
			.notNull()
			.references(() => graphGroups.id, { onDelete: "cascade" }),
		roomId: uuid("room_id")
			.notNull()
			.references(() => graphGroupRooms.id, { onDelete: "cascade" }),
		cableRowId: uuid("cable_row_id")
			.notNull()
			.references(() => importedCableRows.id, { onDelete: "cascade" }),
		progress: integer("progress").notNull().default(0),
		effectiveDate: date("effective_date", { mode: "string" }),
		updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
			onDelete: "set null",
		}),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("cable_progress_snapshot_room_idx").on(table.snapshotId, table.roomId),
		uniqueIndex("cable_progress_snapshot_cable_unique").on(table.snapshotId, table.cableRowId),
	]
);

export const manualGraphRooms = pgTable(
	"manual_graph_rooms",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		roomName: text("room_name").notNull(),
		sourceZone: text("source_zone").notNull(),
		level: text("level").notNull(),
		createdByUserId: uuid("created_by_user_id").references(() => users.id, {
			onDelete: "set null",
		}),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [uniqueIndex("manual_graph_rooms_unique").on(table.sourceZone, table.level, table.roomName)]
);

export const installationSnapshots = pgTable(
	"installation_snapshots",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		fileName: text("file_name").notNull(),
		fileType: snapshotSourceTypeEnum("file_type").notNull(),
		checksum: text("checksum").notNull(),
		importedByUserId: uuid("imported_by_user_id")
			.notNull()
			.references(() => users.id, { onDelete: "restrict" }),
		rowCount: integer("row_count").notNull().default(0),
		isActive: boolean("is_active").notNull().default(false),
		summary: jsonb("summary")
			.$type<{
				groupCount: number;
				kksCount: number;
				cableCount?: number;
				mechanismCount?: number;
				baseMatchedCount?: number;
				baseDoneCount?: number;
				importComments?: InstallationImportComment[];
			}>()
			.notNull()
			.default({
				groupCount: 0,
				kksCount: 0,
			}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("installation_snapshots_active_idx").on(table.isActive),
		uniqueIndex("installation_snapshots_single_active_unique")
			.on(table.isActive)
			.where(sql`${table.isActive} = true`),
	]
);

export const installationKksGroups = pgTable(
	"installation_kks_groups",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		snapshotId: uuid("snapshot_id")
			.notNull()
			.references(() => installationSnapshots.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		sourceSheet: text("source_sheet").notNull().default(""),
		sortOrder: integer("sort_order").notNull().default(0),
		kksCount: integer("kks_count").notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("installation_kks_groups_snapshot_sort_idx").on(table.snapshotId, table.sortOrder),
		uniqueIndex("installation_kks_groups_snapshot_name_unique").on(table.snapshotId, table.name),
	]
);

export const installationKksItems = pgTable(
	"installation_kks_items",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		snapshotId: uuid("snapshot_id")
			.notNull()
			.references(() => installationSnapshots.id, { onDelete: "cascade" }),
		groupId: uuid("group_id")
			.notNull()
			.references(() => installationKksGroups.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		itemType: installationKksItemTypeEnum("item_type").notNull().default("cable"),
		sourceSheet: text("source_sheet").notNull().default(""),
		sourceRowIndex: integer("source_row_index").notNull().default(0),
		sourceColumnIndex: integer("source_column_index").notNull().default(0),
		sourceColumnLabel: text("source_column_label").notNull().default(""),
		matchedInCableBase: boolean("matched_in_cable_base").notNull().default(false),
		sortOrder: integer("sort_order").notNull().default(0),
		isDone: boolean("is_done").notNull().default(false),
		revision: integer("revision").notNull().default(1),
		updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
			onDelete: "set null",
		}),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("installation_kks_items_snapshot_group_sort_idx").on(
			table.snapshotId,
			table.groupId,
			table.sortOrder
		),
		uniqueIndex("installation_kks_items_group_name_unique").on(table.groupId, table.name),
	]
);

export const installationPendingChanges = pgTable(
	"installation_pending_changes",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		clientMutationId: text("client_mutation_id").notNull(),
		snapshotId: uuid("snapshot_id")
			.notNull()
			.references(() => installationSnapshots.id, { onDelete: "cascade" }),
		groupId: uuid("group_id")
			.notNull()
			.references(() => installationKksGroups.id, { onDelete: "cascade" }),
		kksItemId: uuid("kks_item_id")
			.notNull()
			.references(() => installationKksItems.id, { onDelete: "cascade" }),
		userId: uuid("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "restrict" }),
		userLogin: text("user_login").notNull(),
		baseDone: boolean("base_done").notNull(),
		desiredDone: boolean("desired_done").notNull(),
		serverDone: boolean("server_done").notNull(),
		hasConflict: boolean("has_conflict").notNull().default(false),
		resolvedDone: boolean("resolved_done"),
		status: installationPendingStatusEnum("status").notNull().default("pending"),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("installation_pending_changes_status_group_idx").on(table.status, table.groupId),
		index("installation_pending_changes_snapshot_status_idx").on(table.snapshotId, table.status),
		uniqueIndex("installation_pending_changes_client_mutation_unique").on(table.clientMutationId),
	]
);

export const priorityRoomLists = pgTable(
	"priority_room_lists",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		snapshotId: uuid("snapshot_id").references(() => importSnapshots.id, { onDelete: "set null" }),
		authorName: text("author_name").notNull(),
		fileName: text("file_name").notNull(),
		fileType: text("file_type").notNull(),
		title: text("title").notNull().default(""),
		priority: text("priority").notNull().default("normal"),
		taskCode: text("task_code"),
		parentListId: uuid("parent_list_id").references((): AnyPgColumn => priorityRoomLists.id, {
			onDelete: "set null",
		}),
		deadline: date("deadline", { mode: "string" }),
		roomCount: integer("room_count").notNull().default(0),
		sourceChecksum: text("source_checksum"),
		senderDepartment: userDepartmentEnum("sender_department").notNull().default("tai"),
		recipientDepartment: userDepartmentEnum("recipient_department"),
		responsibleUserId: uuid("responsible_user_id").references(() => users.id, { onDelete: "set null" }),
		acceptedAt: timestamp("accepted_at", { withTimezone: true }),
		completedAt: timestamp("completed_at", { withTimezone: true }),
		verifiedAt: timestamp("verified_at", { withTimezone: true }),
		status: priorityListKanbanStatusEnum("status").notNull().default("formed"),
		statusUpdatedByUserId: uuid("status_updated_by_user_id").references(() => users.id, {
			onDelete: "set null",
		}),
		statusUpdatedAt: timestamp("status_updated_at", { withTimezone: true }),
		importedByUserId: uuid("imported_by_user_id")
			.notNull()
			.references(() => users.id, { onDelete: "restrict" }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("priority_room_lists_snapshot_created_idx").on(table.snapshotId, table.createdAt),
		index("priority_room_lists_status_created_idx").on(table.status, table.createdAt),
		uniqueIndex("priority_room_lists_source_checksum_unique").on(table.sourceChecksum),
	]
);

export const cableListItems = pgTable(
	"cable_list_items",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		listId: uuid("list_id")
			.notNull()
			.references(() => priorityRoomLists.id, { onDelete: "cascade" }),
		cableId: uuid("cable_id")
			.notNull()
			.references(() => cables.id, { onDelete: "restrict" }),
		sourceRowIndex: integer("source_row_index").notNull().default(0),
		importedProgress: integer("imported_progress"),
		isCompleted: boolean("is_completed").notNull().default(false),
		completedAt: timestamp("completed_at", { withTimezone: true }),
		completedByUserId: uuid("completed_by_user_id").references(() => users.id, { onDelete: "set null" }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("cable_list_items_list_idx").on(table.listId),
		index("cable_list_items_cable_idx").on(table.cableId),
		uniqueIndex("cable_list_items_list_cable_unique").on(table.listId, table.cableId),
	]
);

export const taskComments = pgTable(
	"task_comments",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		listId: uuid("list_id")
			.notNull()
			.references(() => priorityRoomLists.id, { onDelete: "cascade" }),
		content: text("content").notNull(),
		createdByUserId: uuid("created_by_user_id")
			.notNull()
			.references(() => users.id, { onDelete: "restrict" }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [index("task_comments_list_created_idx").on(table.listId, table.createdAt)]
);

export const taskEvents = pgTable(
	"task_events",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		listId: uuid("list_id")
			.notNull()
			.references(() => priorityRoomLists.id, { onDelete: "cascade" }),
		eventType: text("event_type").notNull(),
		message: text("message").notNull(),
		payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
		actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
		revertedAt: timestamp("reverted_at", { withTimezone: true }),
		revertedByUserId: uuid("reverted_by_user_id").references(() => users.id, { onDelete: "set null" }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [index("task_events_list_created_idx").on(table.listId, table.createdAt)]
);

export const notifications = pgTable(
	"notifications",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		userId: uuid("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		listId: uuid("list_id").references(() => priorityRoomLists.id, { onDelete: "cascade" }),
		remarkId: uuid("remark_id"),
		type: text("type").notNull(),
		message: text("message").notNull(),
		dedupeKey: text("dedupe_key").notNull(),
		readAt: timestamp("read_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("notifications_user_created_idx").on(table.userId, table.createdAt),
		uniqueIndex("notifications_dedupe_unique").on(table.dedupeKey),
	]
);

export const remarks = pgTable(
	"remarks",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		targetType: remarkTargetTypeEnum("target_type").notNull(),
		targetId: uuid("target_id").notNull(),
		content: text("content").notNull(),
		comment: text("comment"),
		listId: uuid("list_id").references(() => priorityRoomLists.id, { onDelete: "set null" }),
		assignedDepartment: userDepartmentEnum("assigned_department"),
		assignedUserId: uuid("assigned_user_id").references(() => users.id, { onDelete: "set null" }),
		stage: priorityListKanbanStatusEnum("stage"),
		status: remarkStatusEnum("status").notNull().default("open"),
		createdByUserId: uuid("created_by_user_id")
			.notNull()
			.references(() => users.id, { onDelete: "restrict" }),
		resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id, { onDelete: "set null" }),
		resolvedAt: timestamp("resolved_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("remarks_target_idx").on(table.targetType, table.targetId),
		index("remarks_status_created_idx").on(table.status, table.createdAt),
	]
);

export const remarkCableItems = pgTable(
	"remark_cable_items",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		remarkId: uuid("remark_id")
			.notNull()
			.references(() => remarks.id, { onDelete: "cascade" }),
		cableId: uuid("cable_id")
			.notNull()
			.references(() => cables.id, { onDelete: "restrict" }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("remark_cable_items_cable_idx").on(table.cableId),
		uniqueIndex("remark_cable_items_remark_cable_unique").on(table.remarkId, table.cableId),
	]
);

export const priorityRoomEntries = pgTable(
	"priority_room_entries",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		listId: uuid("list_id")
			.notNull()
			.references(() => priorityRoomLists.id, { onDelete: "cascade" }),
		snapshotId: uuid("snapshot_id")
			.notNull()
			.references(() => importSnapshots.id, { onDelete: "cascade" }),
		roomName: text("room_name").notNull(),
		normalizedRoomName: text("normalized_room_name").notNull(),
		sortOrder: integer("sort_order").notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("priority_room_entries_snapshot_room_idx").on(table.snapshotId, table.normalizedRoomName),
		uniqueIndex("priority_room_entries_list_room_unique").on(table.listId, table.normalizedRoomName),
	]
);

export const priorityRoomKanbanStates = pgTable(
	"priority_room_kanban_states",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		snapshotId: uuid("snapshot_id")
			.notNull()
			.references(() => importSnapshots.id, { onDelete: "cascade" }),
		roomId: uuid("room_id")
			.notNull()
			.references(() => graphGroupRooms.id, { onDelete: "cascade" }),
		status: priorityRoomKanbanStatusEnum("status").notNull().default("in_progress"),
		updatedByUserId: uuid("updated_by_user_id")
			.notNull()
			.references(() => users.id, { onDelete: "restrict" }),
		checkedByUserId: uuid("checked_by_user_id").references(() => users.id, { onDelete: "set null" }),
		checkedAt: timestamp("checked_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("priority_room_kanban_states_snapshot_status_idx").on(table.snapshotId, table.status),
		uniqueIndex("priority_room_kanban_states_snapshot_room_unique").on(table.snapshotId, table.roomId),
	]
);

export const changeAuditLogs = pgTable(
	"change_audit_logs",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		snapshotId: uuid("snapshot_id").references(() => importSnapshots.id, {
			onDelete: "set null",
		}),
		groupId: uuid("group_id").references(() => graphGroups.id, {
			onDelete: "set null",
		}),
		roomId: uuid("room_id").references(() => graphGroupRooms.id, {
			onDelete: "set null",
		}),
		roomName: text("room_name").notNull(),
		userId: uuid("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "restrict" }),
		userLogin: text("user_login").notNull(),
		changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
		effectiveDate: date("effective_date", { mode: "string" }).notNull(),
		isBackdated: boolean("is_backdated").notNull().default(false),
		oldProgress: integer("old_progress").notNull(),
		newProgress: integer("new_progress").notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("change_audit_logs_changed_at_idx").on(table.changedAt),
		index("change_audit_logs_effective_date_idx").on(table.effectiveDate),
		index("change_audit_logs_backdated_effective_changed_idx").on(
			table.isBackdated,
			table.effectiveDate,
			table.changedAt
		),
	]
);

export const cableChangeAuditLogs = pgTable(
	"cable_change_audit_logs",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		snapshotId: uuid("snapshot_id").references(() => importSnapshots.id, {
			onDelete: "set null",
		}),
		groupId: uuid("group_id").references(() => graphGroups.id, {
			onDelete: "set null",
		}),
		roomId: uuid("room_id").references(() => graphGroupRooms.id, {
			onDelete: "set null",
		}),
		cableRowId: uuid("cable_row_id").references(() => importedCableRows.id, {
			onDelete: "set null",
		}),
		roomName: text("room_name").notNull(),
		cableLabel: text("cable_label").notNull(),
		shaft: integer("shaft").notNull().default(0),
		userId: uuid("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "restrict" }),
		userLogin: text("user_login").notNull(),
		changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
		effectiveDate: date("effective_date", { mode: "string" }).notNull(),
		isBackdated: boolean("is_backdated").notNull().default(false),
		oldProgress: integer("old_progress").notNull(),
		newProgress: integer("new_progress").notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("cable_change_audit_logs_changed_at_idx").on(table.changedAt),
		index("cable_change_audit_logs_effective_date_idx").on(table.effectiveDate),
		index("cable_change_audit_logs_backdated_effective_changed_idx").on(
			table.isBackdated,
			table.effectiveDate,
			table.changedAt
		),
		index("cable_change_audit_logs_cable_row_idx").on(table.cableRowId),
	]
);

export type ImportSnapshot = typeof importSnapshots.$inferSelect;
export type ImportedCableRow = typeof importedCableRows.$inferSelect;
export type Cable = typeof cables.$inferSelect;
export type GraphGroup = typeof graphGroups.$inferSelect;
export type GraphGroupRoom = typeof graphGroupRooms.$inferSelect;
export type CableProgress = typeof cableProgress.$inferSelect;
export type ManualGraphRoom = typeof manualGraphRooms.$inferSelect;
export type InstallationSnapshot = typeof installationSnapshots.$inferSelect;
export type InstallationKksGroup = typeof installationKksGroups.$inferSelect;
export type InstallationKksItem = typeof installationKksItems.$inferSelect;
export type InstallationPendingChange = typeof installationPendingChanges.$inferSelect;
export type PriorityRoomList = typeof priorityRoomLists.$inferSelect;
export type CableListItem = typeof cableListItems.$inferSelect;
export type TaskComment = typeof taskComments.$inferSelect;
export type TaskEvent = typeof taskEvents.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type PriorityRoomEntry = typeof priorityRoomEntries.$inferSelect;
export type PriorityRoomKanbanState = typeof priorityRoomKanbanStates.$inferSelect;
export type Remark = typeof remarks.$inferSelect;
export type RemarkCableItem = typeof remarkCableItems.$inferSelect;
export type ChangeAuditLog = typeof changeAuditLogs.$inferSelect;
export type CableChangeAuditLog = typeof cableChangeAuditLogs.$inferSelect;
