import { createFileRoute, redirect } from "@tanstack/react-router";

import { LoginForm } from "@/components/auth/login-form";
import { LoginWelcome } from "@/components/auth/login-welcome";
import { getAuthBootstrapState } from "@/lib/auth/auth.functions";

export const Route = createFileRoute("/login")({
	beforeLoad: async ({ context }) => {
		if (context.auth) throw redirect({ to: "/app" });

		const bootstrapState = await getAuthBootstrapState();

		if (!bootstrapState.hasSuperAdmin) throw redirect({ to: "/register" });
	},
	component: LoginPage,
});

function LoginPage() {
	return (
		<LoginWelcome>
			<LoginForm />
		</LoginWelcome>
	);
}
