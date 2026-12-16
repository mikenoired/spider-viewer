"use client";

import { Link, useRouterState } from "@tanstack/react-router";
import {
	ChevronsUpDownIcon,
	DatabaseIcon,
	FileClockIcon,
	FileSpreadsheetIcon,
	HistoryIcon,
	KanbanIcon,
	type LucideIcon,
	MapIcon,
	MessageSquareIcon,
	PanelLeftIcon,
	UserPlusIcon,
	UsersIcon,
} from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";

import { ChangePasswordDialog } from "@/components/auth/account-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarInset,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarProvider,
	SidebarTrigger,
} from "@/components/ui/sidebar";
import type { AuthSession } from "@/lib/auth/shared";
import { canManageUsers, canUploadSnapshot, canViewAudit, PROJECT_NAME, roleLabels } from "@/lib/auth/shared";
import { getComplaintCount } from "@/lib/complaints/functions";
import { COMPLAINTS_ENABLED } from "@/lib/complaints/shared";
import { cn } from "@/lib/utils";

import { LogoutConfirmDialog, LogoutMenuItem } from "./logout-button";
import { ThemeMenuItem } from "./theme-toggle";

type AppShellChromeContextValue = {
	isChromeHidden: boolean;
	setChromeHidden: (hidden: boolean) => void;
};

const AppShellChromeContext = createContext<AppShellChromeContextValue | null>(null);
const accountCacheKey = "spider-viewer:account";

export function useAppShellChrome() {
	const context = useContext(AppShellChromeContext);

	if (!context) {
		throw new Error("useAppShellChrome must be used within AppShell.");
	}

	return context;
}

export function AppShell({ children, user }: { children: React.ReactNode; user: AuthSession }) {
	useEffect(() => {
		if (!("serviceWorker" in navigator)) return;
		let active = true;
		const announce = () =>
			navigator.serviceWorker.controller?.postMessage({ type: "set-session", userId: user.id });
		navigator.serviceWorker.addEventListener("controllerchange", announce);
		void navigator.serviceWorker.ready.then((registration) => {
			if (active) registration.active?.postMessage({ type: "set-session", userId: user.id });
		});
		return () => {
			active = false;
			navigator.serviceWorker.removeEventListener("controllerchange", announce);
		};
	}, [user.id]);
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const isDatabase = pathname === "/app/database" || pathname === "/app/database/";
	const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
	const [chromeHidden, setChromeHidden] = useState(false);
	const [complaintCount, setComplaintCount] = useState<number | null>(0);
	useEffect(() => {
		if (!COMPLAINTS_ENABLED || user.role !== "super-admin") return;
		let active = true;
		const refresh = () => {
			void getComplaintCount()
				.then((count) => {
					if (active) setComplaintCount(count);
				})
				.catch(() => {
					if (active) setComplaintCount(null);
				});
		};
		refresh();
		window.addEventListener("complaints-changed", refresh);
		window.addEventListener("focus", refresh);
		const timer = window.setInterval(refresh, 30000);
		return () => {
			active = false;
			window.removeEventListener("complaints-changed", refresh);
			window.removeEventListener("focus", refresh);
			window.clearInterval(timer);
		};
	}, [user.id, user.role]);
	const chromeContextValue = useMemo(
		() => ({
			isChromeHidden: chromeHidden,
			setChromeHidden,
		}),
		[chromeHidden]
	);

	useEffect(() => {
		window.localStorage.setItem(
			accountCacheKey,
			JSON.stringify({
				id: user.id,
				login: user.login,
				role: user.role,
			})
		);
	}, [user]);

	return (
		<AppShellChromeContext.Provider value={chromeContextValue}>
			<SidebarProvider>
				<AppSidebar
					pathname={pathname}
					user={user}
					chromeHidden={chromeHidden}
					complaintCount={complaintCount}
				/>
				<SidebarInset className="h-svh min-w-0 overflow-hidden [--app-shell-header-height:0rem] [--app-shell-content-padding:0rem]">
					<header
						aria-hidden={chromeHidden}
						inert={chromeHidden ? true : undefined}
						className={cn(
							"flex shrink-0 items-center gap-2 border-b bg-background px-2 pb-2 pt-[env(safe-area-inset-top)] transition-[opacity,transform] duration-200 ease-out md:hidden",
							chromeHidden && "pointer-events-none -translate-y-full opacity-0"
						)}>
						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							onClick={() => setMobileNavigationOpen(true)}
							aria-label="Открыть навигацию">
							<PanelLeftIcon />
						</Button>
						<div className="min-w-0 flex-1 text-sm font-medium">{getPageTitle(pathname)}</div>
					</header>
					<div
						className={cn(
							"flex min-h-0 min-w-0 flex-1 flex-col",
							isDatabase ? "overflow-hidden" : "overflow-auto py-4"
						)}>
						{children}
					</div>
					{!isDatabase && !chromeHidden ? (
						<div className="shrink-0 px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 text-xs text-muted-foreground">
							<nav aria-label="Хлебные крошки">
								{PROJECT_NAME} / <span aria-current="page">{getPageTitle(pathname)}</span>
							</nav>
						</div>
					) : null}
					<MobileNavigationSheet
						pathname={pathname}
						user={user}
						complaintCount={complaintCount}
						open={mobileNavigationOpen}
						onOpenChange={setMobileNavigationOpen}
					/>
				</SidebarInset>
			</SidebarProvider>
		</AppShellChromeContext.Provider>
	);
}

function SidebarLink({
	complaintCount,
	linkTo,
	Icon,
	label,
	className,
	...props
}: {
	complaintCount: number | null;
	linkTo: string;
	Icon: LucideIcon;
	label: string;
	className?: string;
} & Omit<React.ComponentProps<"a">, "children" | "className" | "href">) {
	return (
		<Link {...props} to={linkTo} className={className}>
			<Icon />
			<span>{label}</span>
			{linkTo === "/app/complaints" && complaintCount !== 0 ? (
				<Badge
					aria-label={
						complaintCount === null ? "Не удалось загрузить счётчик" : `Непрочитанных: ${complaintCount}`
					}
					className="ml-auto">
					{complaintCount ?? "!"}
				</Badge>
			) : null}
		</Link>
	);
}

function AppSidebar({
	pathname,
	user,
	chromeHidden,
	complaintCount,
}: {
	pathname: string;
	user: AuthSession;
	chromeHidden: boolean;
	complaintCount: number | null;
}) {
	const items = getNavigationItems(user.role);

	return (
		<Sidebar
			collapsible="icon"
			aria-hidden={chromeHidden}
			inert={chromeHidden ? true : undefined}
			className={cn(
				"z-50 transition-[left,right,width,opacity,transform] duration-200 ease-linear",
				chromeHidden && "pointer-events-none -translate-x-6 opacity-0"
			)}>
			<SidebarHeader className="flex-row items-center group-data-[collapsible=icon]:justify-center justify-between border-b p-2">
				<span className="truncate text-sm font-semibold group-data-[collapsible=icon]:hidden">
					{PROJECT_NAME}
				</span>
				<SidebarTrigger aria-label="Свернуть или развернуть сайдбар" />
			</SidebarHeader>
			<SidebarContent>
				<SidebarGroup>
					<SidebarGroupLabel>Навигация</SidebarGroupLabel>
					<SidebarGroupContent>
						<SidebarMenu className="gap-1">
							{items.map((item) => (
								<SidebarMenuItem key={item.to}>
									<SidebarMenuButton
										asChild
										isActive={item.to === "/app" ? pathname === "/app" : pathname.startsWith(item.to)}
										tooltip={item.label}>
										<SidebarLink
											linkTo={item.to}
											Icon={item.icon}
											label={item.label}
											complaintCount={complaintCount}
										/>
									</SidebarMenuButton>
								</SidebarMenuItem>
							))}
						</SidebarMenu>
					</SidebarGroupContent>
				</SidebarGroup>
			</SidebarContent>
			<SidebarFooter>
				<SidebarUserMenu user={user} />
			</SidebarFooter>
		</Sidebar>
	);
}

function MobileNavigationSheet({
	pathname,
	user,
	complaintCount,
	open,
	onOpenChange,
}: {
	pathname: string;
	user: AuthSession;
	complaintCount: number | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const items = getNavigationItems(user.role);

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent
				side="left"
				showCloseButton={false}
				className="flex w-[min(88vw,20rem)] flex-col gap-0 p-0 pb-[env(safe-area-inset-bottom)] sm:max-w-none">
				<SheetHeader className="gap-1 border-b px-4 py-4 pt-[calc(env(safe-area-inset-top)+1rem)] text-left">
					<SheetTitle>{PROJECT_NAME}</SheetTitle>
					<SheetDescription>Навигация по рабочему пространству</SheetDescription>
				</SheetHeader>

				<div className="flex min-h-0 flex-1 flex-col">
					<div className="min-h-0 flex-1 overflow-auto px-3 py-3">
						<nav className="flex flex-col gap-1">
							{items.map((item) => (
								<Button
									key={item.to}
									asChild
									variant={
										item.to === "/app"
											? pathname === "/app"
												? "secondary"
												: "ghost"
											: pathname.startsWith(item.to)
												? "secondary"
												: "ghost"
									}
									className="h-11 justify-start px-3">
									<SidebarLink
										linkTo={item.to}
										Icon={item.icon}
										label={item.label}
										onClick={() => onOpenChange(false)}
										complaintCount={complaintCount}
									/>
								</Button>
							))}
						</nav>
					</div>

					<div className="border-t px-3 py-3">
						<SidebarUserMenu user={user} mobile />
					</div>
				</div>
			</SheetContent>
		</Sheet>
	);
}

function SidebarUserMenu({ user, mobile = false }: { user: AuthSession; mobile?: boolean }) {
	const [open, setOpen] = useState(false);
	const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
	const [changePasswordOpen, setChangePasswordOpen] = useState(false);

	function handleLogoutSelect() {
		setOpen(false);
		window.requestAnimationFrame(() => setLogoutConfirmOpen(true));
	}

	return (
		<>
			<DropdownMenu open={open} onOpenChange={setOpen}>
				<DropdownMenuTrigger asChild>
					<Button
						type="button"
						variant="ghost"
						className={cn(
							"h-auto w-full justify-start gap-3 rounded-lg px-2! py-2 text-left hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground",
							mobile
								? "min-h-11 border bg-muted/20"
								: "group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
						)}
						aria-label="Меню пользователя">
						<div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-sm font-semibold">
							{getInitials(user.login)}
						</div>
						<div className={cn("min-w-0 flex-1", !mobile && "group-data-[collapsible=icon]:hidden")}>
							<div className="truncate text-sm font-medium">{user.login}</div>
						</div>
						<ChevronsUpDownIcon
							data-icon="inline-end"
							className={cn(
								"ml-auto text-muted-foreground",
								!mobile && "group-data-[collapsible=icon]:hidden"
							)}
						/>
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent
					side="right"
					align="end"
					className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
					<DropdownMenuLabel className="px-2 py-2">
						<div className="flex items-center gap-3">
							<div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-sm font-semibold">
								{getInitials(user.login)}
							</div>
							<div className="min-w-0">
								<div className="truncate text-sm font-medium text-foreground">{user.login}</div>
								<div className="mt-1">
									<Badge variant="secondary">{roleLabels[user.role]}</Badge>
								</div>
							</div>
						</div>
					</DropdownMenuLabel>
					<DropdownMenuSeparator />
					<DropdownMenuGroup>
						<ThemeMenuItem />
						<DropdownMenuItem
							onSelect={() => {
								setOpen(false);
								window.requestAnimationFrame(() => setChangePasswordOpen(true));
							}}>
							Сменить пароль
						</DropdownMenuItem>
					</DropdownMenuGroup>
					{canManageUsers(user.role) ? (
						<>
							<DropdownMenuSeparator />
							<DropdownMenuGroup>
								<DropdownMenuItem asChild onSelect={() => setOpen(false)}>
									<Link to="/app/users" search={{ create: true }}>
										<UserPlusIcon />
										Создать пользователя
									</Link>
								</DropdownMenuItem>
								<DropdownMenuItem asChild onSelect={() => setOpen(false)}>
									<Link to="/app/users">
										<UsersIcon />
										Управление профилями
									</Link>
								</DropdownMenuItem>
							</DropdownMenuGroup>
						</>
					) : null}
					<DropdownMenuSeparator />
					<DropdownMenuGroup>
						<LogoutMenuItem onSelect={handleLogoutSelect} />
					</DropdownMenuGroup>
				</DropdownMenuContent>
			</DropdownMenu>
			<ChangePasswordDialog open={changePasswordOpen} onOpenChange={setChangePasswordOpen} />
			<LogoutConfirmDialog open={logoutConfirmOpen} onOpenChange={setLogoutConfirmOpen} />
		</>
	);
}

function getInitials(value: string) {
	return value.slice(0, 2).toUpperCase();
}

function getNavigationItems(role: AuthSession["role"]) {
	const items: Array<{
		to:
			| "/app"
			| "/app/installation"
			| "/app/import"
			| "/app/history"
			| "/app/backdated"
			| "/app/users"
			| "/app/database"
			| "/app/remarks"
			| "/app/complaints";
		label: string;
		icon: typeof MapIcon;
	}> = [
		{
			to: "/app" as const,
			label: "Карта демонтажа",
			icon: MapIcon,
		},
		{
			to: "/app/database",
			label: "Состояние кабелей",
			icon: DatabaseIcon,
		},
		{
			to: "/app/installation" as const,
			label: "Монтаж",
			icon: KanbanIcon,
		},
		{
			to: "/app/remarks" as const,
			label: "Замечания",
			icon: MessageSquareIcon,
		},
	];

	if (COMPLAINTS_ENABLED) {
		items.push({ to: "/app/complaints", label: "Жалобы", icon: MessageSquareIcon });
	}

	if (canUploadSnapshot(role)) {
		items.push({
			to: "/app/import" as const,
			label: "Загрузка данных",
			icon: FileSpreadsheetIcon,
		});
	}

	if (canViewAudit(role)) {
		items.push(
			{
				to: "/app/history" as const,
				label: "История",
				icon: HistoryIcon,
			},
			{
				to: "/app/backdated" as const,
				label: "Задним числом",
				icon: FileClockIcon,
			}
		);
	}

	if (canManageUsers(role)) {
		items.push({
			to: "/app/users" as const,
			label: "Пользователи",
			icon: UsersIcon,
		});
	}

	return items;
}

function getPageTitle(pathname: string) {
	return (
		[
			["/app/import", "Загрузка данных"],
			["/app/installation", "Монтаж"],
			["/app/remarks", "Замечания"],
			["/app/complaints", "Жалобы"],
			["/app/history", "История изменений"],
			["/app/backdated", "Изменения задним числом"],
			["/app/users", "Пользователи"],
			["/app/database", "Состояние кабелей"],
		].find(([path]) => pathname.startsWith(path))?.[1] ?? "Карта демонтажа"
	);
}
