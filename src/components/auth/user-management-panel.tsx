"use client";

import { useForm } from "@tanstack/react-form";
import { useRouter } from "@tanstack/react-router";
import { CheckIcon, LoaderCircleIcon, UserCogIcon, UserPlusIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardTitle } from "@/components/ui/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
	approveUserRegistration,
	createManagedUser,
	rejectUserRegistration,
	updateManagedUserDepartment,
	updateManagedUserRole,
} from "@/lib/auth/auth.functions";
import type {
	AuthSession,
	CreateManagedUserInput,
	ManagedUsersView,
	ManagedUserView,
} from "@/lib/auth/shared";
import {
	assignableUserRoles,
	createManagedUserFieldsSchema,
	createManagedUserSchema,
	departmentLabels,
	roleLabels,
	statusLabels,
	userDepartments,
	userDepartmentSchema,
} from "@/lib/auth/shared";
import { cn } from "@/lib/utils";

import { ManagedUserActions } from "./account-actions";

function formatDateTime(value: string | null) {
	if (!value) return "Не рассмотрено";

	return new Intl.DateTimeFormat("ru-RU", {
		dateStyle: "medium",
		timeStyle: "short",
	}).format(new Date(value));
}

function getStatusBadgeVariant(status: ManagedUserView["status"]) {
	if (status === "active") return "secondary";
	if (status === "rejected") return "destructive";
	return "outline";
}

function toFieldErrors(errors: Array<unknown>) {
	return errors.flatMap((error) => {
		if (typeof error === "string") return [{ message: error }];

		if (error && typeof error === "object" && "message" in error && typeof error.message === "string")
			return [{ message: error.message }];

		return [];
	});
}

function EmptyTableState({ title, description }: { title: string; description: string }) {
	return (
		<div className="rounded-lg border border-dashed px-4 py-8 text-sm text-muted-foreground">
			<div className="font-medium text-foreground">{title}</div>
			<div className="mt-1">{description}</div>
		</div>
	);
}

function UserTable({
	users,
	currentUser,
	emptyTitle,
	emptyDescription,
	actionSlot,
}: {
	users: ManagedUserView[];
	currentUser: AuthSession;
	emptyTitle: string;
	emptyDescription: string;
	actionSlot?: (user: ManagedUserView) => ReactNode;
}) {
	if (users.length === 0) {
		return <EmptyTableState title={emptyTitle} description={emptyDescription} />;
	}

	return (
		<div className="rounded-lg border bg-card">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Логин</TableHead>
						<TableHead>Роль</TableHead>
						<TableHead>Подразделение</TableHead>
						<TableHead>Статус</TableHead>
						<TableHead>Зарегистрирован</TableHead>
						<TableHead>Рассмотрен</TableHead>
						<TableHead className="text-right">Действия</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{users.map((user) => (
						<TableRow key={user.id}>
							<TableCell className="font-medium">
								<div className="flex items-center gap-2">
									<span>{user.login}</span>
									{user.id === currentUser.id ? <Badge variant="outline">Вы</Badge> : null}
								</div>
							</TableCell>
							<TableCell>
								<Badge variant={user.role === "super-admin" ? "default" : "secondary"}>
									{roleLabels[user.role]}
								</Badge>
							</TableCell>
							<TableCell>{departmentLabels[user.department]}</TableCell>
							<TableCell>
								<Badge variant={getStatusBadgeVariant(user.status)}>{statusLabels[user.status]}</Badge>
							</TableCell>
							<TableCell>{formatDateTime(user.createdAt)}</TableCell>
							<TableCell>{formatDateTime(user.reviewedAt)}</TableCell>
							<TableCell className="text-right">
								<div className="flex flex-wrap items-center justify-end gap-2">{actionSlot?.(user)}</div>
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}

function CreateUserDialog({
	open,
	onOpenChange,
	onCreated,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onCreated: () => Promise<void>;
}) {
	const [submitError, setSubmitError] = useState<string | null>(null);
	const defaultValues: CreateManagedUserInput = {
		login: "",
		password: "",
		confirmPassword: "",
		role: "user",
		department: "tai",
	};
	const form = useForm({
		defaultValues,
		onSubmit: async ({ value }) => {
			setSubmitError(null);

			try {
				await createManagedUser({ data: createManagedUserSchema.parse(value) });
				toast.success("Пользователь создан.");
				form.reset();
				onOpenChange(false);
				await onCreated();
			} catch (error) {
				const message = error instanceof Error ? error.message : "Не удалось создать пользователя.";

				setSubmitError(message);
				toast.error(message);
			}
		},
	});

	useEffect(() => {
		if (!open) {
			setSubmitError(null);
		}
	}, [open]);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<form
					className="contents"
					onSubmit={(event) => {
						event.preventDefault();
						event.stopPropagation();
						void form.handleSubmit();
					}}>
					<DialogHeader>
						<DialogTitle>Создать пользователя</DialogTitle>
						<DialogDescription>
							Новый профиль сразу получает активный доступ. Роль можно изменить позже в списке активных
							пользователей.
						</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<form.Field name="login" validators={{ onBlur: createManagedUserFieldsSchema.shape.login }}>
							{(field) => {
								const errors = toFieldErrors(field.state.meta.errors);

								return (
									<Field data-invalid={errors.length > 0 || undefined}>
										<FieldLabel htmlFor={field.name}>Логин</FieldLabel>
										<Input
											id={field.name}
											name={field.name}
											autoComplete="username"
											value={field.state.value}
											onBlur={field.handleBlur}
											onChange={(event) => field.handleChange(event.target.value)}
											aria-invalid={errors.length > 0}
										/>
										<FieldError errors={errors} />
									</Field>
								);
							}}
						</form.Field>
						<form.Field name="department" validators={{ onBlur: userDepartmentSchema }}>
							{(field) => {
								const errors = toFieldErrors(field.state.meta.errors);

								return (
									<Field data-invalid={errors.length > 0 || undefined}>
										<FieldLabel htmlFor={field.name}>Подразделение</FieldLabel>
										<select
											id={field.name}
											name={field.name}
											className={cn(
												"h-8 w-full rounded-lg border border-input bg-background px-2.5 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
												errors.length > 0 &&
													"border-destructive ring-3 ring-destructive/20 dark:border-destructive/50 dark:ring-destructive/40"
											)}
											value={field.state.value}
											onBlur={field.handleBlur}
											onChange={(event) =>
												field.handleChange(event.target.value as CreateManagedUserInput["department"])
											}
											aria-invalid={errors.length > 0}>
											{userDepartments.map((department) => (
												<option key={department} value={department}>
													{departmentLabels[department]}
												</option>
											))}
										</select>
										<FieldError errors={errors} />
									</Field>
								);
							}}
						</form.Field>
						<form.Field name="password" validators={{ onBlur: createManagedUserFieldsSchema.shape.password }}>
							{(field) => {
								const errors = toFieldErrors(field.state.meta.errors);

								return (
									<Field data-invalid={errors.length > 0 || undefined}>
										<FieldLabel htmlFor={field.name}>Пароль</FieldLabel>
										<Input
											id={field.name}
											name={field.name}
											type="password"
											autoComplete="new-password"
											value={field.state.value}
											onBlur={field.handleBlur}
											onChange={(event) => field.handleChange(event.target.value)}
											aria-invalid={errors.length > 0}
										/>
										<FieldError errors={errors} />
									</Field>
								);
							}}
						</form.Field>
						<form.Field
							name="confirmPassword"
							validators={{ onBlur: createManagedUserFieldsSchema.shape.confirmPassword }}>
							{(field) => {
								const errors = toFieldErrors(field.state.meta.errors);

								return (
									<Field data-invalid={errors.length > 0 || undefined}>
										<FieldLabel htmlFor={field.name}>Повторите пароль</FieldLabel>
										<Input
											id={field.name}
											name={field.name}
											type="password"
											autoComplete="new-password"
											value={field.state.value}
											onBlur={field.handleBlur}
											onChange={(event) => field.handleChange(event.target.value)}
											aria-invalid={errors.length > 0}
										/>
										<FieldError errors={errors} />
									</Field>
								);
							}}
						</form.Field>
						<form.Field name="role" validators={{ onBlur: createManagedUserFieldsSchema.shape.role }}>
							{(field) => {
								const errors = toFieldErrors(field.state.meta.errors);

								return (
									<Field data-invalid={errors.length > 0 || undefined}>
										<FieldLabel htmlFor={field.name}>Роль</FieldLabel>
										<select
											id={field.name}
											name={field.name}
											className={cn(
												"h-8 w-full rounded-lg border border-input bg-background px-2.5 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
												errors.length > 0 &&
													"border-destructive ring-3 ring-destructive/20 dark:border-destructive/50 dark:ring-destructive/40"
											)}
											value={field.state.value}
											onBlur={field.handleBlur}
											onChange={(event) =>
												field.handleChange(event.target.value as CreateManagedUserInput["role"])
											}
											aria-invalid={errors.length > 0}>
											{assignableUserRoles.map((role) => (
												<option key={role} value={role}>
													{roleLabels[role]}
												</option>
											))}
										</select>
										<FieldError errors={errors} />
									</Field>
								);
							}}
						</form.Field>
					</FieldGroup>
					{submitError ? <FieldError>{submitError}</FieldError> : null}
					<form.Subscribe
						selector={(state) => ({
							canSubmit: state.canSubmit,
							isSubmitting: state.isSubmitting,
						})}>
						{({ canSubmit, isSubmitting }) => (
							<DialogFooter>
								<Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
									Отмена
								</Button>
								<Button type="submit" disabled={!canSubmit || isSubmitting}>
									{isSubmitting ? <Spinner data-icon="inline-start" /> : null}
									Создать
								</Button>
							</DialogFooter>
						)}
					</form.Subscribe>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function UserManagementPanel({
	data,
	currentUser,
	openCreateInitially = false,
}: {
	data: ManagedUsersView;
	currentUser: AuthSession;
	openCreateInitially?: boolean;
}) {
	const router = useRouter();
	const [activeAction, setActiveAction] = useState<string | null>(null);
	const [createOpen, setCreateOpen] = useState(openCreateInitially);
	const superAdminCount = data.active.filter((user) => user.role === "super-admin").length;

	useEffect(() => {
		if (openCreateInitially) setCreateOpen(true);
	}, [openCreateInitially]);

	async function refreshUsers() {
		await router.invalidate();
	}

	async function handleModeration(userId: string, action: "approve" | "reject") {
		const actionKey = `${action}:${userId}`;
		setActiveAction(actionKey);

		try {
			if (action === "approve") {
				await approveUserRegistration({
					data: {
						userId,
					},
				});
				toast.success("Заявка подтверждена.");
			} else {
				await rejectUserRegistration({
					data: {
						userId,
					},
				});
				toast.success("Заявка отклонена.");
			}

			await refreshUsers();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось обновить статус пользователя.");
		} finally {
			setActiveAction(null);
		}
	}

	async function handleRoleChange(user: ManagedUserView, role: CreateManagedUserInput["role"]) {
		const actionKey = `role:${user.id}:${role}`;
		setActiveAction(actionKey);

		try {
			await updateManagedUserRole({
				data: {
					userId: user.id,
					role,
				},
			});
			toast.success("Роль пользователя обновлена.");
			await refreshUsers();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось обновить роль пользователя.");
		} finally {
			setActiveAction(null);
		}
	}

	async function handleDepartmentChange(user: ManagedUserView, department: ManagedUserView["department"]) {
		const actionKey = `department:${user.id}:${department}`;
		setActiveAction(actionKey);

		try {
			await updateManagedUserDepartment({ data: { userId: user.id, department } });
			toast.success("Подразделение пользователя обновлено.");
			await refreshUsers();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось обновить подразделение пользователя.");
		} finally {
			setActiveAction(null);
		}
	}

	return (
		<div className="flex flex-col gap-4 px-4 pb-4">
			<CreateUserDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={refreshUsers} />

			<div>
				<div>
					<Tabs defaultValue={data.pending.length > 0 ? "pending" : "active"}>
						<div className="flex flex-col items-center justify-between gap-3 md:flex-row md:flex-wrap">
							<div className="flex min-w-0 max-w-full flex-col items-center gap-3 sm:flex-row sm:flex-wrap sm:gap-4">
								<div className="flex flex-col gap-1">
									<CardTitle>Управление доступом</CardTitle>
								</div>
								<TabsList className="max-w-full pointer-coarse:min-h-[51px] pointer-coarse:[&_[role=tab]]:min-h-11">
									<TabsTrigger value="pending">Ожидают</TabsTrigger>
									<TabsTrigger value="active">Активные</TabsTrigger>
									<TabsTrigger value="rejected">Отклонённые</TabsTrigger>
								</TabsList>
							</div>
							<Button type="button" onClick={() => setCreateOpen(true)}>
								<UserPlusIcon data-icon="inline-start" />
								Создать пользователя
							</Button>
						</div>
						<TabsContent value="pending" className="pt-4">
							<UserTable
								users={data.pending}
								currentUser={currentUser}
								emptyTitle="Новых заявок нет"
								emptyDescription="Публичная регистрация закрыта после создания первого суперпользователя."
								actionSlot={(user) => {
									const approveKey = `approve:${user.id}`;
									const rejectKey = `reject:${user.id}`;
									const isApproving = activeAction === approveKey;
									const isRejecting = activeAction === rejectKey;
									const isBusy = isApproving || isRejecting;

									return (
										<ManagedUserActions user={user} menu>
											<DropdownMenuItem
												onSelect={() => void handleModeration(user.id, "approve")}
												disabled={isBusy}>
												{isApproving ? <LoaderCircleIcon className="animate-spin" /> : <CheckIcon />}
												Подтвердить
											</DropdownMenuItem>
											<DropdownMenuItem
												variant="destructive"
												onSelect={() => void handleModeration(user.id, "reject")}
												disabled={isBusy}>
												{isRejecting ? <LoaderCircleIcon className="animate-spin" /> : <XIcon />}
												Отклонить
											</DropdownMenuItem>
										</ManagedUserActions>
									);
								}}
							/>
						</TabsContent>
						<TabsContent value="active" className="pt-4">
							<UserTable
								users={data.active}
								currentUser={currentUser}
								emptyTitle="Активных пользователей пока нет"
								emptyDescription="Созданные суперпользователем профили появятся в этом разделе."
								actionSlot={(user) => {
									const nextRole = user.role === "super-admin" ? "user" : "super-admin";
									const actionKey = `role:${user.id}:${nextRole}`;
									const isBusy =
										activeAction === actionKey || activeAction?.startsWith(`department:${user.id}:`);
									const isLastSuperAdmin = user.role === "super-admin" && superAdminCount <= 1;

									return (
										<div className="flex items-center justify-end gap-2 pointer-coarse:[&_button]:min-w-11">
											<select
												aria-label={`Подразделение ${user.login}`}
												className="h-8 rounded-md border bg-background px-2 text-xs"
												value={user.department}
												disabled={Boolean(activeAction?.startsWith(`department:${user.id}:`))}
												onChange={(event) =>
													void handleDepartmentChange(
														user,
														event.target.value as ManagedUserView["department"]
													)
												}>
												{userDepartments.map((department) => (
													<option key={department} value={department}>
														{departmentLabels[department]}
													</option>
												))}
											</select>
											<ManagedUserActions user={user} menu>
												<DropdownMenuItem
													onSelect={() => void handleRoleChange(user, nextRole)}
													disabled={isBusy || isLastSuperAdmin}>
													{activeAction === actionKey ? (
														<LoaderCircleIcon className="animate-spin" />
													) : (
														<UserCogIcon />
													)}
													{nextRole === "super-admin" ? "Сделать супер" : "Сделать пользователем"}
												</DropdownMenuItem>
											</ManagedUserActions>
										</div>
									);
								}}
							/>
						</TabsContent>
						<TabsContent value="rejected" className="pt-4">
							<UserTable
								users={data.rejected}
								currentUser={currentUser}
								emptyTitle="Отклонённых заявок пока нет"
								emptyDescription="Список появится, если суперпользователь отклонит старую заявку."
								actionSlot={(user) => <ManagedUserActions user={user} menu />}
							/>
						</TabsContent>
					</Tabs>
				</div>
			</div>
		</div>
	);
}
