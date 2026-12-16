import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createComplaint } from "@/lib/complaints/functions";
import {
	COMPLAINT_MAX_IMAGE_BYTES,
	COMPLAINT_MAX_IMAGES,
	COMPLAINT_MAX_TEXT_LENGTH,
} from "@/lib/complaints/shared";
import type { ComplaintCategory } from "@/lib/complaints/shared";

type ImageAttachment = { name: string; mimeType: "image/jpeg"; data: string };

async function compressImage(file: File): Promise<ImageAttachment> {
	const url = URL.createObjectURL(file);
	try {
		const image = new Image();
		image.src = url;
		try {
			await image.decode();
		} catch {
			throw new Error(`Не удалось открыть фотографию «${file.name}»: формат не поддерживается браузером.`);
		}
		let scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
		const canvas = document.createElement("canvas");
		const context = canvas.getContext("2d");
		if (!context) throw new Error("Не удалось обработать изображение.");
		for (let attempt = 0; attempt < 8; attempt++) {
			canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
			canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
			context.fillStyle = "#fff";
			context.fillRect(0, 0, canvas.width, canvas.height);
			context.drawImage(image, 0, 0, canvas.width, canvas.height);
			const { promise, resolve } = Promise.withResolvers<Blob | null>();
			canvas.toBlob(resolve, "image/jpeg", 0.8);
			const blob = await promise;
			if (!blob) throw new Error("Не удалось сжать изображение.");
			if (blob.size <= COMPLAINT_MAX_IMAGE_BYTES) {
				const { promise, resolve, reject } = Promise.withResolvers<string>();
				const reader = new FileReader();
				reader.onload = () => resolve(reader.result as string);
				reader.onerror = () => reject(new Error("Не удалось прочитать изображение."));
				reader.readAsDataURL(blob);
				const dataUrl = await promise;
				return { name: file.name, mimeType: "image/jpeg", data: dataUrl.split(",")[1] };
			}
			scale *= 0.75;
		}
		throw new Error("Не удалось сжать изображение до допустимого размера.");
	} finally {
		URL.revokeObjectURL(url);
	}
}

export function ComplaintForm({ onSubmitted }: { onSubmitted?: () => void }) {
	const [category, setCategory] = useState<ComplaintCategory>("complaint");
	const [text, setText] = useState("");
	const [images, setImages] = useState<ImageAttachment[]>([]);
	const [processing, setProcessing] = useState(false);
	const [pending, setPending] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	async function addImages(files: FileList | null) {
		if (!files?.length) return;
		if (files.length + images.length > COMPLAINT_MAX_IMAGES) {
			toast.error(`Можно прикрепить не более ${COMPLAINT_MAX_IMAGES} фотографий.`);
			if (inputRef.current) inputRef.current.value = "";
			return;
		}
		setProcessing(true);
		try {
			const attachments: ImageAttachment[] = [];
			for (const file of Array.from(files)) attachments.push(await compressImage(file));
			setImages((current) => [...current, ...attachments]);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось обработать фотографию.");
		} finally {
			setProcessing(false);
			if (inputRef.current) inputRef.current.value = "";
		}
	}

	async function submit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!text.trim() || pending || processing) return;
		setPending(true);
		try {
			await createComplaint({
				data: {
					category,
					text: text.trim(),
					images: images.map(({ mimeType, data }) => ({ mimeType, data })),
				},
			});
			setText("");
			setImages([]);
			window.dispatchEvent(new Event("complaints-changed"));
			onSubmitted?.();
			toast.success("Обращение отправлено.");
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Не удалось отправить обращение.");
		} finally {
			setPending(false);
		}
	}

	return (
		<form
			onSubmit={submit}
			className="grid w-full max-w-2xl grid-cols-[minmax(0,1fr)] gap-4 rounded-lg border p-4">
			<div className="grid gap-2">
				<Label htmlFor="complaint-category">Категория</Label>
				<select
					id="complaint-category"
					value={category}
					disabled={pending}
					onChange={(event) => setCategory(event.target.value as ComplaintCategory)}
					className="border-input bg-background focus-visible:ring-ring w-fit rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50">
					<option value="complaint">Жалоба</option>
					<option value="suggestion">Предложение</option>
				</select>
			</div>
			<div className="grid gap-2">
				<Label htmlFor="complaint-text">Жалоба или предложение</Label>
				<textarea
					id="complaint-text"
					required
					maxLength={COMPLAINT_MAX_TEXT_LENGTH}
					value={text}
					onChange={(event) => setText(event.target.value)}
					disabled={pending}
					rows={6}
					className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 min-h-32 w-full min-w-0 resize-y rounded-md border px-3 py-2 text-sm focus-visible:ring-[3px] focus-visible:outline-none disabled:opacity-50"
				/>
			</div>
			<div className="grid gap-2">
				<Label htmlFor="complaint-images">Фотографии</Label>
				<Input
					ref={inputRef}
					id="complaint-images"
					type="file"
					accept="image/*"
					multiple
					disabled={pending || processing || images.length >= COMPLAINT_MAX_IMAGES}
					onChange={(event) => void addImages(event.target.files)}
				/>
				{processing ? (
					<p role="status" className="text-muted-foreground text-sm">
						Сжатие фотографий…
					</p>
				) : null}
				{images.length ? (
					<ul className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
						{images.map((image, index) => (
							<li key={`${image.name}-${index}`} className="flex min-w-0 items-center gap-2 text-sm">
								<span className="min-w-0 flex-1 truncate" title={image.name}>
									{image.name}
								</span>
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="shrink-0"
									disabled={pending}
									onClick={() => setImages((current) => current.filter((_, i) => i !== index))}
									aria-label={`Удалить ${image.name}`}>
									Удалить
								</Button>
							</li>
						))}
					</ul>
				) : null}
			</div>
			<Button type="submit" className="w-fit" disabled={pending || processing || !text.trim()}>
				{pending ? "Отправка…" : "Отправить"}
			</Button>
		</form>
	);
}
