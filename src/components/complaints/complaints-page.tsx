import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getComplaintImages, markComplaintViewed, setComplaintStatus } from "@/lib/complaints/functions";
import type { Complaint, ComplaintImageMimeType, ComplaintStatus } from "@/lib/complaints/shared";

import { ComplaintForm } from "./complaint-form";

const statusLabels: Record<ComplaintStatus, string> = {
	new: "Новое",
	in_progress: "В работе",
	done: "Выполнено",
	irrelevant: "Не актуально",
};

type ComplaintImage = { id: number; mimeType: ComplaintImageMimeType; data: string };

function ComplaintImages({ id }: { id: number }) {
	const [images, setImages] = useState<ComplaintImage[] | null>(null);
	const [error, setError] = useState(false);
	const [attempt, setAttempt] = useState(0);

	useEffect(() => {
		let active = true;
		setError(false);
		void getComplaintImages({ data: { id } }).then(
			(result) => {
				if (active) setImages(result);
			},
			() => {
				if (active) setError(true);
			}
		);
		return () => {
			active = false;
		};
	}, [id, attempt]);

	if (error)
		return (
			<div role="alert" className="flex items-center gap-2">
				<span>Не удалось загрузить фотографии.</span>
				<Button type="button" variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>
					Повторить
				</Button>
			</div>
		);
	if (!images)
		return (
			<p role="status" className="text-muted-foreground text-sm">
				Загрузка фотографий…
			</p>
		);
	return (
		<div className="flex flex-wrap gap-2">
			{images.map((image, index) => (
				<a
					key={image.id}
					href={`data:${image.mimeType};base64,${image.data}`}
					download={`photo-${index + 1}`}
					aria-label={`Скачать фотографию ${index + 1}`}>
					<img
						src={`data:${image.mimeType};base64,${image.data}`}
						alt={`Фотография ${index + 1}`}
						className="h-28 w-28 rounded border object-cover"
					/>
				</a>
			))}
		</div>
	);
}

export function ComplaintsPage({
	initialComplaints,
	canManage,
}: {
	initialComplaints: Complaint[];
	canManage: boolean;
}) {
	const router = useRouter();
	const [openId, setOpenId] = useState<number | null>(null);
	const [pendingId, setPendingId] = useState<number | null>(null);
	const unread = initialComplaints.filter((item) => !item.viewedAt).length;

	async function open(complaint: Complaint) {
		if (openId === complaint.id) {
			setOpenId(null);
			return;
		}
		setOpenId(complaint.id);
		if (complaint.viewedAt) return;
		try {
			await markComplaintViewed({ data: { id: complaint.id } });
			window.dispatchEvent(new Event("complaints-changed"));
			await router.invalidate();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось отметить обращение просмотренным.");
		}
	}

	async function changeStatus(id: number, status: Exclude<ComplaintStatus, "new">) {
		setPendingId(id);
		try {
			await setComplaintStatus({ data: { id, status } });
			await router.invalidate();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось изменить статус.");
		} finally {
			setPendingId(null);
		}
	}

	return (
		<div className="space-y-4 p-4">
			<h1 className="text-2xl font-semibold">Жалобы и предложения</h1>
			{canManage ? (
				<Tabs defaultValue="list">
					<TabsList>
						<TabsTrigger value="list">Обращения{unread ? ` (${unread})` : ""}</TabsTrigger>
						<TabsTrigger value="send">Отправить</TabsTrigger>
					</TabsList>
					<TabsContent value="list" className="space-y-3">
						{initialComplaints.length === 0 ? (
							<p className="text-muted-foreground">Обращений пока нет.</p>
						) : null}
						{initialComplaints.map((complaint) => (
							<article key={complaint.id} className="rounded-lg border">
								<button
									type="button"
									aria-expanded={openId === complaint.id}
									onClick={() => void open(complaint)}
									className="hover:bg-muted/50 focus-visible:ring-ring flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg p-4 text-left focus-visible:ring-2 focus-visible:outline-none">
									<span className="font-medium">{complaint.authorName}</span>
									<span className="text-muted-foreground text-xs">
										{new Date(complaint.createdAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}
									</span>
									<Badge variant="outline">
										{complaint.category === "complaint" ? "Жалоба" : "Предложение"}
									</Badge>
									<Badge variant="outline">{statusLabels[complaint.status]}</Badge>
									{!complaint.viewedAt ? <Badge>Новое</Badge> : null}
									<span className="w-full truncate text-sm">{complaint.text}</span>
								</button>
								{openId === complaint.id ? (
									<div className="grid gap-4 border-t p-4">
										<p className="whitespace-pre-wrap break-words">{complaint.text}</p>
										{complaint.images.length ? (
											<ComplaintImages key={complaint.id} id={complaint.id} />
										) : null}
										<p className="text-muted-foreground text-sm">
											{complaint.viewedByName ? `Просмотрел: ${complaint.viewedByName}` : "Не просмотрено"}
										</p>
										<div className="flex flex-wrap items-center gap-2">
											<label htmlFor={`complaint-status-${complaint.id}`} className="text-sm font-medium">
												Статус
											</label>
											<select
												id={`complaint-status-${complaint.id}`}
												value={complaint.status}
												disabled={pendingId === complaint.id}
												onChange={(event) =>
													void changeStatus(
														complaint.id,
														event.target.value as Exclude<ComplaintStatus, "new">
													)
												}
												className="border-input bg-background focus-visible:ring-ring rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50">
												<option value="new" disabled>
													Новое
												</option>
												<option value="in_progress">В работе</option>
												<option value="done">Выполнено</option>
												<option value="irrelevant">Не актуально</option>
											</select>
										</div>
									</div>
								) : null}
							</article>
						))}
					</TabsContent>
					<TabsContent value="send">
						<ComplaintForm onSubmitted={() => void router.invalidate()} />
					</TabsContent>
				</Tabs>
			) : (
				<ComplaintForm />
			)}
		</div>
	);
}
