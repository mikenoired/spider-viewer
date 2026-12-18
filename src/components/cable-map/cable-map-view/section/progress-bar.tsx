import { cn } from "@/lib/utils";

import type { ProgressCounts } from "./progress";
export function InstallationProgress({
	counts,
	overall = false,
	compact = false,
}: {
	counts: ProgressCounts;
	overall?: boolean;
	compact?: boolean;
}) {
	const { total, mounted, commissioned, remaining, priority, outstanding, mountPercent, commissionPercent } =
		counts;
	return (
		<div
			data-mounted={mounted}
			data-commissioned={commissioned}
			data-total={total}
			data-progress={overall ? "overall" : "floor"}
			className={cn(
				"text-xs tabular-nums",
				overall
					? "flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1 sm:px-4"
					: "mt-2 grid gap-1"
			)}
			title={mounted + " из " + total + " смонтировано, " + commissioned + " налажено"}>
			<div
				className={cn(
					"flex items-center justify-between gap-2",
					overall && "flex-1 basis-full sm:basis-auto",
					compact && "flex-wrap"
				)}>
				<span className="shrink-0 font-medium">
					{overall ? "Монтаж" : "Монтаж этажа"} · {mounted}/{total}
				</span>
				<div
					className="flex h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-muted-foreground/20"
					aria-hidden="true">
					<span className="bg-emerald-500" style={{ width: commissionPercent + "%" }} />
					<span className="bg-orange-500" style={{ width: mountPercent - commissionPercent + "%" }} />
				</div>
				<b>{total ? mountPercent.toLocaleString("ru-RU") + "%" : "—"}</b>
			</div>
			<div
				className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1", compact && "sr-only")}>
				<span>
					<span aria-hidden="true" className="mr-1 inline-block size-2 rounded-full bg-orange-500" />
					Без наладки · {mounted - commissioned}
				</span>
				<span>
					<span aria-hidden="true" className="mr-1 inline-block size-2 rounded-full bg-emerald-500" />
					Наладка · {commissioned} {total ? "(" + commissionPercent.toLocaleString("ru-RU") + "%)" : ""}
				</span>
			</div>
			{!overall && (
				<span className="text-muted-foreground">
					Осталось смонтировать · {remaining} · Первоочередные · {outstanding}/{priority}
				</span>
			)}
		</div>
	);
}
