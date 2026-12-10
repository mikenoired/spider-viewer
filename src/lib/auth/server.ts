import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";
import type { CookieSerializeOptions } from "cookie-es";
import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { jwtVerify, SignJWT } from "jose";

import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";

import { hashPassword, verifyPassword } from "./password";
import type {
	AuthSession,
	ChangeOwnPasswordInput,
	CreateManagedUserInput,
	LoginInput,
	ManagedUsersView,
	ManagedUserView,
	RegisterInput,
	UpdateManagedUserDepartmentInput,
	UpdateManagedUserLoginInput,
	UpdateManagedUserPasswordInput,
	UpdateManagedUserRoleInput,
} from "./shared";
import {
	AUTH_COOKIE_NAME,
	changeOwnPasswordSchema,
	createManagedUserSchema,
	loginSchema,
	normalizeLogin,
	registerSchema,
	updateManagedUserDepartmentSchema,
	updateManagedUserLoginSchema,
	updateManagedUserPasswordSchema,
	updateManagedUserRoleSchema,
} from "./shared";

const AUTH_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;

function getJwtSecret() {
	const secret = process.env.JWT_SECRET;

	if (!secret) throw new Error("JWT_SECRET is not configured.");

	return new TextEncoder().encode(secret);
}

function shouldUseSecureAuthCookie() {
	const configuredValue = process.env.AUTH_COOKIE_SECURE?.trim().toLowerCase();

	if (configuredValue === "true") return true;
	if (configuredValue === "false") return false;

	return process.env.NODE_ENV === "production";
}

function getAuthCookieOptions(): CookieSerializeOptions {
	return {
		httpOnly: true,
		path: "/",
		sameSite: "lax",
		secure: shouldUseSecureAuthCookie(),
		maxAge: AUTH_COOKIE_MAX_AGE,
	};
}

async function createAuthToken(session: AuthSession, sessionVersion = 0) {
	return new SignJWT({
		sessionVersion,
		login: session.login,
		role: session.role,
	})
		.setProtectedHeader({ alg: "HS256" })
		.setSubject(session.id)
		.setIssuedAt()
		.setExpirationTime("7d")
		.sign(getJwtSecret());
}

async function verifyAuthToken(token: string) {
	const { payload } = await jwtVerify(token, getJwtSecret());
	return payload;
}

function toManagedUserView(user: {
	id: string;
	login: string;
	role: ManagedUserView["role"];
	department: ManagedUserView["department"];
	status: ManagedUserView["status"];
	createdAt: Date;
	reviewedAt: Date | null;
}) {
	return {
		id: user.id,
		login: user.login,
		role: user.role,
		department: user.department,
		status: user.status,
		createdAt: user.createdAt.toISOString(),
		reviewedAt: user.reviewedAt?.toISOString() ?? null,
	} satisfies ManagedUserView;
}

async function ensureLegacyAuthUsersReconciled() {
	// Legacy databases may not contain the removed `admin` enum value.
	// Authentication must not issue a query with that unavailable value.
}

async function hasSuperAdminAccount() {
	const db = getDb();
	const [superAdmin] = await db
		.select({
			id: users.id,
		})
		.from(users)
		.where(and(eq(users.role, "super-admin"), eq(users.status, "active")))
		.limit(1);

	return Boolean(superAdmin);
}

async function getSuperAdminCount() {
	const db = getDb();
	const rows = await db
		.select({
			id: users.id,
		})
		.from(users)
		.where(and(eq(users.role, "super-admin"), eq(users.status, "active")));

	return rows.length;
}

async function createAndSignInBootstrapSuperAdmin(login: string, password: string) {
	const db = getDb();
	const now = new Date();
	const passwordHash = await hashPassword(password);
	const [createdUser] = await db
		.insert(users)
		.values({
			login,
			passwordHash,
			role: "super-admin",
			department: "tai",
			status: "active",
			reviewedByUserId: null,
			reviewedAt: now,
			createdAt: now,
			updatedAt: now,
		})
		.returning({
			id: users.id,
			login: users.login,
			role: users.role,
			department: users.department,
		});

	if (!createdUser) throw new Error("Не удалось создать первого суперпользователя.");

	const session = {
		id: createdUser.id,
		login: createdUser.login,
		role: createdUser.role,
		department: createdUser.department,
	} satisfies AuthSession;
	const token = await createAuthToken(session);

	const { startAccountAction } = await import("./account-actions.server");
	await startAccountAction(session, "login", "succeeded");
	setCookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());

	return session;
}

export async function getAuthBootstrapState() {
	await ensureLegacyAuthUsersReconciled();

	return {
		hasSuperAdmin: await hasSuperAdminAccount(),
	};
}

export async function getCurrentSession() {
	await ensureLegacyAuthUsersReconciled();

	const token = getCookie(AUTH_COOKIE_NAME);

	if (!token) return null;

	try {
		const payload = await verifyAuthToken(token);

		if (!payload.sub) {
			deleteCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
			return null;
		}

		const db = getDb();
		const [user] = await db
			.select({
				id: users.id,
				login: users.login,
				role: users.role,
				department: users.department,
				status: users.status,
				deletedAt: users.deletedAt,
				sessionVersion: users.sessionVersion,
			})
			.from(users)
			.where(eq(users.id, payload.sub))
			.limit(1);

		if (
			!user ||
			user.status !== "active" ||
			user.deletedAt ||
			(payload.sessionVersion ?? 0) !== user.sessionVersion
		) {
			deleteCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
			return null;
		}

		return {
			id: user.id,
			login: user.login,
			role: user.role,
			department: user.department,
		} satisfies AuthSession;
	} catch {
		deleteCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
		return null;
	}
}

export async function loginWithCredentials(input: LoginInput) {
	await ensureLegacyAuthUsersReconciled();

	const { login, password } = loginSchema.parse(input);
	const db = getDb();
	const [user] = await db
		.select({
			id: users.id,
			login: users.login,
			passwordHash: users.passwordHash,
			role: users.role,
			department: users.department,
			status: users.status,
			deletedAt: users.deletedAt,
			sessionVersion: users.sessionVersion,
		})
		.from(users)
		.where(eq(users.login, normalizeLogin(login)))
		.limit(1);

	if (!user || user.deletedAt) throw new Error("Неверный логин или пароль.");

	const passwordMatches = await verifyPassword(password, user.passwordHash);

	if (!passwordMatches) throw new Error("Неверный логин или пароль.");
	if (user.status === "pending") throw new Error("Регистрация ещё не подтверждена суперпользователем.");
	if (user.status === "rejected")
		throw new Error("Заявка на регистрацию была отклонена. Подайте её повторно.");

	const session = {
		id: user.id,
		login: user.login,
		role: user.role,
		department: user.department,
	} satisfies AuthSession;

	const token = await createAuthToken(session, user.sessionVersion);

	const { startAccountAction } = await import("./account-actions.server");
	await startAccountAction(session, "login", "succeeded");
	setCookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());

	return session;
}

export async function registerWithCredentials(input: RegisterInput) {
	await ensureLegacyAuthUsersReconciled();

	const { login, password } = registerSchema.parse(input);
	const normalizedLogin = normalizeLogin(login);
	const db = getDb();
	const hasSuperAdmin = await hasSuperAdminAccount();

	if (!hasSuperAdmin) {
		const [existingBootstrapUser] = await db
			.select({
				id: users.id,
			})
			.from(users)
			.where(eq(users.login, normalizedLogin))
			.limit(1);

		if (existingBootstrapUser) {
			throw new Error("Пользователь с таким логином уже существует.");
		}

		return createAndSignInBootstrapSuperAdmin(normalizedLogin, password);
	}

	throw new Error("Публичная регистрация закрыта. Пользователей создаёт суперпользователь.");
}

export async function createManagedUser(input: CreateManagedUserInput, creator: AuthSession) {
	await ensureLegacyAuthUsersReconciled();

	const { login, password, role, department } = createManagedUserSchema.parse(input);
	const normalizedLogin = normalizeLogin(login);
	const db = getDb();
	const now = new Date();
	const [existingUser] = await db
		.select({
			id: users.id,
			status: users.status,
			deletedAt: users.deletedAt,
		})
		.from(users)
		.where(eq(users.login, normalizedLogin))
		.limit(1);

	if (existingUser?.deletedAt) throw new Error("Логин удалённого аккаунта занят.");

	if (existingUser?.status === "active") {
		throw new Error("Пользователь с таким логином уже существует.");
	}

	if (existingUser?.status === "pending") {
		throw new Error("Заявка с таким логином уже ожидает подтверждения.");
	}

	const passwordHash = await hashPassword(password);

	if (existingUser?.status === "rejected") {
		await db
			.update(users)
			.set({
				passwordHash,
				role,
				department,
				status: "active",
				reviewedByUserId: creator.id,
				reviewedAt: now,
				updatedAt: now,
			})
			.where(and(eq(users.id, existingUser.id), isNull(users.deletedAt)));
	} else {
		await db.insert(users).values({
			login: normalizedLogin,
			passwordHash,
			role,
			department,
			status: "active",
			reviewedByUserId: creator.id,
			reviewedAt: now,
			createdAt: now,
			updatedAt: now,
		});
	}

	return {
		success: true,
	};
}

export async function updateManagedUserRole(input: UpdateManagedUserRoleInput, reviewer: AuthSession) {
	await ensureLegacyAuthUsersReconciled();

	const { userId, role } = updateManagedUserRoleSchema.parse(input);
	const db = getDb();
	const now = new Date();
	const [user] = await db
		.select({
			id: users.id,
			role: users.role,
			status: users.status,
			deletedAt: users.deletedAt,
		})
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);

	if (!user || user.deletedAt) throw new Error("Пользователь не найден.");
	if (user.status !== "active") throw new Error("Роль можно менять только активному пользователю.");
	if (user.role === role) return { success: true };

	if (user.role === "super-admin" && role !== "super-admin") {
		const superAdminCount = await getSuperAdminCount();

		if (superAdminCount <= 1) {
			throw new Error("Нельзя снять роль с последнего суперпользователя.");
		}
	}

	await db
		.update(users)
		.set({
			role,
			reviewedByUserId: reviewer.id,
			reviewedAt: now,
			updatedAt: now,
		})
		.where(and(eq(users.id, user.id), isNull(users.deletedAt)));

	return { success: true };
}

export async function updateManagedUserDepartment(
	input: UpdateManagedUserDepartmentInput,
	reviewer: AuthSession
) {
	await ensureLegacyAuthUsersReconciled();

	const { userId, department } = updateManagedUserDepartmentSchema.parse(input);
	const db = getDb();
	const [user] = await db
		.select({ id: users.id, status: users.status, deletedAt: users.deletedAt, department: users.department })
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);

	if (!user || user.deletedAt) throw new Error("Пользователь не найден.");
	if (user.status !== "active") throw new Error("Подразделение можно менять только активному пользователю.");
	if (user.department === department) return { success: true };

	await db
		.update(users)
		.set({ department, reviewedByUserId: reviewer.id, reviewedAt: new Date(), updatedAt: new Date() })
		.where(and(eq(users.id, user.id), isNull(users.deletedAt)));

	return { success: true };
}

export async function getManagedUsers() {
	await ensureLegacyAuthUsersReconciled();

	const db = getDb();
	const rows = await db
		.select({
			id: users.id,
			login: users.login,
			role: users.role,
			department: users.department,
			status: users.status,
			deletedAt: users.deletedAt,
			createdAt: users.createdAt,
			reviewedAt: users.reviewedAt,
		})
		.from(users)
		.where(isNull(users.deletedAt))
		.orderBy(desc(users.createdAt), asc(users.login));

	const items = rows.map(toManagedUserView);
	const active = items
		.filter((item) => item.status === "active")
		.sort((left, right) => {
			if (left.role !== right.role) {
				return left.role === "super-admin" ? -1 : 1;
			}

			return left.login.localeCompare(right.login, "ru", {
				sensitivity: "base",
			});
		});

	return {
		pending: items.filter((item) => item.status === "pending"),
		active,
		rejected: items.filter((item) => item.status === "rejected"),
	} satisfies ManagedUsersView;
}

export async function approvePendingUser(userId: string, reviewer: AuthSession) {
	await ensureLegacyAuthUsersReconciled();

	const db = getDb();
	const now = new Date();
	const [user] = await db
		.select({
			id: users.id,
			role: users.role,
			status: users.status,
			deletedAt: users.deletedAt,
		})
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);

	if (!user || user.deletedAt) throw new Error("Пользователь не найден.");
	if (user.role === "super-admin") throw new Error("Суперпользователь не подтверждается через эту форму.");
	if (user.status === "active") throw new Error("Пользователь уже подтверждён.");
	if (user.status === "rejected") throw new Error("Отклонённую заявку нужно подать заново.");

	await db
		.update(users)
		.set({
			role: "user",
			status: "active",
			reviewedByUserId: reviewer.id,
			reviewedAt: now,
			updatedAt: now,
		})
		.where(and(eq(users.id, user.id), isNull(users.deletedAt)));

	return { success: true };
}

export async function rejectPendingUser(userId: string, reviewer: AuthSession) {
	await ensureLegacyAuthUsersReconciled();

	const db = getDb();
	const now = new Date();
	const [user] = await db
		.select({
			id: users.id,
			role: users.role,
			status: users.status,
			deletedAt: users.deletedAt,
		})
		.from(users)
		.where(eq(users.id, userId))
		.limit(1);

	if (!user || user.deletedAt) throw new Error("Пользователь не найден.");
	if (user.role === "super-admin")
		throw new Error("Суперпользователь не может быть отклонён через эту форму.");
	if (user.status === "active")
		throw new Error("Активного пользователя нельзя отклонить через список заявок.");
	if (user.status === "rejected") throw new Error("Заявка уже отклонена.");

	await db
		.update(users)
		.set({
			role: "user",
			status: "rejected",
			reviewedByUserId: reviewer.id,
			reviewedAt: now,
			updatedAt: now,
		})
		.where(and(eq(users.id, user.id), isNull(users.deletedAt)));

	return { success: true };
}

export async function logout() {
	deleteCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
}

function assertSuperAdmin(actor: AuthSession) {
	if (actor.role !== "super-admin") throw new Error("Недостаточно прав для выполнения действия.");
}

async function getEditableUser(userId: string) {
	const [user] = await getDb()
		.select()
		.from(users)
		.where(and(eq(users.id, userId), isNull(users.deletedAt)))
		.limit(1);
	if (!user) throw new Error("Пользователь не найден.");
	return user;
}

function finishCredentialChange(userId: string, actor: AuthSession) {
	const requiresLogin = userId === actor.id;
	if (requiresLogin) deleteCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
	return { success: true, requiresLogin };
}

export async function updateManagedUserLogin(input: UpdateManagedUserLoginInput, actor: AuthSession) {
	assertSuperAdmin(actor);
	const { userId, login } = updateManagedUserLoginSchema.parse(input);
	const normalizedLogin = normalizeLogin(login);
	const user = await getEditableUser(userId);
	if (user.login === normalizedLogin) return { success: true, requiresLogin: false };
	const db = getDb();
	const [existing] = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.login, normalizedLogin))
		.limit(1);
	if (existing) throw new Error("Пользователь с таким логином уже существует.");
	try {
		const changed = await db
			.update(users)
			.set({
				login: normalizedLogin,
				sessionVersion: sql`${users.sessionVersion} + 1`,
				updatedAt: new Date(),
			})
			.where(and(eq(users.id, userId), isNull(users.deletedAt)))
			.returning({ id: users.id });
		if (!changed.length) throw new Error("Пользователь не найден.");
	} catch (error) {
		const cause = error instanceof Error && "cause" in error ? error.cause : error;
		if (cause && typeof cause === "object" && "code" in cause && cause.code === "23505")
			throw new Error("Пользователь с таким логином уже существует.");
		throw error;
	}
	return finishCredentialChange(userId, actor);
}

export async function updateManagedUserPassword(input: UpdateManagedUserPasswordInput, actor: AuthSession) {
	assertSuperAdmin(actor);
	const { userId, password } = updateManagedUserPasswordSchema.parse(input);
	await getEditableUser(userId);
	const passwordHash = await hashPassword(password);
	const changed = await getDb()
		.update(users)
		.set({ passwordHash, sessionVersion: sql`${users.sessionVersion} + 1`, updatedAt: new Date() })
		.where(and(eq(users.id, userId), isNull(users.deletedAt)))
		.returning({ id: users.id });
	if (!changed.length) throw new Error("Пользователь не найден.");
	return finishCredentialChange(userId, actor);
}

export async function changeOwnPassword(input: ChangeOwnPasswordInput, actor: AuthSession) {
	const { currentPassword, password } = changeOwnPasswordSchema.parse(input);
	const user = await getEditableUser(actor.id);
	if (user.status !== "active") throw new Error("Требуется авторизация.");
	if (!(await verifyPassword(currentPassword, user.passwordHash))) throw new Error("Текущий пароль неверен.");
	const passwordHash = await hashPassword(password);
	const changed = await getDb()
		.update(users)
		.set({ passwordHash, sessionVersion: sql`${users.sessionVersion} + 1`, updatedAt: new Date() })
		.where(
			and(
				eq(users.id, actor.id),
				eq(users.passwordHash, user.passwordHash),
				eq(users.sessionVersion, user.sessionVersion),
				eq(users.status, "active"),
				isNull(users.deletedAt)
			)
		)
		.returning({ id: users.id });
	if (!changed.length) throw new Error("Данные аккаунта изменились. Войдите снова.");
	return finishCredentialChange(actor.id, actor);
}

export async function deleteManagedUser(userId: string, actor: AuthSession) {
	assertSuperAdmin(actor);
	const user = await getEditableUser(userId);
	if (user.role === "super-admin") throw new Error("Нельзя удалить суперпользователя.");
	const changed = await getDb()
		.update(users)
		.set({
			deletedAt: new Date(),
			status: "rejected",
			sessionVersion: sql`${users.sessionVersion} + 1`,
			updatedAt: new Date(),
		})
		.where(and(eq(users.id, userId), ne(users.role, "super-admin"), isNull(users.deletedAt)))
		.returning({ id: users.id });
	if (!changed.length) throw new Error("Аккаунт удалён или стал суперпользователем. Обновите список.");
	return { success: true };
}
