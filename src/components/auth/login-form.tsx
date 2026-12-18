"use client";

import { useForm } from "@tanstack/react-form";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowRightIcon, LockKeyholeIcon, UserRoundIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { login } from "@/lib/auth/auth.functions";
import type { LoginInput } from "@/lib/auth/shared";
import { loginSchema } from "@/lib/auth/shared";

import { loginTransition } from "./login-transition";

function toFieldErrors(errors: Array<unknown>) {
	return errors.flatMap((error) => {
		if (typeof error === "string") return [{ message: error }];

		if (error && typeof error === "object" && "message" in error && typeof error.message === "string")
			return [{ message: error.message }];

		return [];
	});
}

export function LoginForm() {
	const [submitError, setSubmitError] = useState<string | null>(null);
	const navigate = useNavigate();
	const router = useRouter();

	const form = useForm({
		defaultValues: {
			login: "",
			password: "",
		} satisfies LoginInput,
		validators: {
			onSubmit: loginSchema,
		},
		onSubmit: async ({ value }) => {
			setSubmitError(null);

			try {
				await login({ data: value });
				// Re-running /login would redirect before the transition. /app rechecks the session.
				router.clearCache();
				await navigate({ to: "/app", viewTransition: loginTransition() });
			} catch (error) {
				const message = error instanceof Error ? error.message : "Не удалось выполнить вход.";

				setSubmitError(message);
				toast.error(message);
			}
		},
	});

	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}>
			<FieldGroup>
				<form.Field name="login" validators={{ onBlur: loginSchema.shape.login }}>
					{(field) => {
						const errors = toFieldErrors(field.state.meta.errors);

						return (
							<Field data-invalid={errors.length > 0 || undefined}>
								<FieldLabel htmlFor={field.name}>Логин</FieldLabel>
								<div className="relative">
									<UserRoundIcon
										className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-foreground/65"
										aria-hidden="true"
									/>
									<Input
										className="h-12 bg-card pl-11 md:text-base"
										id={field.name}
										name={field.name}
										autoComplete="username"
										value={field.state.value}
										onBlur={field.handleBlur}
										onChange={(event) => field.handleChange(event.target.value)}
										aria-invalid={errors.length > 0}
									/>
								</div>
								<FieldError errors={errors} />
							</Field>
						);
					}}
				</form.Field>
				<form.Field name="password" validators={{ onBlur: loginSchema.shape.password }}>
					{(field) => {
						const errors = toFieldErrors(field.state.meta.errors);

						return (
							<Field data-invalid={errors.length > 0 || undefined}>
								<FieldLabel htmlFor={field.name}>Пароль</FieldLabel>
								<div className="relative">
									<LockKeyholeIcon
										className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-foreground/65"
										aria-hidden="true"
									/>
									<Input
										className="h-12 bg-card pl-11 md:text-base"
										id={field.name}
										name={field.name}
										type="password"
										autoComplete="current-password"
										value={field.state.value}
										onBlur={field.handleBlur}
										onChange={(event) => field.handleChange(event.target.value)}
										aria-invalid={errors.length > 0}
									/>
								</div>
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
					<Button className="mt-2 h-12 gap-3 text-base" type="submit" disabled={!canSubmit || isSubmitting}>
						{isSubmitting ? <Spinner data-icon="inline-start" /> : null}
						Войти
						{!isSubmitting ? <ArrowRightIcon aria-hidden="true" /> : null}
					</Button>
				)}
			</form.Subscribe>
		</form>
	);
}
