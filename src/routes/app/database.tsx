import { createFileRoute } from "@tanstack/react-router";
import {
	ArrowDownIcon,
	ArrowUpDownIcon,
	ArrowUpIcon,
	MoveHorizontalIcon,
	SearchIcon,
	XIcon,
} from "lucide-react";
import { memo, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	CABLE_SEARCH_MAX_LENGTH,
	type CableCursor,
	type CableSearchPage,
	type CableSearchRow,
	type CableSort,
	searchCables,
} from "@/lib/db/browse.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/database")({
	headers: () => ({ "cache-control": "private, no-store" }),
	component: CableSearch,
});

const fields = [
	["cableJournal", "Журнал"],
	["cableNumber", "Номер"],
	["cableMarking", "Маркировка"],
	["cableLabel", "Описание"],
	["fromRoom", "Откуда"],
	["toRoom", "Куда"],
] as const;
const columns = [...fields, ["progress", "Готовность"], ["progressUpdatedAt", "Обновлено (МСК)"]] as const;

const progressDate = new Intl.DateTimeFormat("ru-RU", {
	dateStyle: "short",
	timeStyle: "short",
	timeZone: "Europe/Moscow",
});

function CableSearch() {
	const [input, setInput] = useState("");
	const [fit, setFit] = useState(false);
	const [search, setSearch] = useState<{
		query: string;
		version: number;
		sort?: CableSort;
	}>({
		query: "",
		version: 0,
	});
	const viewport = useRef<HTMLDivElement>(null);
	const sortScrollLeft = useRef<number | null>(null);

	function submit(input: string) {
		const query = input.trim();
		sortScrollLeft.current = null;
		setSearch(({ sort, version }) => ({ query, version: version + 1, sort: query ? undefined : sort }));
		viewport.current?.scrollTo(0, 0);
	}

	function sortBy(field: CableSort["field"]) {
		sortScrollLeft.current ??= viewport.current?.scrollLeft ?? 0;
		setSearch(({ query, sort, version }) => ({
			query,
			version: version + 1,
			sort:
				sort?.field !== field
					? { field, direction: "asc" }
					: sort.direction === "asc"
						? { field, direction: "desc" }
						: undefined,
		}));
		viewport.current?.scrollTo({ top: 0 });
	}

	return (
		<section className="flex min-h-0 flex-1 flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
			<h1 className="sr-only">Состояние кабелей</h1>
			<div className="shrink-0 bg-muted/50 px-1 py-1">
				<form
					role="search"
					className="flex items-center gap-1 sm:max-w-md"
					onSubmit={(event) => {
						event.preventDefault();
						submit(input);
					}}>
					<Input
						type="search"
						aria-label="Поиск кабеля"
						placeholder="Журнал, номер или маркировка"
						value={input}
						maxLength={CABLE_SEARCH_MAX_LENGTH}
						onChange={(event) => setInput(event.target.value)}
						className="h-7 min-w-0 rounded-sm bg-background px-2 [&::-webkit-search-cancel-button]:appearance-none"
					/>
					<Button type="submit" variant="ghost" size="icon-sm" aria-label="Найти" title="Найти">
						<SearchIcon />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label="Сбросить поиск"
						title="Сбросить поиск"
						disabled={!input && !search.query}
						onClick={() => {
							setInput("");
							if (search.query) submit("");
						}}>
						<XIcon />
					</Button>
					<Button
						type="button"
						variant={fit ? "secondary" : "ghost"}
						size="sm"
						aria-label="Подогнать по ширине"
						aria-pressed={fit}
						title={fit ? "Вернуть обычную ширину" : "Подогнать по ширине"}
						onClick={() => setFit(!fit)}>
						<MoveHorizontalIcon aria-hidden="true" />
						<span className="hidden sm:inline">По ширине</span>
					</Button>
				</form>
			</div>
			<div
				ref={viewport}
				role="region"
				aria-label="Реестр кабелей"
				tabIndex={0}
				className="scrollbar-soft min-h-0 flex-1 overflow-auto focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
				<div className={fit ? "w-full" : "w-max min-w-full"}>
					<table
						aria-label="Состояние кабелей"
						className={cn("w-full border-separate border-spacing-0 font-mono text-xs", fit && "table-fixed")}>
						<CableHead fit={fit} sort={search.sort} disabled={Boolean(search.query)} onSort={sortBy} />
						<CableResults
							key={search.version}
							query={search.query}
							sort={search.sort}
							sortScrollLeft={sortScrollLeft}
							viewport={viewport}
						/>
					</table>
				</div>
			</div>
		</section>
	);
}

function CableHead({
	fit,
	sort,
	disabled,
	onSort,
}: {
	fit: boolean;
	sort: CableSort | undefined;
	disabled: boolean;
	onSort: (field: CableSort["field"]) => void;
}) {
	return (
		<thead className="sticky top-0 z-10 bg-muted">
			<tr>
				{columns.map(([field, label]) => {
					const direction = sort?.field === field ? sort.direction : undefined;
					const Icon =
						direction === "asc" ? ArrowUpIcon : direction === "desc" ? ArrowDownIcon : ArrowUpDownIcon;
					return (
						<th
							key={field}
							scope="col"
							aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : undefined}
							className="p-0 align-middle font-medium">
							<button
								type="button"
								disabled={disabled}
								title={
									disabled
										? undefined
										: direction === "desc"
											? "Сбросить сортировку"
											: direction === "asc"
												? "По убыванию"
												: "По возрастанию"
								}
								onClick={() => onSort(field)}
								className={cn(
									"flex min-h-6 w-full min-w-0 items-center gap-1 px-2 text-left enabled:hover:bg-accent-foreground/10 focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2",
									field === "progress" && "justify-end text-right",
									fit &&
										"px-1 max-sm:flex-col max-sm:items-start max-sm:justify-start max-sm:py-0.5 max-sm:text-left"
								)}>
								<span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
								{!disabled ? (
									<Icon
										aria-hidden="true"
										className={cn("size-3 shrink-0", !direction && "text-muted-foreground")}
									/>
								) : null}
							</button>
						</th>
					);
				})}
			</tr>
		</thead>
	);
}

type PageRequest = { after?: CableCursor };
type PageResult = { request: PageRequest; pages: CableSearchPage[]; failed: boolean };

function CableResults({
	query,
	sort,
	sortScrollLeft,
	viewport,
}: {
	query: string;
	sort?: CableSort;
	sortScrollLeft: RefObject<number | null>;
	viewport: RefObject<HTMLDivElement | null>;
}) {
	const [request, setRequest] = useState<PageRequest>({});
	const [result, setResult] = useState<PageResult>();
	const sentinel = useRef<HTMLDivElement>(null);
	const match = useMemo(
		() => (query ? new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "giu") : null),
		[query]
	);
	const pending = result?.request !== request;
	const firstPage = result?.pages[0];
	const next = result?.pages.at(-1)?.nextCursor;
	const failed = !pending && result?.failed;
	const empty = !pending && firstPage?.rows.length === 0;

	useLayoutEffect(() => {
		if (!firstPage || sortScrollLeft.current === null || !viewport.current) return;
		viewport.current.scrollLeft = sortScrollLeft.current;
		sortScrollLeft.current = null;
	}, [firstPage, sortScrollLeft, viewport]);

	useEffect(() => {
		const controller = new AbortController();
		void searchCables({ data: { query, sort, after: request.after }, signal: controller.signal }).then(
			(page) => {
				if (!controller.signal.aborted) {
					setResult((previous) => ({
						request,
						pages: previous ? [...previous.pages, page] : [page],
						failed: false,
					}));
				}
			},
			() => {
				if (!controller.signal.aborted) {
					setResult((previous) => ({ request, pages: previous?.pages ?? [], failed: true }));
				}
			}
		);
		return () => controller.abort();
	}, [query, request, sort]);

	useEffect(() => {
		if (!next || pending || failed || !viewport.current || !sentinel.current) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.at(-1)?.isIntersecting) {
					observer.disconnect();
					setRequest({ after: next });
				}
			},
			{ root: viewport.current, rootMargin: "0px 0px 96px" }
		);
		observer.observe(sentinel.current);
		return () => observer.disconnect();
	}, [failed, next, pending, viewport]);

	return (
		<>
			<tbody>
				{result?.pages.map(({ rows }) => (
					<CableRows key={rows[0]?.id ?? "empty"} rows={rows} match={match} />
				))}
			</tbody>
			{next || pending || failed || empty ? (
				<tfoot>
					<tr>
						<td colSpan={columns.length} className="p-0">
							{next ? <div ref={sentinel} className="h-px" aria-hidden="true" /> : null}
							{pending ? (
								<p role="status" className="sticky left-0 w-fit px-2 py-1 text-sm text-muted-foreground">
									Загрузка…
								</p>
							) : null}
							{failed ? (
								<div className="sticky left-0 flex w-fit items-center gap-2 px-2 py-1">
									<p role="alert" className="text-sm">
										Не удалось загрузить кабели.
									</p>
									<Button type="button" variant="ghost" size="sm" onClick={() => setRequest({ ...request })}>
										Повторить
									</Button>
								</div>
							) : null}
							{empty ? (
								<p role="status" className="px-2 py-1 text-sm text-muted-foreground">
									{query ? "Кабели не найдены." : "В реестре пока нет кабелей."}
								</p>
							) : null}
						</td>
					</tr>
				</tfoot>
			) : null}
		</>
	);
}

const CableRows = memo(function CableRows({ rows, match }: { rows: CableSearchRow[]; match: RegExp | null }) {
	return rows.map((row) => (
		<tr key={row.id} className="even:bg-muted/30 hover:bg-muted/60">
			{fields.map(([field]) => (
				<td key={field} className="max-w-80 px-2 py-1 align-top whitespace-pre-wrap [overflow-wrap:anywhere]">
					{row[field] ? highlight(row[field], match) : "—"}
				</td>
			))}
			<td className="px-2 py-1 text-right align-top tabular-nums [overflow-wrap:anywhere]">
				{row.progress}%
			</td>
			<td className="px-2 py-1 align-top [overflow-wrap:anywhere]">
				{row.progressUpdatedAt ? progressDate.format(new Date(row.progressUpdatedAt)) : "—"}
			</td>
		</tr>
	));
});

function highlight(value: string, match: RegExp | null) {
	if (!match) return value;
	const parts = value.split(match);
	if (parts.length === 1) return value;
	return parts.map((part, index) =>
		index % 2 ? (
			<mark key={index} className="bg-chart-5/35 text-foreground">
				{part}
			</mark>
		) : (
			part
		)
	);
}
