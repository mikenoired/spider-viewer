"use client";

import { useRouter } from "@tanstack/react-router";
import { ClipboardListIcon, LoaderCircleIcon, MessageSquarePlusIcon, UserIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { AuthSession, UserDepartment } from "@/lib/auth/shared";
import { departmentLabels } from "@/lib/auth/shared";
import {
	createKanbanRemark,
	createTaskComment,
	getKanbanTaskData,
	getMyNotifications,
	getTaskRecipients,
	revertKanbanTaskEvent,
	splitKanbanTask,
	transitionKanbanTask,
	updateTaskItemCompletion,
} from "@/lib/cable-map/functions";
import {
	type PriorityListKanbanStatus,
	type PriorityRoomListView,
	taskPriorities,
} from "@/lib/cable-map/shared";

import { RemarkDetails } from "./remark-details";
import { TaskAttachments } from "./task-attachments";

const columns: Array<{
	status: PriorityListKanbanStatus;
	title: string;
	description: string;
	className: string;
}> = [
	{
		status: "formed",
		title: "Задачи заказчика",
		description: "ТАИ сформировал задачу",
		className: "border-slate-300 bg-slate-500/5 dark:border-slate-700 dark:bg-slate-400/10",
	},
	{
		status: "in_progress",
		title: "В монтаже",
		description: "ЭСКМ выполняет работы",
		className: "border-sky-300 bg-sky-500/5 dark:border-sky-800 dark:bg-sky-400/10",
	},
	{
		status: "curator_review",
		title: "На проверку куратору",
		description: "Ожидает проверки ТАИ",
		className: "border-violet-300 bg-violet-500/5 dark:border-violet-800 dark:bg-violet-400/10",
	},
	{
		status: "adjustment",
		title: "Список в наладке",
		description: "Доработка или наладка",
		className: "border-amber-300 bg-amber-500/5 dark:border-amber-800 dark:bg-amber-400/10",
	},
	{
		status: "done",
		title: "Список выполнен",
		description: "Можно писать акт",
		className: "border-emerald-300 bg-emerald-500/5 dark:border-emerald-800 dark:bg-emerald-400/10",
	},
];

const departments: UserDepartment[] = ["tai", "skm", "commissioning", "curator"];
type TaskAction = "move" | "accept" | "complete" | "confirm" | "return";
type ActionItem = { action: TaskAction; label: string; status?: PriorityListKanbanStatus };

function getPriorityRank(priority: PriorityRoomListView["priority"]) {
	const rank = taskPriorities.indexOf(priority);
	return rank === -1 ? taskPriorities.indexOf("normal") : rank;
}

function getDisplayFileName(fileName?: string | null) {
	return fileName?.replace(/\s*\(демо\)\s*$/iu, "") || "Карточка списка";
}

function getActions(list: PriorityRoomListView, session: AuthSession): ActionItem[] {
	if (session.role === "super-admin")
		return columns
			.filter((column) => column.status !== list.status)
			.map((column) => ({ action: "move", status: column.status, label: column.title }));
	if (session.department === "skm" && list.status === "formed")
		return [{ action: "accept" as const, label: "Взять в работу" }];
	if (
		session.department === "skm" &&
		list.status === "in_progress" &&
		list.responsibleLogin === session.login
	)
		return [{ action: "complete" as const, label: "Передать смонтированные кабели куратору" }];
	if ((session.department === "tai" || session.department === "curator") && list.status === "curator_review")
		return [
			{ action: "confirm" as const, label: "Подтвердить" },
			{ action: "return" as const, label: "Вернуть на доработку" },
		];
	if (session.department === "commissioning" && list.status === "adjustment")
		return [{ action: "move" as const, status: "done" as const, label: "Завершить наладку" }];
	return [];
}

function ListCard({
	list,
	session,
	pending,
	onTransition,
	onOpen,
}: {
	list: PriorityRoomListView;
	session: AuthSession;
	pending: boolean;
	onTransition: (list: PriorityRoomListView, action: TaskAction, status?: PriorityListKanbanStatus) => void;
	onOpen: (list: PriorityRoomListView) => void;
}) {
	const actions = getActions(list, session);
	return (
		<div
			id={`kanban-task-${list.id}`}
			className={`min-w-0 rounded-lg border bg-background p-3 shadow-sm ${
				list.priority === "high"
					? "border-red-400"
					: list.priority === "low"
						? "border-blue-300"
						: "border-amber-300"
			}`}>
			<div className="flex items-start justify-between gap-2">
				<div className="min-w-0 flex-1">
					<div className="truncate text-sm font-semibold">
						{list.taskCode ? `${list.taskCode} · ` : ""}
						{list.title}
					</div>
					<div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
						<UserIcon className="size-3.5 shrink-0" />
						<span className="truncate">Автор: {list.authorName}</span>
					</div>
				</div>
				<Badge variant="outline" className="shrink-0">
					{list.roomCount}
				</Badge>
			</div>
			<div className="mt-2 grid grid-cols-1 gap-1 text-xs wrap-anywhere text-muted-foreground">
				<span>
					Приоритет: {list.priority === "high" ? "высокий" : list.priority === "low" ? "низкий" : "обычный"}
				</span>
				<span>
					Прогресс: {list.completedItemCount} из {list.roomCount}
				</span>
				{list.parentListId ? <span>Часть исходной карточки</span> : null}
				<span>Отправитель: {departmentLabels[list.senderDepartment]}</span>
				<span>Получатель: {list.recipientDepartment ? departmentLabels[list.recipientDepartment] : "—"}</span>
				<span>Ответственный: {list.responsibleLogin ?? "не назначен"}</span>
				<span>
					Комментариев: {list.commentCount} · замечаний: {list.remarkCount}
				</span>
			</div>
			<div className="mt-3 flex flex-wrap gap-1">
				<Button type="button" size="sm" variant="secondary" onClick={() => onOpen(list)}>
					Открыть
				</Button>
				{actions.map((item) => (
					<Button
						key={`${item.action}:${item.status ?? ""}`}
						type="button"
						size="sm"
						variant="outline"
						className="h-auto min-h-7 max-w-full py-1 wrap-anywhere whitespace-normal"
						disabled={pending}
						onClick={() => onTransition(list, item.action, item.status)}>
						{pending ? <LoaderCircleIcon className="animate-spin" /> : null}
						{item.label}
					</Button>
				))}
			</div>
		</div>
	);
}

function TaskDialog({
	list,
	session,
	onClose,
}: {
	list: PriorityRoomListView | null;
	session: AuthSession;
	onClose: () => void;
}) {
	const router = useRouter();
	const [task, setTask] = useState<Awaited<ReturnType<typeof getKanbanTaskData>> | null>(null);
	const [recipients, setRecipients] = useState<Awaited<ReturnType<typeof getTaskRecipients>>>([]);
	const [comment, setComment] = useState("");
	const [remark, setRemark] = useState("");
	const [remarkComment, setRemarkComment] = useState("");
	const [selectedCableIds, setSelectedCableIds] = useState<string[]>([]);
	const [applyToAll, setApplyToAll] = useState(false);
	const [rejectedCableIds, setRejectedCableIds] = useState<string[]>([]);
	const [splitRemark, setSplitRemark] = useState("");
	const [department, setDepartment] = useState<UserDepartment>("skm");
	const [assignedUserId, setAssignedUserId] = useState("");
	const [pending, setPending] = useState(false);

	useEffect(() => {
		if (!list) return;
		setTask(null);
		void Promise.all([getKanbanTaskData({ data: list.id }), getTaskRecipients()])
			.then(([nextTask, nextRecipients]) => {
				setTask(nextTask);
				setRecipients(nextRecipients);
			})
			.catch((error) => toast.error(error instanceof Error ? error.message : "Не удалось открыть карточку."));
	}, [list]);

	async function refresh() {
		if (!list) return;
		const nextTask = await getKanbanTaskData({ data: list.id });
		setTask(nextTask);
		await router.invalidate();
	}
	async function addComment() {
		if (!list || !comment.trim() || pending) return;
		setPending(true);
		try {
			await createTaskComment({ data: { listId: list.id, content: comment } });
			setComment("");
			await refresh();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось сохранить комментарий.");
		} finally {
			setPending(false);
		}
	}
	async function addRemark() {
		if (!list || !remark.trim() || pending) return;
		setPending(true);
		try {
			await createKanbanRemark({
				data: {
					listId: list.id,
					cableIds: selectedCableIds,
					applyToAll,
					content: remark,
					comment: remarkComment,
					assignedDepartment: department,
					assignedUserId: assignedUserId || undefined,
				},
			});
			setRemark("");
			setRemarkComment("");
			await refresh();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось создать замечание.");
		} finally {
			setPending(false);
		}
	}
	async function setItemCompleted(cableId: string, isCompleted: boolean) {
		if (!list || pending) return;
		setPending(true);
		try {
			await updateTaskItemCompletion({ data: { listId: list.id, cableId, isCompleted } });
			await refresh();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось изменить позицию.");
		} finally {
			setPending(false);
		}
	}
	async function splitList() {
		if (!list || rejectedCableIds.length === 0 || pending) return;
		setPending(true);
		try {
			await splitKanbanTask({
				data: { listId: list.id, rejectedCableIds, remark: splitRemark || undefined },
			});
			toast.success("Список разделён: принятая часть передана в наладку.");
			setRejectedCableIds([]);
			setSplitRemark("");
			await refresh();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось разделить список.");
		} finally {
			setPending(false);
		}
	}
	async function revertEvent(eventId: string) {
		if (!list || pending) return;
		setPending(true);
		try {
			await revertKanbanTaskEvent({ data: { listId: list.id, eventId } });
			toast.success("Действие отменено отдельной записью в журнале.");
			await refresh();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось отменить действие.");
		} finally {
			setPending(false);
		}
	}

	return (
		<Dialog open={Boolean(list)} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-none grid-cols-1 overflow-y-auto wrap-anywhere sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)] lg:max-w-5xl xl:max-w-6xl">
				<DialogHeader>
					<DialogTitle className="pr-8">{getDisplayFileName(list?.fileName)}</DialogTitle>
					<DialogDescription>
						Состояние задачи, кабели, комментарии, замечания и история сохраняются на сервере.
					</DialogDescription>
				</DialogHeader>
				{task ? (
					<div className="grid grid-cols-1 gap-4">
						<div className="grid gap-2 rounded-lg border p-3 text-sm sm:grid-cols-2">
							<span>Статус: {columns.find((column) => column.status === task.list.status)?.title}</span>
							<span>Карточка: {task.list.taskCode ?? "—"}</span>
							<span>Автор: {task.list.authorName}</span>
							<span>Исходный файл: {getDisplayFileName(task.list.fileName)}</span>
							<span>Отправитель: {departmentLabels[task.list.senderDepartment]}</span>
							<span>
								Получатель:{" "}
								{task.list.recipientDepartment ? departmentLabels[task.list.recipientDepartment] : "—"}
							</span>
						</div>
						<TaskAttachments
							listId={task.list.id}
							status={task.list.status}
							session={session}
							attachments={task.attachments}
							onChange={refresh}
						/>
						{task.parent || task.children.length > 0 ? (
							<div className="rounded-lg border p-3 text-sm">
								<b>Нитка карточки:</b>{" "}
								{task.parent ? `исходная ${task.parent.taskCode ?? task.parent.id.slice(0, 8)} · ` : ""}
								{task.children.length > 0
									? `дочерние: ${task.children.map((child) => child.taskCode ?? child.id.slice(0, 8)).join(", ")}`
									: "без дочерних частей"}
							</div>
						) : null}
						<section className="grid gap-2">
							<h3 className="font-medium">Кабели ({task.items.length})</h3>
							<CableGroups
								items={task.items}
								pending={pending}
								canEdit={
									task.list.status === "in_progress" &&
									(session.role === "super-admin" ||
										(session.department === "skm" && task.list.responsibleUserId === session.id))
								}
								onChange={setItemCompleted}
							/>
						</section>
						{(session.department === "tai" ||
							session.department === "curator" ||
							session.role === "super-admin") &&
						task.list.status === "curator_review" ? (
							<section className="grid gap-2 rounded-lg border p-3">
								<h3 className="font-medium">Частичная приёмка</h3>
								<p className="text-sm text-muted-foreground">
									Отметьте непринимаемые позиции: остальные будут переданы дочерней карточкой в наладку.
								</p>
								<div className="max-h-40 overflow-auto text-sm">
									{task.items.map((item) => (
										<label key={item.id} className="flex items-center gap-2 py-1">
											<input
												type="checkbox"
												checked={rejectedCableIds.includes(item.cableId)}
												onChange={(event) =>
													setRejectedCableIds((current) =>
														event.target.checked
															? [...current, item.cableId]
															: current.filter((id) => id !== item.cableId)
													)
												}
											/>
											{item.cableLabel}
										</label>
									))}
								</div>
								<textarea
									className="min-h-16 rounded-md border bg-background p-2"
									value={splitRemark}
									onChange={(event) => setSplitRemark(event.target.value)}
									placeholder="Замечание к возвращённым позициям (необязательно)"
								/>
								<Button
									type="button"
									className="w-fit"
									disabled={
										pending || rejectedCableIds.length === 0 || rejectedCableIds.length === task.items.length
									}
									onClick={() => void splitList()}>
									Разделить список
								</Button>
							</section>
						) : null}
						<section className="grid gap-2">
							<h3 className="font-medium">Комментарий</h3>
							<textarea
								className="min-h-20 rounded-md border bg-background p-2"
								value={comment}
								onChange={(event) => setComment(event.target.value)}
								placeholder="Напишите комментарий к списку"
							/>
							<Button
								type="button"
								className="w-fit"
								disabled={!comment.trim() || pending}
								onClick={() => void addComment()}>
								Добавить комментарий
							</Button>
							{task.comments.map((item) => (
								<div key={item.id} className="rounded border p-2 text-sm">
									<b>{item.login}</b> · {new Date(item.createdAt).toLocaleString("ru-RU")}
									<div className="whitespace-pre-wrap">{item.content}</div>
								</div>
							))}
						</section>
						<section className="grid gap-2">
							<h3 className="font-medium">Новое замечание</h3>
							<textarea
								className="min-h-20 rounded-md border bg-background p-2"
								value={remark}
								onChange={(event) => setRemark(event.target.value)}
								placeholder="Опишите проблему"
							/>
							<label className="grid gap-1 text-sm">
								<span>Комментарий к замечанию (необязательно)</span>
								<textarea
									className="min-h-16 rounded-md border bg-background p-2"
									maxLength={4000}
									value={remarkComment}
									onChange={(event) => setRemarkComment(event.target.value)}
								/>
							</label>
							<div className="grid gap-2 sm:grid-cols-3">
								<label className="flex items-center gap-2 text-sm">
									<input
										type="checkbox"
										checked={applyToAll}
										onChange={(event) => setApplyToAll(event.target.checked)}
									/>
									Применить ко всем
								</label>
								<select
									className="h-9 min-w-0 rounded-md border bg-background px-2"
									value={department}
									onChange={(event) => setDepartment(event.target.value as UserDepartment)}>
									{departments.map((item) => (
										<option key={item} value={item}>
											{departmentLabels[item]}
										</option>
									))}
								</select>
								<select
									className="h-9 min-w-0 rounded-md border bg-background px-2"
									value={assignedUserId}
									onChange={(event) => setAssignedUserId(event.target.value)}>
									<option value="">Всем подразделениям</option>
									{recipients
										.filter((item) => item.department === department)
										.map((item) => (
											<option key={item.id} value={item.id}>
												{item.login}
											</option>
										))}
								</select>
							</div>
							<div className="max-h-32 overflow-auto rounded border p-2 text-sm">
								<div className="mb-1 text-muted-foreground">Позиции замечания (можно несколько):</div>
								{task.items.map((item) => (
									<label key={item.cableId} className="inline-flex max-w-full items-center gap-1 py-1 pr-3">
										<input
											type="checkbox"
											disabled={applyToAll}
											checked={selectedCableIds.includes(item.cableId)}
											onChange={(event) =>
												setSelectedCableIds((current) =>
													event.target.checked
														? [...current, item.cableId]
														: current.filter((id) => id !== item.cableId)
												)
											}
										/>
										{item.cableLabel}
									</label>
								))}
							</div>
							<Button
								type="button"
								className="w-fit"
								disabled={!remark.trim() || pending}
								onClick={() => void addRemark()}>
								<MessageSquarePlusIcon />
								Создать замечание
							</Button>
							{task.remarks.map((item) => (
								<div key={item.id} className="rounded border p-2 text-sm">
									<p className="whitespace-pre-wrap">{item.content}</p>
									{item.comment ? <p className="mt-1 whitespace-pre-wrap">{item.comment}</p> : null}
									{item.cableIds.length > 0 ? (
										<div className="text-muted-foreground">Позиций: {item.cableIds.length}</div>
									) : null}
								</div>
							))}
						</section>
						{session.role === "super-admin" ? (
							<section className="grid gap-2">
								<h3 className="font-medium">История</h3>
								{task.events.map((item) => (
									<div
										key={item.id}
										className="flex items-start justify-between gap-2 text-sm text-muted-foreground">
										<span className="min-w-0">
											{new Date(item.createdAt).toLocaleString("ru-RU")} — {item.message}
											{item.revertedAt ? " (отменено)" : ""}
										</span>
										{session.role === "super-admin" &&
										!item.revertedAt &&
										item.eventType !== "created" &&
										[
											"accept",
											"complete",
											"confirm",
											"return",
											"move",
											"item_completion",
											"split",
											"split_created",
										].includes(item.eventType) ? (
											<Button
												type="button"
												size="sm"
												variant="ghost"
												disabled={pending}
												onClick={() => void revertEvent(item.id)}>
												Отменить
											</Button>
										) : null}
									</div>
								))}
							</section>
						) : null}
					</div>
				) : (
					<div className="flex items-center gap-2 text-sm text-muted-foreground">
						<LoaderCircleIcon className="animate-spin" />
						Загружаем карточку…
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}

type GroupedCable = Awaited<ReturnType<typeof getKanbanTaskData>>["items"][number];

function CableGroups({
	items,
	pending,
	canEdit,
	onChange,
}: {
	items: GroupedCable[];
	pending: boolean;
	canEdit: boolean;
	onChange: (id: string, value: boolean) => Promise<void>;
}) {
	const floors = new Map<string, { order: number; rooms: Map<string, GroupedCable[]> }>();
	for (const item of items) {
		const level = item.level || "Этаж не определён";
		const floor = floors.get(level) ?? { order: item.levelOrder, rooms: new Map<string, GroupedCable[]>() };
		floors.set(level, floor);
		const room = item.room || "Помещение не определено";
		const cables = floor.rooms.get(room) ?? [];
		cables.push(item);
		floor.rooms.set(room, cables);
	}
	return (
		<div className="max-h-80 overflow-auto rounded border">
			{[...floors]
				.sort((a, b) => b[1].order - a[1].order || a[0].localeCompare(b[0], "ru"))
				.map(([level, floor]) => (
					<details key={level} className="border-b px-2 py-1">
						<summary className="cursor-pointer">
							Этаж {level} · {floor.rooms.size} помещ.
						</summary>
						{[...floor.rooms]
							.sort(([a], [b]) => a.localeCompare(b, "ru", { numeric: true }))
							.map(([room, cables]) => (
								<details key={room} className="ml-3 py-1">
									<summary className="cursor-pointer">
										Помещение {room} · {cables.length} каб.
									</summary>
									<ul className="pl-4">
										{cables.map((item) => (
											<li key={item.id} className="flex flex-wrap gap-2 border-b py-1 text-sm">
												{canEdit ? (
													<input
														type="checkbox"
														checked={item.isCompleted}
														disabled={pending}
														aria-label={`Выполнено монтажем, ${item.cableLabel}`}
														onChange={(event) => void onChange(item.cableId, event.target.checked)}
													/>
												) : null}
												<b>{item.cableLabel}</b>
												<span>
													{item.cableJournal} {item.cableNumber}
												</span>
												{item.isCompleted ? <span>Выполнено монтажем</span> : null}
											</li>
										))}
									</ul>
								</details>
							))}
					</details>
				))}
		</div>
	);
}

export function InstallationKanbanBoard({
	lists,
	session,
}: {
	lists: PriorityRoomListView[];
	session: AuthSession;
}) {
	const router = useRouter();
	const [pendingListId, setPendingListId] = useState<string | null>(null);
	const [selectedList, setSelectedList] = useState<PriorityRoomListView | null>(null);
	const [notifications, setNotifications] = useState<Awaited<ReturnType<typeof getMyNotifications>>>([]);
	const listsByStatus = useMemo(
		() =>
			Object.fromEntries(
				columns.map((column) => [
					column.status,
					lists
						.filter((list) => list.status === column.status)
						.sort((a, b) => getPriorityRank(a.priority) - getPriorityRank(b.priority)),
				])
			) as Record<PriorityListKanbanStatus, PriorityRoomListView[]>,
		[lists]
	);

	useEffect(() => {
		void getMyNotifications()
			.then(setNotifications)
			.catch(() => undefined);
	}, []);

	useEffect(() => {
		const taskId = window.location.hash.replace("#kanban-task-", "");
		if (!taskId || taskId === window.location.hash) return;
		const target = lists.find((list) => list.id === taskId);
		if (target) setSelectedList(target);
	}, [lists]);

	async function transition(
		list: PriorityRoomListView,
		action: "move" | "accept" | "complete" | "confirm" | "return",
		status?: PriorityListKanbanStatus
	) {
		if (pendingListId) return;
		setPendingListId(list.id);
		try {
			await transitionKanbanTask({ data: { listId: list.id, action, status } });
			await router.invalidate();
			toast.success("Статус задачи обновлён.");
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось изменить статус задачи.");
		} finally {
			setPendingListId(null);
		}
	}

	return (
		<>
			<Card id="kanban" className="min-w-0">
				<CardHeader className="grid-cols-1 wrap-anywhere">
					<CardTitle className="flex items-center gap-2">
						<ClipboardListIcon className="size-4" />
						Kanban списков кабелей
					</CardTitle>
					<CardDescription>
						Доска хранит задачи независимо от активного снимка карты. Переходы дополнительно проверяются на
						сервере по роли и подразделению.
					</CardDescription>
					{notifications.length > 0 ? (
						<div className="mt-2 grid grid-cols-1 gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
							<div className="font-medium">Уведомления</div>
							{notifications.slice(0, 5).map((notification) => {
								if (notification.type === "remark_assigned") {
									return notification.remarkId ? (
										<RemarkDetails
											key={notification.id}
											remarkId={notification.remarkId}
											label={notification.message}
											className="rounded border bg-background p-2"
										/>
									) : (
										<div key={notification.id}>Замечание недоступно.</div>
									);
								}

								const target = notification.listId
									? lists.find((list) => list.id === notification.listId)
									: null;

								return target ? (
									<Button
										key={notification.id}
										type="button"
										variant="ghost"
										className="h-auto justify-start whitespace-normal px-0 text-left"
										onClick={() => setSelectedList(target)}>
										{notification.message}
									</Button>
								) : (
									<div key={notification.id}>{notification.message}</div>
								);
							})}
						</div>
					) : null}
				</CardHeader>
				<CardContent className="overflow-x-auto">
					<div className="grid grid-cols-[repeat(5,minmax(11rem,1fr))] gap-3">
						{columns.map((column) => (
							<div
								key={column.status}
								className={`flex min-h-72 min-w-0 flex-col rounded-lg border ${column.className}`}>
								<div className="border-b p-3">
									<div className="flex items-start justify-between gap-2 text-sm font-semibold">
										<span>{column.title}</span>
										<Badge variant="secondary">{listsByStatus[column.status].length}</Badge>
									</div>
									<div className="mt-1 text-xs text-muted-foreground">{column.description}</div>
								</div>
								<div className="grid flex-1 grid-cols-1 content-start gap-2 p-3">
									{listsByStatus[column.status].map((list) => (
										<ListCard
											key={list.id}
											list={list}
											session={session}
											pending={pendingListId === list.id}
											onTransition={transition}
											onOpen={setSelectedList}
										/>
									))}
									{listsByStatus[column.status].length === 0 ? (
										<div className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
											Пока пусто.
										</div>
									) : null}
								</div>
							</div>
						))}
					</div>
				</CardContent>
			</Card>
			<TaskDialog list={selectedList} session={session} onClose={() => setSelectedList(null)} />
		</>
	);
}
