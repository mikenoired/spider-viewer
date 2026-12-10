"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { getRemarkDetails } from "@/lib/cable-map/functions";

export function RemarkDetails({
	remarkId,
	label,
	className,
}: {
	remarkId: string;
	label: string;
	className?: string;
}) {
	const [details, setDetails] = useState<Awaited<ReturnType<typeof getRemarkDetails>> | null>(null);
	const [pending, setPending] = useState(false);
	const [failed, setFailed] = useState(false);

	async function load() {
		setPending(true);
		setFailed(false);
		try {
			setDetails(await getRemarkDetails({ data: remarkId }));
		} catch {
			setFailed(true);
		} finally {
			setPending(false);
		}
	}

	return (
		<details
			className={className}
			onToggle={(event) => {
				if (event.currentTarget.open && !details && !pending && !failed) void load();
			}}>
			<summary className="cursor-pointer font-medium">{label}</summary>
			{details ? (
				<div className="mt-2 grid grid-cols-1 gap-3 wrap-anywhere">
					<p className="whitespace-pre-wrap">{details.content}</p>
					{details.comment ? (
						<div>
							<div className="font-medium">Комментарий к замечанию</div>
							<p className="whitespace-pre-wrap">{details.comment}</p>
						</div>
					) : null}
					<div>
						<div className="font-medium">Позиции</div>
						{details.positions.length > 0 ? (
							<ul className="mt-1 max-h-64 list-disc overflow-y-auto pl-5">
								{details.positions.map((position) => (
									<li key={position.id}>
										{[position.label, position.journal, position.number].filter(Boolean).join(" · ")}
									</li>
								))}
							</ul>
						) : (
							<p className="text-muted-foreground">Конкретные позиции не указаны.</p>
						)}
					</div>
				</div>
			) : failed ? (
				<div className="mt-2 flex flex-wrap items-center gap-2">
					<p role="alert">Не удалось загрузить замечание.</p>
					<Button type="button" size="sm" variant="outline" onClick={() => void load()}>
						Повторить
					</Button>
				</div>
			) : (
				<p className="mt-2 text-muted-foreground" role="status">
					Загружаем замечание…
				</p>
			)}
		</details>
	);
}
