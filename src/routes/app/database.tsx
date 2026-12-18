import { createFileRoute } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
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

// Budget three monospace characters for the sort icon and its gap.
const headerWidths = columns.map(([, label]) => label.length + 3);
const maxColumnCharacters = 44;

type Search = { query: string; version: number; sort?: CableSort };

const progressDate = new Intl.DateTimeFormat("ru-RU", {
	dateStyle: "short",
	timeStyle: "short",
	timeZone: "Europe/Moscow",
});

function CableSearch() {
	const [input, setInput] = useState("");
	const [fit, setFit] = useState(false);
	const [search, setSearch] = useState<Search>({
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
		<section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
			<h1 className="sr-only">Состояние кабелей</h1>
			<div className="shrink-0 bg-muted/50 px-1 py-1">
				<form
					role="search"
					className="flex items-center gap-1 sm:max-w-md pointer-coarse:[&_button]:min-w-11"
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
				className="scrollbar-soft min-h-0 flex-1 overflow-auto [overflow-anchor:none] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
				<CableTable
					fit={fit}
					search={search}
					onSort={sortBy}
					sortScrollLeft={sortScrollLeft}
					viewport={viewport}
				/>
			</div>
		</section>
	);
}

function CableHead({
	head,
	fit,
	sort,
	disabled,
	onSort,
}: {
	head: RefObject<HTMLTableSectionElement | null>;
	fit: boolean;
	sort: CableSort | undefined;
	disabled: boolean;
	onSort: (field: CableSort["field"]) => void;
}) {
	return (
		<thead ref={head} className="sticky top-0 z-10 bg-muted">
			<tr aria-rowindex={1}>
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
									"flex min-h-6 w-full min-w-0 pointer-coarse:min-h-11 items-center gap-1 px-2 text-left enabled:hover:bg-accent-foreground/10 focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2",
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

type PageRequest = { search: Search; after?: CableCursor };
type LoadedPage = CableSearchPage & { end: number };
type PageResult = { request: PageRequest; pages: LoadedPage[]; widths: number[]; failed: boolean };

function CableTable({
	fit,
	search,
	onSort,
	sortScrollLeft,
	viewport,
}: {
	fit: boolean;
	search: Search;
	onSort: (field: CableSort["field"]) => void;
	sortScrollLeft: RefObject<number | null>;
	viewport: RefObject<HTMLDivElement | null>;
}) {
	const { query, sort } = search;
	const firstRequest = useMemo<PageRequest>(() => ({ search }), [search]);
	const [queued, setRequest] = useState(firstRequest);
	const [latest, setResult] = useState<PageResult>();
	const request = queued.search === search ? queued : firstRequest;
	const result = latest?.request.search === search ? latest : undefined;
	const head = useRef<HTMLTableSectionElement>(null);
	const match = useMemo(
		() => (query ? new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "giu") : null),
		[query]
	);
	const pending = result?.request !== request;
	const firstPage = result?.pages[0];
	const lastPage = result?.pages.at(-1);
	const count = lastPage?.end ?? 0;
	const next = lastPage?.nextCursor;
	const failed = !pending && result?.failed;
	const empty = !pending && firstPage?.rows.length === 0;
	const hasStatus = pending || failed || empty;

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
					setResult((previous) => {
						const current = previous?.request.search === request.search ? previous : undefined;
						const pages = current?.pages ?? [];
						const end = (pages.at(-1)?.end ?? 0) + page.rows.length;
						return {
							request,
							pages: [...pages, { ...page, end }],
							widths: extendColumnWidths(current?.widths ?? headerWidths, page.rows),
							failed: false,
						};
					});
				}
			},
			() => {
				if (!controller.signal.aborted) {
					setResult((previous) => {
						const current = previous?.request.search === request.search ? previous : undefined;
						return {
							request,
							pages: current?.pages ?? [],
							widths: current?.widths ?? headerWidths,
							failed: true,
						};
					});
				}
			}
		);
		return () => controller.abort();
	}, [query, request, sort]);

	return (
		<table
			aria-label="Состояние кабелей"
			aria-rowcount={lastPage && !next ? count + 1 + Number(hasStatus) : -1}
			className="w-full table-fixed border-separate border-spacing-0 font-mono text-xs">
			{!fit ? (
				<colgroup>
					{columns.map(([field], index) => (
						<col
							key={field}
							style={{ width: `min(20rem, calc(${(result?.widths ?? headerWidths)[index]}ch + 1rem))` }}
						/>
					))}
				</colgroup>
			) : null}
			<CableHead head={head} fit={fit} sort={sort} disabled={Boolean(query)} onSort={onSort} />
			<CableWindow
				key={search.version}
				pages={result?.pages}
				count={count}
				head={head}
				viewport={viewport}
				match={match}
				onEndReached={next && !pending && !failed ? () => setRequest({ search, after: next }) : undefined}
			/>
			{hasStatus ? (
				<tfoot>
					<tr aria-rowindex={count + 2}>
						<td colSpan={columns.length} className="p-0">
							{pending ? (
								<p role="status" className="sticky left-0 w-fit px-2 py-1 text-sm text-muted-foreground">
									Загрузка…
								</p>
							) : null}
							{failed ? (
								<div className="sticky left-0 flex w-fit max-w-[100vw] flex-wrap items-center gap-2 px-2 py-1">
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
		</table>
	);
}

function extendColumnWidths(previous: number[], rows: CableSearchRow[]) {
	let widths = previous;
	for (const [index, [field]] of fields.entries()) {
		let width = previous[index]!;
		for (const row of rows) {
			if (width >= maxColumnCharacters) break;
			const value = row[field];
			if (value.length <= width) continue;
			let lineLength = 0;
			for (let char = 0; char < value.length && width < maxColumnCharacters; char++) {
				const code = value.charCodeAt(char);
				if (code === 10 || code === 13) lineLength = 0;
				else width = Math.max(width, ++lineLength);
			}
		}
		if (width !== previous[index]) {
			if (widths === previous) widths = [...previous];
			widths[index] = width;
		}
	}
	return widths;
}

function rowAt(pages: LoadedPage[], index: number) {
	let left = 0;
	let right = pages.length - 1;
	while (left < right) {
		const mid = (left + right) >>> 1;
		if (index < pages[mid]!.end) right = mid;
		else left = mid + 1;
	}
	const page = pages[left]!;
	return page.rows[index - (page.end - page.rows.length)]!;
}

function CableWindow({
	pages,
	count,
	head,
	viewport,
	match,
	onEndReached,
}: {
	pages: LoadedPage[] | undefined;
	count: number;
	head: RefObject<HTMLTableSectionElement | null>;
	viewport: RefObject<HTMLDivElement | null>;
	match: RegExp | null;
	onEndReached?: () => void;
}) {
	const body = useRef<HTMLTableSectionElement>(null);
	const virtualizer = useVirtualizer<HTMLDivElement, HTMLTableRowElement>({
		count,
		getScrollElement: () => viewport.current,
		estimateSize: () => 24,
		overscan: 8,
	});
	const items = virtualizer.getVirtualItems();
	const top = items[0]?.start ?? 0;
	const last = items.at(-1);
	const bottom = virtualizer.getTotalSize() - (last?.end ?? 0);

	// Measure-based scroll corrections can move a physical sentinel out of view
	// when jumping to the end. The rendered range already includes overscan.
	const reachedEnd = last?.index === count - 1;
	useEffect(() => {
		if (reachedEnd) onEndReached?.();
	}, [onEndReached, reachedEnd]);

	useLayoutEffect(() => {
		const header = head.current?.rows[0];
		if (!header) return;

		// Watch the columns, not just the table: their widths can redistribute without
		// changing the table's overall width. Observing rows only updates mounted rows.
		const cells = Array.from(header.cells);
		const widths = cells.map((cell) => cell.getBoundingClientRect().width);
		const observer = new ResizeObserver((entries) => {
			let changed = false;
			for (const { target, borderBoxSize, contentRect } of entries) {
				const index = (target as HTMLTableCellElement).cellIndex;
				const width = borderBoxSize?.[0]?.inlineSize ?? contentRect.width;
				if (widths[index] === width) continue;
				widths[index] = width;
				changed = true;
			}
			const scroll = viewport.current;
			if (!changed || !scroll) return;
			// A sticky header consumes its own height both in flow and over the rows,
			// so scrollTop is also the visible offset within the table body.
			const offset = scroll.scrollTop;
			const anchor = virtualizer.getVirtualItemForOffset(offset);
			virtualizer.measure();
			body.current?.querySelectorAll<HTMLTableRowElement>("tr[data-index]").forEach((row) => {
				virtualizer.resizeItem(Number(row.dataset.index), row.offsetHeight);
			});
			if (anchor && offset > 0) virtualizer.scrollToIndex(anchor.index, { align: "start" });
		});
		for (const cell of cells) observer.observe(cell, { box: "border-box" });
		return () => observer.disconnect();
	}, [head, viewport, virtualizer]);

	return (
		<tbody ref={body}>
			{top > 0 ? <CableSpacer height={top} /> : null}
			{pages?.length
				? items.map(({ index, key }) => (
						<CableRow
							key={key}
							index={index}
							row={rowAt(pages, index)}
							match={match}
							measure={virtualizer.measureElement}
						/>
					))
				: null}
			{bottom > 0 ? <CableSpacer height={bottom} /> : null}
		</tbody>
	);
}

function CableSpacer({ height }: { height: number }) {
	return (
		<tr aria-hidden="true">
			<td colSpan={columns.length} className="p-0" style={{ height }} />
		</tr>
	);
}

const CableRow = memo(function CableRow({
	index,
	row,
	match,
	measure,
}: {
	index: number;
	row: CableSearchRow;
	match: RegExp | null;
	measure: (row: HTMLTableRowElement | null) => void;
}) {
	return (
		<tr
			ref={measure}
			data-index={index}
			aria-rowindex={index + 2}
			className={cn("hover:bg-muted/60", index % 2 === 1 && "bg-muted/30")}>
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
	);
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
