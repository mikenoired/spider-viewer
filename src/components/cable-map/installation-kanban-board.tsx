"use client";

import { useRouter } from "@tanstack/react-router";
import {
	ArrowRightIcon,
	BellIcon,
	ChevronDownIcon,
	Flame,
	LoaderCircleIcon,
	MessageSquarePlusIcon,
	NetworkIcon,
	UserIcon,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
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
	type ZoneConnectionView,
} from "@/lib/cable-map/shared";
import { cn } from "@/lib/utils";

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
		description: "Ожидает проверки ТАИ или куратора",
		className: "border-violet-300 bg-violet-500/5 dark:border-violet-800 dark:bg-violet-400/10",
	},
	{
		status: "adjustment",
		title: "Список в наладке",
		description: "Наладка принятых кабелей",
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

const priorityLabels: Record<PriorityRoomListView["priority"], string> = {
	high: "Первоочередной",
	normal: "Обычный",
	low: "Низкий",
};

const priorityBadgeClasses: Record<PriorityRoomListView["priority"], string> = {
	high: "border-red-500/60 bg-red-500/10 text-red-700 dark:text-red-300",
	normal: "border-amber-500/60 bg-amber-500/10 text-amber-700 dark:text-amber-300",
	low: "border-sky-500/60 bg-sky-500/10 text-sky-700 dark:text-sky-300",
};

function NotificationMessage({ message }: { message: string }) {
	const match = /^Список «(.+)» переведён в этап «(.+)»\.$/u.exec(message);
	if (!match) return message;

	return (
		<span className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
			<span
				title={match[1]}
				className="min-w-0 truncate rounded-md border bg-background px-2 py-1 text-sm leading-5 whitespace-nowrap">
				{match[1]}
			</span>
			<span aria-hidden="true" className="text-muted-foreground">
				→
			</span>
			<span
				title={match[2]}
				className="min-w-0 truncate rounded-md border border-primary/30 bg-primary/10 px-2 py-1 text-sm leading-5 whitespace-nowrap">
				{match[2]}
			</span>
		</span>
	);
}

function canReview(session: AuthSession, status: PriorityListKanbanStatus) {
	return (
		status === "curator_review" &&
		(session.department === "tai" || session.department === "curator" || session.role === "super-admin")
	);
}

function getActions(list: PriorityRoomListView, session: AuthSession): ActionItem[] {
	const reviewActions: ActionItem[] = canReview(session, list.status)
		? [
				{ action: "confirm", label: "Подтвердить" },
				{ action: "return", label: "Вернуть на доработку" },
			]
		: [];
	if (session.role === "super-admin")
		return [
			...reviewActions,
			...columns
				.filter((column) => column.status !== list.status)
				.map((column) => ({ action: "move" as const, status: column.status, label: column.title })),
		];
	if (session.department === "skm" && list.status === "formed")
		return [{ action: "accept" as const, label: "Взять в работу" }];
	if (
		session.department === "skm" &&
		list.status === "in_progress" &&
		list.responsibleLogin === session.login
	)
		return [{ action: "complete" as const, label: "Передать смонтированные кабели куратору" }];
	if (session.department === "commissioning" && list.status === "adjustment")
		return [{ action: "move" as const, status: "done" as const, label: "Завершить наладку" }];
	return reviewActions;
}

const ListCard = memo(function ListCard({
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
	const moveActions = actions.filter((item) => item.action === "move");
	const otherActions = actions.filter((item) => item.action !== "move");
	const progress =
		list.roomCount > 0 ? Math.min(100, Math.round((list.completedItemCount / list.roomCount) * 100)) : 0;

	return (
		<div id={`kanban-task-${list.id}`} className="min-w-0 rounded-xl border bg-card p-3 wrap-anywhere">
			<div
				className="min-w-0 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
				role="button"
				tabIndex={0}
				aria-label={`Открыть карточку «${list.title}»`}
				onClick={() => onOpen(list)}
				onKeyDown={(event) => {
					if (event.key !== "Enter" && event.key !== " ") return;
					event.preventDefault();
					onOpen(list);
				}}>
				<div className="text-base font-semibold leading-snug">{list.title}</div>

				<div className="mt-3 space-y-3">
					<div className="flex flex-wrap items-center gap-2">
						<Badge
							variant="outline"
							className={cn(
								"h-7 rounded-md px-2.5 text-sm font-medium",
								priorityBadgeClasses[list.priority]
							)}>
							<Flame aria-hidden="true" className="size-4" />
							{priorityLabels[list.priority]}
						</Badge>
						{list.parentListId ? (
							<span className="rounded-md bg-muted/60 px-2 py-1 text-xs text-muted-foreground">
								Часть исходной карточки
							</span>
						) : null}
					</div>

					<div className="space-y-1.5">
						<div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
							<span>Отметки монтажника</span>
							<span className="tabular-nums text-foreground">
								{list.completedItemCount} из {list.roomCount}
							</span>
						</div>
						<div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
							<div className="h-full rounded-full bg-foreground/60" style={{ width: `${progress}%` }} />
						</div>
					</div>

					<div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
						<span className="rounded-md bg-muted/60 px-2 py-1 text-foreground/90">
							{list.authorName} · {departmentLabels[list.senderDepartment]}
						</span>
						<span aria-hidden="true">→</span>
						<span className="rounded-md bg-muted/60 px-2 py-1 text-foreground/90">
							{list.recipientDepartment ? departmentLabels[list.recipientDepartment] : "—"}
						</span>
					</div>

					<div className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
						<UserIcon aria-hidden="true" className="size-4 shrink-0" />
						<span className="truncate">
							Ответственный:{" "}
							<span className="text-foreground/90">{list.responsibleLogin ?? "не назначен"}</span>
						</span>
					</div>

					{list.commentCount > 0 || list.remarkCount > 0 ? (
						<div className="text-xs text-muted-foreground">
							{list.commentCount > 0 ? `${list.commentCount} комментариев` : null}
							{list.commentCount > 0 && list.remarkCount > 0 ? " · " : null}
							{list.remarkCount > 0 ? `${list.remarkCount} замечаний` : null}
						</div>
					) : null}
				</div>
			</div>

			{otherActions.length > 0 || moveActions.length > 0 ? (
				<div className="mt-4 flex flex-wrap gap-2 border-t pt-3">
					{otherActions.map((item) => (
						<Button
							key={`${item.action}:${item.status ?? ""}`}
							type="button"
							size="sm"
							variant="outline"
							className="h-auto min-h-9 pointer-coarse:min-h-11 max-w-full justify-start py-1.5 text-left leading-tight whitespace-normal wrap-break-word"
							disabled={pending}
							onClick={() => onTransition(list, item.action, item.status)}>
							{pending ? <LoaderCircleIcon className="animate-spin" /> : null}
							{item.label}
						</Button>
					))}
					{moveActions.length > 0 ? (
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button
									type="button"
									size="sm"
									variant="outline"
									className="h-auto min-h-9 pointer-coarse:min-h-11 w-full justify-between text-left whitespace-normal">
									<span>
										{session.role === "super-admin" ? "Переместить в другой столбец" : "Завершить наладку"}
									</span>
									<ChevronDownIcon aria-hidden="true" className="size-4" />
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="start">
								<DropdownMenuLabel>
									{session.role === "super-admin"
										? "Переместить без подтверждения работ"
										: "Подтвердите переход"}
								</DropdownMenuLabel>
								<DropdownMenuSeparator />
								{moveActions.map((item) => (
									<DropdownMenuItem
										key={`${item.action}:${item.status ?? ""}`}
										disabled={pending}
										onSelect={() => onTransition(list, item.action, item.status)}>
										{item.label}
									</DropdownMenuItem>
								))}
							</DropdownMenuContent>
						</DropdownMenu>
					) : null}
				</div>
			) : null}
		</div>
	);
});

function TaskDialog({
	list,
	session,
	onClose,
}: {
	list: PriorityRoomListView;
	session: AuthSession;
	onClose: () => void;
}) {
	const router = useRouter();
	const [loadError, setLoadError] = useState("");
	const [task, setTask] = useState<Awaited<ReturnType<typeof getKanbanTaskData>> | null>(null);
	const [recipients, setRecipients] = useState<Awaited<ReturnType<typeof getTaskRecipients>>>([]);
	const [comment, setComment] = useState("");
	const [remark, setRemark] = useState("");
	const [remarkComment, setRemarkComment] = useState("");
	const [selectedCableIds, setSelectedCableIds] = useState<string[]>([]);
	const [applyToAll, setApplyToAll] = useState(false);
	const [rejectedCableIds, setRejectedCableIds] = useState<string[]>([]);
	const [reason, setReason] = useState("");
	const [department, setDepartment] = useState<UserDepartment>("skm");
	const [assignedUserId, setAssignedUserId] = useState("");
	const [pending, setPending] = useState(false);

	useEffect(() => {
		let active = true;
		void Promise.all([getKanbanTaskData({ data: list.id }), getTaskRecipients()])
			.then(([nextTask, nextRecipients]) => {
				if (!active) return;
				setTask(nextTask);
				setRecipients(nextRecipients);
			})
			.catch((error) => {
				if (active) setLoadError(error instanceof Error ? error.message : "Не удалось открыть карточку.");
			});
		return () => {
			active = false;
		};
	}, [list.id]);

	async function refresh() {
		await Promise.all([getKanbanTaskData({ data: list.id }).then(setTask), router.invalidate()]);
	}
	async function addComment() {
		if (!comment.trim() || pending) return;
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
		if (!remark.trim() || pending) return;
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
	const commissioning = session.department === "commissioning" && task?.list.status === "adjustment";
	const remaining = useMemo(
		() =>
			commissioning && task
				? task.items.filter((item) => item.installationStatus === "mounted").map((item) => item.cableId)
				: [],
		[commissioning, task]
	);
	async function setItemCompleted(cableId: string, isCompleted: boolean, cableIds?: string[]) {
		if (pending) return;
		setPending(true);
		try {
			await updateTaskItemCompletion({
				data: {
					listId: list.id,
					cableId,
					isCompleted,
					...(commissioning ? { stage: "commissioning" as const, cableIds } : {}),
				},
			});
			await refresh();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось изменить позицию.");
		} finally {
			setPending(false);
		}
	}

	const split = rejectedCableIds.length > 0 && rejectedCableIds.length < (task?.items.length ?? 0);
	async function returnForRevision() {
		if (reason.trim().length < 3 || pending) return;
		setPending(true);
		try {
			if (split) {
				await splitKanbanTask({
					data: { listId: list.id, rejectedCableIds, remark: reason.trim() },
				});
				toast.success("Список разделён. Принятая часть передана в наладку.");
			} else {
				await transitionKanbanTask({ data: { listId: list.id, action: "return", reason: reason.trim() } });
				toast.success("Список возвращён на доработку.");
			}
			setRejectedCableIds([]);
			setReason("");
			await refresh();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось вернуть список на доработку.");
		} finally {
			setPending(false);
		}
	}
	async function revertEvent(eventId: string) {
		if (pending) return;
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
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="sm:max-w-none lg:max-w-5xl xl:max-w-6xl">
				<DialogHeader>
					<DialogTitle className="pr-8">{getDisplayFileName(list.fileName)}</DialogTitle>
					<DialogDescription>
						Состояние задачи, кабели, комментарии, замечания и история сохраняются на сервере.
					</DialogDescription>
				</DialogHeader>
				{loadError ? (
					<p role="alert">{loadError}</p>
				) : task ? (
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
							<div className="flex flex-wrap items-center justify-between gap-2">
								<h3 className="font-medium">Кабели ({task.items.length})</h3>
								{commissioning && remaining.length > 0 ? (
									<Button
										type="button"
										size="sm"
										variant="outline"
										className="h-auto max-w-full py-1.5 whitespace-normal"
										disabled={pending}
										onClick={() => void setItemCompleted(remaining[0], true, remaining)}>
										Отметить наладку всех принятых ({remaining.length})
									</Button>
								) : null}
							</div>
							<CableGroups
								items={task.items}
								commissioning={commissioning}
								pending={pending}
								canEdit={
									task.list.status === "in_progress" &&
									(session.role === "super-admin" ||
										(session.department === "skm" && task.list.responsibleUserId === session.id))
								}
								onChange={setItemCompleted}
							/>
						</section>
						{canReview(session, task.list.status) ? (
							<section className="grid gap-2 rounded-lg border p-3">
								<h3 className="font-medium">Возврат и частичная приёмка</h3>
								<p className="text-sm text-muted-foreground">
									Для возврата всего списка укажите причину. Для частичной приёмки отметьте только
									возвращаемые кабели. Остальные будут приняты и переданы в наладку.
								</p>
								<div className="max-h-40 overflow-auto text-sm">
									{task.items.map((item) => (
										<label key={item.id} className="flex items-center gap-2 py-1 pointer-coarse:min-h-11">
											<input
												type="checkbox"
												disabled={pending}
												aria-label={`Вернуть на доработку, ${item.cableLabel}`}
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
									className="min-h-16 min-w-0 rounded-md border bg-background p-2"
									value={reason}
									required
									minLength={3}
									maxLength={4000}
									disabled={pending}
									onChange={(event) => setReason(event.target.value)}
									aria-label="Причина возврата"
									placeholder="Причина возврата (минимум 3 символа)"
								/>
								<Button
									type="button"
									className="w-fit"
									disabled={pending || reason.trim().length < 3}
									onClick={() => void returnForRevision()}>
									{split ? "Разделить список" : "Вернуть весь список"}
								</Button>
							</section>
						) : null}
						<section className="grid gap-2">
							<h3 className="font-medium">Комментарий</h3>
							<textarea
								className="min-h-20 min-w-0 rounded-md border bg-background p-2"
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
								className="min-h-20 min-w-0 rounded-md border bg-background p-2"
								value={remark}
								onChange={(event) => setRemark(event.target.value)}
								placeholder="Опишите проблему"
							/>
							<label className="grid gap-1 text-sm">
								<span>Комментарий к замечанию (необязательно)</span>
								<textarea
									className="min-h-16 min-w-0 rounded-md border bg-background p-2"
									maxLength={4000}
									value={remarkComment}
									onChange={(event) => setRemarkComment(event.target.value)}
								/>
							</label>
							<div className="grid gap-2 sm:grid-cols-3">
								<label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
									<input
										type="checkbox"
										checked={applyToAll}
										onChange={(event) => setApplyToAll(event.target.checked)}
									/>
									Применить ко всем
								</label>
								<select
									className="h-9 min-w-0 rounded-md border bg-background px-2"
									aria-label="Подразделение для замечания"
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
									aria-label="Получатель замечания"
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
									<label
										key={item.cableId}
										className="inline-flex max-w-full items-center gap-1 py-1 pr-3 pointer-coarse:min-h-11">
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
						{task.events.length > 0 ? (
							<section className="grid gap-2">
								<h3 className="font-medium">История проверок и действий</h3>
								{task.events.map((item) => (
									<div
										key={item.id}
										className="flex items-start justify-between gap-2 text-sm text-muted-foreground">
										<span className="min-w-0 whitespace-pre-wrap">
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
	commissioning,
	onChange,
}: {
	items: GroupedCable[];
	pending: boolean;
	canEdit: boolean;
	commissioning: boolean;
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
						<summary className="cursor-pointer pointer-coarse:min-h-11 pointer-coarse:py-2">
							Этаж {level} · {floor.rooms.size} помещ.
						</summary>
						{[...floor.rooms]
							.sort(([a], [b]) => a.localeCompare(b, "ru", { numeric: true }))
							.map(([room, cables]) => (
								<details key={room} className="ml-3 py-1">
									<summary className="cursor-pointer pointer-coarse:min-h-11 pointer-coarse:py-2">
										Помещение {room} · {cables.length} каб.
									</summary>
									<ul className="pl-4">
										{cables.map((item) => (
											<li
												key={item.id}
												className="flex flex-wrap items-center gap-2 border-b py-1 text-sm pointer-coarse:[&_input]:size-11">
												{commissioning && item.installationStatus ? (
													<input
														type="checkbox"
														checked={item.installationStatus === "commissioned"}
														disabled={pending}
														aria-label={`Наладка завершена, ${item.cableLabel}`}
														onChange={(event) => void onChange(item.cableId, event.target.checked)}
													/>
												) : canEdit ? (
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
												{item.installationStatus === "commissioned" ? (
													<span className="text-emerald-700 dark:text-emerald-300">Налажен</span>
												) : item.installationStatus === "mounted" ? (
													<span className="text-orange-700 dark:text-orange-300">Смонтирован</span>
												) : item.isCompleted ? (
													<span>Выполнено монтажем · не подтверждено</span>
												) : (
													<span className="text-muted-foreground">Нет отметки монтажа</span>
												)}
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

function ZoneConnections({ connections }: { connections: ZoneConnectionView[] }) {
	return (
		<Dialog>
			<DialogTrigger asChild>
				<Button variant="outline" size="icon" aria-label="Связи между зонами" title="Связи между зонами">
					<NetworkIcon aria-hidden="true" />
				</Button>
			</DialogTrigger>
			<DialogContent className="sm:max-w-xl">
				<DialogHeader className="pr-8">
					<DialogTitle>Связи между зонами</DialogTitle>
					<DialogDescription>Направление связей и количество кабелей</DialogDescription>
				</DialogHeader>
				{connections.length === 0 ? (
					<p className="text-muted-foreground">Связей между зонами нет.</p>
				) : (
					<ul className="min-w-0 divide-y overflow-x-auto">
						{connections.map(({ fromZone, toZone, cableCount }) => (
							<li key={JSON.stringify([fromZone, toZone])} className="flex min-w-max items-center gap-2 py-2">
								<Badge variant="secondary">{fromZone}</Badge>
								<ArrowRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
								<span className="sr-only"> → </span>
								<Badge variant="outline">{toZone || "Зона не указана"}</Badge>
								<span className="ml-auto pl-2 text-muted-foreground tabular-nums">
									{cableCount.toLocaleString("ru-RU")} каб.
								</span>
							</li>
						))}
					</ul>
				)}
			</DialogContent>
		</Dialog>
	);
}

export function KanbanHeader({
	connections,
	lists,
	onSelectList,
}: {
	connections?: ZoneConnectionView[];
	lists: PriorityRoomListView[];
	onSelectList: (list: PriorityRoomListView) => void;
}) {
	const [notifications, setNotifications] = useState<Awaited<ReturnType<typeof getMyNotifications>>>([]);
	useEffect(() => {
		let active = true;
		void getMyNotifications()
			.then((result) => {
				if (active) setNotifications(result);
			})
			.catch(() => undefined);
		return () => {
			active = false;
		};
	}, []);

	return (
		<div className="ml-auto flex items-center gap-2">
			<div className="flex shrink-0 items-center gap-2">
				{connections && <ZoneConnections connections={connections} />}
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button
							type="button"
							variant="outline"
							size="icon"
							className="relative shrink-0"
							aria-label={`Уведомления: ${notifications.length}`}>
							<BellIcon aria-hidden="true" />
							{notifications.length > 0 ? (
								<span className="absolute -top-1 -right-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 text-primary-foreground">
									{notifications.length > 9 ? "9+" : notifications.length}
								</span>
							) : null}
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent
						align="end"
						className="max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))] w-[min(42rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] overflow-y-auto">
						<DropdownMenuLabel>Уведомления</DropdownMenuLabel>
						<DropdownMenuSeparator />
						{notifications.length === 0 ? (
							<div className="px-2 py-3 text-sm text-muted-foreground">Новых уведомлений нет.</div>
						) : (
							notifications.slice(0, 5).map((notification) => {
								if (notification.type === "remark_assigned") {
									return notification.remarkId ? (
										<RemarkDetails
											key={notification.id}
											remarkId={notification.remarkId}
											label={notification.message}
											className="rounded-md border bg-background p-2 text-sm"
										/>
									) : (
										<div key={notification.id} className="rounded-md border bg-muted/40 px-2 py-1.5 text-sm">
											Замечание недоступно.
										</div>
									);
								}

								const target = notification.listId
									? lists.find((list) => list.id === notification.listId)
									: null;

								return target ? (
									<DropdownMenuItem
										key={notification.id}
										className="h-auto p-1"
										onSelect={() => onSelectList(target)}>
										<NotificationMessage message={notification.message} />
									</DropdownMenuItem>
								) : (
									<div key={notification.id} className="rounded-md border bg-muted/40 px-2 py-1.5 text-sm">
										<NotificationMessage message={notification.message} />
									</div>
								);
							})
						)}
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		</div>
	);
}

export function InstallationKanbanBoard({
	lists,
	session,
	selectedList,
	setSelectedList,
}: {
	lists: PriorityRoomListView[];
	session: AuthSession;
	selectedList: PriorityRoomListView | null;
	setSelectedList: (list: PriorityRoomListView | null) => void;
}) {
	const router = useRouter();
	const [pendingListId, setPendingListId] = useState<string | null>(null);
	const boardScroll = useRef<HTMLDivElement>(null);
	const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });
	const updateScrollEdges = useCallback(() => {
		const element = boardScroll.current;
		if (!element) return;
		const left = element.scrollLeft > 1;
		const right = element.scrollWidth - element.clientWidth - element.scrollLeft > 1;
		setScrollEdges((current) =>
			current.left === left && current.right === right ? current : { left, right }
		);
	}, []);
	useEffect(() => {
		const element = boardScroll.current;
		if (!element) return;
		updateScrollEdges();
		const observer = new ResizeObserver(updateScrollEdges);
		observer.observe(element);
		return () => observer.disconnect();
	}, [updateScrollEdges]);
	const [priority, setPriority] = useState<PriorityRoomListView["priority"] | "all">("all");
	const [search, setSearch] = useState("");
	const listsByStatus = useMemo(() => {
		const query = search.trim().toLocaleLowerCase("ru");
		const matching = lists
			.filter(
				(list) =>
					(priority === "all" || list.priority === priority) &&
					(!query ||
						[list.title, list.taskCode, list.fileName, list.responsibleLogin].some((field) =>
							field?.toLocaleLowerCase("ru").includes(query)
						))
			)
			.sort(
				(a, b) =>
					getPriorityRank(a.priority) - getPriorityRank(b.priority) ||
					a.title.localeCompare(b.title, "ru", { sensitivity: "base" }) ||
					a.id.localeCompare(b.id)
			);
		const grouped: Record<PriorityListKanbanStatus, PriorityRoomListView[]> = {
			formed: [],
			in_progress: [],
			curator_review: [],
			adjustment: [],
			done: [],
		};
		for (const list of matching) grouped[list.status].push(list);
		return grouped;
	}, [lists, priority, search]);

	useEffect(() => {
		const taskId = window.location.hash.replace("#kanban-task-", "");
		if (!taskId || taskId === window.location.hash) return;
		const target = lists.find((list) => list.id === taskId);
		if (target) setSelectedList(target);
	}, [lists, setSelectedList]);

	const transition = useCallback(
		async (list: PriorityRoomListView, action: TaskAction, status?: PriorityListKanbanStatus) => {
			if (pendingListId) return;
			if (action === "return") {
				setSelectedList(list);
				return;
			}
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
		},
		[pendingListId, router, setSelectedList]
	);

	return (
		<>
			<section
				id="kanban"
				className="flex h-full min-h-0 min-w-0 flex-col overflow-y-auto"
				aria-label="Канбан списков кабелей">
				<div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-3">
					<Input
						type="search"
						aria-label="Поиск по заданиям"
						placeholder="Название, номер, файл или ответственный"
						className="h-9 min-w-0 flex-[1_1_11rem] sm:max-w-sm"
						value={search}
						onChange={(event) => setSearch(event.target.value)}
					/>
					<select
						className="h-9 min-w-0 max-w-full rounded-md border bg-background px-3 text-sm"
						aria-label="Приоритет задания"
						value={priority}
						onChange={(event) => setPriority(event.target.value as typeof priority)}>
						<option value="all">Все приоритеты</option>
						{taskPriorities.map((value) => (
							<option key={value} value={value}>
								{priorityLabels[value]}
							</option>
						))}
					</select>
					{search || priority !== "all" ? (
						<Button
							type="button"
							variant="ghost"
							onClick={() => {
								setSearch("");
								setPriority("all");
							}}>
							Сбросить фильтры
						</Button>
					) : null}
				</div>

				<div className="relative min-h-52 min-w-0 flex-1">
					<div
						ref={boardScroll}
						onScroll={updateScrollEdges}
						role="region"
						aria-label="Столбцы канбана"
						tabIndex={0}
						className="h-full overflow-x-auto overflow-y-hidden overscroll-x-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
						<div className="grid h-full min-w-[96rem] grid-cols-5 grid-rows-[minmax(0,1fr)] gap-4 px-4 pb-2">
							{columns.map((column) => (
								<div
									key={column.status}
									className={`flex min-h-0 min-w-0 flex-col rounded-xl border ${column.className}`}>
									<div className="shrink-0 py-2 pl-3 pr-2">
										<div className="flex items-start justify-between gap-1 text-sm font-semibold">
											<span>{column.title}</span>
											<Badge
												variant="outline"
												className="h-6 min-w-6 justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums">
												{listsByStatus[column.status].length}
											</Badge>
										</div>
										<div className="text-xs text-muted-foreground">{column.description}</div>
									</div>
									<div
										tabIndex={listsByStatus[column.status].length > 0 ? 0 : undefined}
										role="region"
										aria-label={column.title}
										className="scrollbar-soft grid min-h-0 flex-1 grid-cols-1 content-start gap-3 overflow-y-auto overscroll-y-contain p-2 pt-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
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
					</div>
					{scrollEdges.left && (
						<div
							aria-hidden="true"
							className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-linear-to-r from-background/90 to-transparent"
						/>
					)}
					{scrollEdges.right && (
						<div
							aria-hidden="true"
							className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-linear-to-l from-background/90 to-transparent"
						/>
					)}
				</div>
			</section>
			{selectedList ? (
				<TaskDialog
					key={selectedList.id}
					list={selectedList}
					session={session}
					onClose={() => setSelectedList(null)}
				/>
			) : null}
		</>
	);
}
