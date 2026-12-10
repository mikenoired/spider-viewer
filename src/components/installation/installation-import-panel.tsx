"use client";

import { FileSpreadsheetIcon, LoaderCircleIcon, UploadIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { importCommentMaxLength } from "@/lib/import-comment";
import type { InstallationSnapshotView } from "@/lib/installation/shared";

export function InstallationImportPanel({
	canEdit,
	importing,
	importingBase,
	importingProgress,
	snapshot,
	onBaseUpload,
	onUpload,
	onProgressUpload,
}: {
	canEdit: boolean;
	importing: boolean;
	importingBase: boolean;
	importingProgress: boolean;
	snapshot: InstallationSnapshotView | null;
	onBaseUpload: (file: File) => Promise<boolean>;
	onUpload: (file: File, baseFile: File | null, progressFiles: File[], comment: string) => Promise<boolean>;
	onProgressUpload: (files: File[], comment: string) => Promise<boolean>;
}) {
	const [file, setFile] = useState<File | null>(null);
	const [baseFile, setBaseFile] = useState<File | null>(null);
	const [baseOnlyFile, setBaseOnlyFile] = useState<File | null>(null);
	const [progressFiles, setProgressFiles] = useState<File[]>([]);
	const [importComment, setImportComment] = useState("");
	const busy = importing || importingBase || importingProgress;

	const progressField = (
		<>
			<Field>
				<FieldLabel htmlFor="installation-progress-files">Файлы выполненных работ</FieldLabel>
				<Input
					id="installation-progress-files"
					type="file"
					accept=".ods,.xlsx,.xls"
					multiple
					disabled={!canEdit || busy}
					onChange={(event) => setProgressFiles(Array.from(event.target.files ?? []))}
				/>
				<FieldDescription>
					{snapshot
						? "Поддержаны журналы готовности ИК и ДУ. Найденные кабели отмечаются готовыми в доске."
						: "Необязательные журналы ИК и ДУ. Отметки применятся при первом импорте карточек монтажа."}
				</FieldDescription>
			</Field>
			<Field>
				<FieldLabel htmlFor="installation-import-comment">Комментарий к импорту</FieldLabel>
				<textarea
					className="min-h-20 rounded-md border bg-background p-2 text-sm"
					id="installation-import-comment"
					maxLength={importCommentMaxLength}
					value={importComment}
					disabled={!canEdit || busy || progressFiles.length === 0}
					onChange={(event) => setImportComment(event.target.value)}
				/>
			</Field>
		</>
	);

	async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!canEdit || busy) return;
		const form = event.currentTarget;

		if (!file) {
			toast.error("Выберите файл `.ods`, `.xlsx` или `.xls`.");
			return;
		}

		const initialProgress = snapshot ? [] : progressFiles;
		if (!(await onUpload(file, baseFile, initialProgress, initialProgress.length ? importComment : "")))
			return;
		if (!snapshot) {
			setProgressFiles([]);
			setImportComment("");
		}
		setFile(null);
		setBaseFile(null);
		form.reset();
	}

	async function handleBaseSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!canEdit || busy) return;
		const form = event.currentTarget;

		if (!baseOnlyFile) {
			toast.error("Выберите базу кабелей для контроля.");
			return;
		}

		if (!snapshot || !(await onBaseUpload(baseOnlyFile))) return;
		setBaseOnlyFile(null);
		form.reset();
	}

	async function handleProgressSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!canEdit || busy) return;
		const form = event.currentTarget;

		if (progressFiles.length === 0) {
			toast.error("Выберите журналы готовности `.xlsx`.");
			return;
		}

		if (!snapshot || !(await onProgressUpload(progressFiles, importComment))) return;
		setProgressFiles([]);
		setImportComment("");
		form.reset();
	}

	return (
		<Card>
			<CardHeader>
				<CardTitle>Данные монтажа</CardTitle>
				<CardDescription>
					Импорт первоочередных карточек собирает группы KKS и переносит готовность из базы кабелей.
				</CardDescription>
			</CardHeader>
			<CardContent className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.7fr)]">
				<div className="grid gap-4">
					<form className="flex flex-col gap-4" onSubmit={handleSubmit}>
						<FieldGroup>
							<Field>
								<FieldLabel htmlFor="installation-file">Файл первоочередных карточек</FieldLabel>
								<Input
									id="installation-file"
									type="file"
									accept=".ods,.xlsx,.xls"
									disabled={!canEdit || busy}
									onChange={(event) => setFile(event.target.files?.[0] ?? null)}
								/>
								<FieldDescription>
									Ожидается workbook с группами «Арматура», «ИК» и другими карточками. Повторный импорт
									заменит активный набор данных монтажа.
								</FieldDescription>
							</Field>
							<Field>
								<FieldLabel htmlFor="installation-base-file">База кабелей для контроля</FieldLabel>
								<Input
									id="installation-base-file"
									type="file"
									accept=".ods,.xlsx,.xls"
									disabled={!canEdit || busy}
									onChange={(event) => setBaseFile(event.target.files?.[0] ?? null)}
								/>
								<FieldDescription>
									Необязательный файл. Если в базе кабель отмечен как проложенный, он сразу попадёт в
									«Готово».
								</FieldDescription>
							</Field>
							{snapshot ? null : progressField}
						</FieldGroup>
						<Button type="submit" disabled={!canEdit || !file || busy}>
							{importing ? (
								<LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
							) : (
								<UploadIcon data-icon="inline-start" />
							)}
							Импортировать монтаж
						</Button>
					</form>
					{snapshot ? (
						<>
							<form className="flex flex-col gap-4 border-t pt-4" onSubmit={handleBaseSubmit}>
								<FieldGroup>
									<Field>
										<FieldLabel htmlFor="installation-base-only-file">База кабелей для контроля</FieldLabel>
										<Input
											id="installation-base-only-file"
											type="file"
											accept=".ods,.xlsx,.xls"
											disabled={!canEdit || busy}
											onChange={(event) => setBaseOnlyFile(event.target.files?.[0] ?? null)}
										/>
										<FieldDescription>
											Отдельно применяет базу к уже загруженным карточкам монтажа. Кабели с заполненным
											столбцом «Проложено» будут отмечены как готовые.
										</FieldDescription>
									</Field>
								</FieldGroup>
								<Button type="submit" variant="secondary" disabled={!canEdit || !baseOnlyFile || busy}>
									{importingBase ? (
										<LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
									) : (
										<UploadIcon data-icon="inline-start" />
									)}
									Загрузить базу контроля
								</Button>
							</form>
							<form className="flex flex-col gap-4 border-t pt-4" onSubmit={handleProgressSubmit}>
								<FieldGroup>{progressField}</FieldGroup>
								<Button
									type="submit"
									variant="secondary"
									disabled={!canEdit || progressFiles.length === 0 || busy}>
									{importingProgress ? (
										<LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
									) : (
										<UploadIcon data-icon="inline-start" />
									)}
									Загрузить выполненные работы
								</Button>
							</form>
						</>
					) : null}
				</div>
				<SnapshotSummary snapshot={snapshot} />
			</CardContent>
		</Card>
	);
}

function SnapshotSummary({ snapshot }: { snapshot: InstallationSnapshotView | null }) {
	if (!snapshot) {
		return (
			<div className="border-t px-1 py-4 text-sm text-muted-foreground lg:border-l lg:border-t-0 lg:pl-4">
				Активные данные монтажа пока не загружены.
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-3 border-t pt-4 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
			<div className="flex items-start gap-3">
				<div className="rounded-md border bg-background p-2 text-muted-foreground">
					<FileSpreadsheetIcon />
				</div>
				<div className="min-w-0">
					<div className="truncate text-sm font-medium">{snapshot.fileName}</div>
					<div className="text-sm text-muted-foreground">{snapshot.fileType.toUpperCase()}</div>
				</div>
			</div>
			<div className="grid grid-cols-2 gap-2 text-sm">
				<SummaryItem label="Групп" value={String(snapshot.groupCount)} />
				<SummaryItem label="KKS" value={String(snapshot.kksCount)} />
				<SummaryItem label="Кабелей" value={String(snapshot.cableCount)} />
				<SummaryItem label="Готово из базы" value={String(snapshot.baseDoneCount)} />
			</div>
			{snapshot.importComments?.length ? (
				<details className="text-sm">
					<summary className="cursor-pointer">Комментарии к импорту выполненных работ</summary>
					<ul className="mt-2 grid max-h-80 gap-3 overflow-auto">
						{[...snapshot.importComments].reverse().map((entry, index) => (
							<li key={index} className="grid gap-1 border-t pt-2">
								<p className="text-xs text-muted-foreground">
									{entry.author} ·{" "}
									{new Date(entry.createdAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}
								</p>
								<p className="break-all text-xs text-muted-foreground">{entry.fileNames.join(", ")}</p>
								<p className="break-words whitespace-pre-wrap">{entry.content}</p>
							</li>
						))}
					</ul>
				</details>
			) : null}
		</div>
	);
}

function SummaryItem({ label, value }: { label: string; value: string }) {
	return (
		<div>
			<div className="text-xs text-muted-foreground">{label}</div>
			<div className="text-base font-medium">{value}</div>
		</div>
	);
}
