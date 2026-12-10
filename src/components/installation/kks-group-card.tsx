"use client";

import { Progress } from "@/components/ui/progress";
import { type InstallationGroupView, shouldShowInstallationProgress } from "@/lib/installation/shared";
import { cn } from "@/lib/utils";

export function KksGroupCard({
	group,
	onOpen,
	className,
}: {
	group: InstallationGroupView;
	onOpen: () => void;
	className?: string;
}) {
	const showProgress = shouldShowInstallationProgress(group);
	const cableCount = group.kksItems.filter((item) => item.itemType === "cable").length;
	const mechanismCount = group.kksItems.filter((item) => item.itemType === "mechanism").length;

	return (
		<button
			type="button"
			onClick={onOpen}
			className={cn(
				"flex w-full shrink-0 flex-col gap-3 rounded-lg border bg-card p-3 text-left wrap-anywhere transition-colors hover:bg-accent/50",
				className
			)}>
			<div className="flex flex-col gap-1">
				<div className="text-sm font-medium text-foreground">{group.name}</div>
				<div className="text-xs text-muted-foreground">
					{mechanismCount} механизмов, {cableCount} кабелей
				</div>
			</div>
			{showProgress ? (
				<div className="flex flex-col gap-2">
					<div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
						<span>{group.progressPercent}%</span>
						<span>
							{group.doneCount} из {group.totalCount}
						</span>
					</div>
					<Progress value={group.progressPercent} />
				</div>
			) : null}
		</button>
	);
}
