import { StarIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { ProgressCounts } from "./progress";
import { InstallationProgress } from "./progress-bar";

export function MapToolbar({
	priorityOnly,
	filter,
	counts,
}: {
	priorityOnly: boolean;
	filter: () => void;
	counts: ProgressCounts;
}) {
	return (
		<header className="flex items-center border-b bg-(--glass) py-1 pr-2">
			<InstallationProgress counts={counts} overall />
			<Button
				variant={priorityOnly ? "secondary" : "ghost"}
				size="sm"
				aria-pressed={priorityOnly}
				aria-label="Первоочередные кабели"
				title="Только первоочередные кабели"
				onClick={filter}
				className={cn("px-2", priorityOnly && "text-violet-700 dark:text-violet-300")}>
				<StarIcon className={priorityOnly ? "fill-current" : ""} />
				<span className="hidden md:inline">Первоочередные</span>
				{counts.outstanding}
			</Button>
		</header>
	);
}
