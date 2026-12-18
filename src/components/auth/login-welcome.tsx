import { Layers3 } from "lucide-react";
import type { ReactNode } from "react";

import { ThemeToggle } from "@/components/layout/theme-toggle";
import { PROJECT_NAME } from "@/lib/auth/shared";

function FloorOutline() {
	return (
		<svg className="login-floors" viewBox="0 0 640 610" fill="none" aria-hidden="true" focusable="false">
			<defs>
				<linearGradient id="floor-glass" x2="0.8" y2="1">
					<stop stopColor="currentColor" stopOpacity=".24" />
					<stop offset="1" stopColor="var(--login-surface)" stopOpacity=".85" />
				</linearGradient>
				<pattern id="floor-grid" width="32" height="32" patternUnits="userSpaceOnUse">
					<path d="M32 0H0V32" stroke="currentColor" strokeOpacity=".35" />
				</pattern>
				<g id="floor-level" stroke="currentColor" strokeLinejoin="round">
					<path
						d="M76 204v8l208 87.36 160-67.2v-8l-160 67.2ZM396 204v8l72-30.24v-8ZM516 193.92v8l48-20.16v-8Z"
						fill="currentColor"
						fillOpacity=".15"
					/>
					<g transform="matrix(1 -.42 1 .42 76 204)">
						<path fill="url(#floor-glass)" d="M0 0H280V208H232V160H160V208H0Z" />
						<path d="M0 0H280V208H232V160H160V208H0Z" fill="url(#floor-grid)" />
						<path
							d="M0 64h36m18 0h74V0m-64 0v64m96-64v90h48V0m0 64h36m18 0h18M0 112h96v48h64m-96-48v96m64-48v48m104-48v-48h48"
							strokeWidth="2"
						/>
						<path d="M110 82h36v44h-36zM110 90h36m-36 8h36m-36 8h36m-36 8h36m-36 8h36" />
					</g>
					<path d="M76 204l208 87.36 160-67.2-48-20.16 72-30.24 48 20.16 48-20.16" strokeWidth="2" />
				</g>
			</defs>
			<g stroke="currentColor" opacity=".42">
				<path
					strokeDasharray="4 6"
					d="M76 144v380M356 32v370M564 112v370M284 240v344M444 172v330M516 152v344"
				/>
				<path d="M12 423l380 160M12 483l426-179M150 586l478-201M260 294l368 155" />
				<path d="M48 204h56m224-118h56m152 88h56M256 544h56" />
			</g>
			<use href="#floor-level" y="252" opacity=".45" />
			<use href="#floor-level" y="168" opacity=".7" />
			<use href="#floor-level" y="84" className="login-lit-floor" />
			<use href="#floor-level" />
			<g fill="currentColor">
				<circle cx="76" cy="204" r="3" />
				<circle cx="356" cy="86" r="3" />
				<circle cx="564" cy="174" r="3" />
				<circle cx="284" cy="544" r="3" />
			</g>
		</svg>
	);
}

export function LoginWelcome({ children }: { children: ReactNode }) {
	return (
		<main className="login-welcome">
			<header className="flex items-center justify-between">
				<div className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
					<Layers3 className="size-7 text-[var(--login-accent)]" aria-hidden="true" />
					{PROJECT_NAME}
				</div>
				<ThemeToggle className="size-11 rounded-full" />
			</header>
			<div className="login-content">
				<div className="login-panel">
					<h1 className="font-semibold tracking-tight">С возвращением</h1>
					<p className="mt-3 mb-8 text-base text-foreground/75">Введите логин и пароль для входа.</p>
					{children}
				</div>
				<FloorOutline />
			</div>
		</main>
	);
}
