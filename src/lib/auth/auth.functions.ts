import { createServerFn } from "@tanstack/react-start";

import { requireRole, requireSession } from "./guards";
import {
	changeOwnPasswordSchema,
	createManagedUserSchema,
	loginSchema,
	registerSchema,
	updateManagedUserDepartmentSchema,
	updateManagedUserLoginSchema,
	updateManagedUserPasswordSchema,
	updateManagedUserRoleSchema,
	userModerationSchema,
} from "./shared";

export const getCurrentSession = createServerFn({ method: "GET" }).handler(async () => {
	const { getCurrentSession } = await import("./server");
	return getCurrentSession();
});

export const getAuthBootstrapState = createServerFn({ method: "GET" }).handler(async () => {
	const { getAuthBootstrapState } = await import("./server");
	return getAuthBootstrapState();
});

export const login = createServerFn({ method: "POST" })
	.validator(loginSchema)
	.handler(async ({ data }) => {
		const { loginWithCredentials } = await import("./server");
		return loginWithCredentials(data);
	});

export const registerUser = createServerFn({ method: "POST" })
	.validator(registerSchema)
	.handler(async ({ data }) => {
		const { registerWithCredentials } = await import("./server");
		return registerWithCredentials(data);
	});

export const createManagedUser = createServerFn({ method: "POST" })
	.validator(createManagedUserSchema)
	.handler(async ({ data }) => {
		const creator = await requireRole(["super-admin"]);
		const { createManagedUser } = await import("./server");
		return createManagedUser(data, creator);
	});

export const updateManagedUserRole = createServerFn({ method: "POST" })
	.validator(updateManagedUserRoleSchema)
	.handler(async ({ data }) => {
		const reviewer = await requireRole(["super-admin"]);
		const { updateManagedUserRole } = await import("./server");
		return updateManagedUserRole(data, reviewer);
	});

export const updateManagedUserDepartment = createServerFn({ method: "POST" })
	.validator(updateManagedUserDepartmentSchema)
	.handler(async ({ data }) => {
		const reviewer = await requireRole(["super-admin"]);
		const { updateManagedUserDepartment } = await import("./server");
		return updateManagedUserDepartment(data, reviewer);
	});

export const getManagedUsers = createServerFn({ method: "GET" }).handler(async () => {
	await requireRole(["super-admin"]);
	const { getManagedUsers } = await import("./server");
	return getManagedUsers();
});

export const approveUserRegistration = createServerFn({ method: "POST" })
	.validator(userModerationSchema)
	.handler(async ({ data }) => {
		const reviewer = await requireRole(["super-admin"]);
		const { approvePendingUser } = await import("./server");
		return approvePendingUser(data.userId, reviewer);
	});

export const rejectUserRegistration = createServerFn({ method: "POST" })
	.validator(userModerationSchema)
	.handler(async ({ data }) => {
		const reviewer = await requireRole(["super-admin"]);
		const { rejectPendingUser } = await import("./server");
		return rejectPendingUser(data.userId, reviewer);
	});

export const logout = createServerFn({ method: "POST" }).handler(async () => {
	const { logout } = await import("./server");
	await logout();

	return { success: true };
});

export const updateManagedUserLogin = createServerFn({ method: "POST" })
	.validator(updateManagedUserLoginSchema)
	.handler(async ({ data }) => {
		const actor = await requireRole(["super-admin"]);
		const { updateManagedUserLogin } = await import("./server");
		return updateManagedUserLogin(data, actor);
	});

export const updateManagedUserPassword = createServerFn({ method: "POST" })
	.validator(updateManagedUserPasswordSchema)
	.handler(async ({ data }) => {
		const actor = await requireRole(["super-admin"]);
		const { updateManagedUserPassword } = await import("./server");
		return updateManagedUserPassword(data, actor);
	});

export const changeOwnPassword = createServerFn({ method: "POST" })
	.validator(changeOwnPasswordSchema)
	.handler(async ({ data }) => {
		const actor = await requireSession();
		const { changeOwnPassword } = await import("./server");
		return changeOwnPassword(data, actor);
	});

export const deleteManagedUser = createServerFn({ method: "POST" })
	.validator(userModerationSchema)
	.handler(async ({ data }) => {
		const actor = await requireRole(["super-admin"]);
		const { deleteManagedUser } = await import("./server");
		return deleteManagedUser(data.userId, actor);
	});
