import { ChevronLeftIcon, ChevronRightIcon, LoaderCircleIcon, RotateCcwIcon, StarIcon } from "lucide-react";
import { memo, type Ref, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { buildings, type Floor, formatMark, markPosition, sharedLevels } from "./levels";
import type { createScene } from "./scene";
import type { CableTrace } from "./trace";

const step = 82;
const selectedStyle = "bg-(--signal) text-white shadow-[0_3px_9px_#0f72b72e,inset_0_1px_#ffffff54]";
const loadingStyle =
	"section-loading absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center text-sm";

export function ModelView({
	floors,
	trace: requestedTrace,
	active,
	focused,
	catalogMode,
	pinned,
	hover,
	select,
	scrollToFloor,
	priority,
	visible,
	blocked,
}: {
	floors: Floor[];
	trace?: CableTrace;
	active?: Floor;
	focused: boolean;
	catalogMode: boolean;
	pinned: boolean;
	hover: (floor?: Floor) => void;
	select: (floor?: Floor) => void;
	scrollToFloor: (floor: Floor) => void;
	priority: Map<string, number>;
	visible: boolean;
	blocked: boolean;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const overlay = useRef<SVGSVGElement>(null);
	const badges = useRef<HTMLDivElement>(null);
	const trace = requestedTrace?.cable.installationStatus ? requestedTrace : undefined;
	const scroller = useRef<HTMLDivElement>(null);
	const scene = useRef<ReturnType<typeof createScene> | null>(null);
	const [angle, setAngle] = useState(0);
	const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
	const [retry, setRetry] = useState(0);
	const building = active?.building;
	const catalog = useMemo(() => sharedLevels(floors, building), [floors, building]);
	const index = active ? catalog.indexOf(active) : -1;
	const lastScrolled = useRef<string | null>(null);
	useEffect(() => {
		const target = canvas.current!;
		let alive = true;
		function fail() {
			if (alive) setStatus("failed");
		}
		function lost(event: Event) {
			event.preventDefault();
			scene.current?.setVisible(false);
			fail();
		}
		function restore() {
			// Three restores GPU state on the original context.
			if (scene.current) setStatus("ready");
			else setRetry((n) => n + 1);
		}
		target.addEventListener("webglcontextlost", lost);
		target.addEventListener("webglcontextrestored", restore);
		setStatus("loading");
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				observer.disconnect();
				void import("./scene")
					.then(({ createScene }) => {
						if (!alive) return;
						scene.current = createScene(target, overlay.current!, badges.current!);
						setStatus("ready");
					})
					.catch(fail);
			},
			{ rootMargin: "400px" }
		);
		observer.observe(target);
		return () => {
			alive = false;
			target.removeEventListener("webglcontextlost", lost);
			target.removeEventListener("webglcontextrestored", restore);
			observer.disconnect();
			scene.current?.dispose();
			scene.current = null;
		};
	}, [retry]);

	useLayoutEffect(() => {
		scene.current?.setVisible(visible && status === "ready");
	}, [visible, status]);
	useLayoutEffect(() => {
		scene.current?.setTrace(trace);
	}, [status, trace]);
	useLayoutEffect(() => {
		scene.current?.projectPriorities();
	}, [status, priority, visible]);
	useEffect(() => {
		if (!trace || status !== "ready" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		const drawing = overlay.current
			?.querySelector("[pathLength]")
			?.animate?.([{ strokeDashoffset: "1" }, { strokeDashoffset: "0" }], {
				duration: 520,
				easing: "ease-out",
			});
		return () => drawing?.cancel();
	}, [status, trace?.cable.id]);
	useLayoutEffect(() => {
		if (!visible) {
			lastScrolled.current = null;
			return;
		}
		const scroll = scroller.current;
		if (scroll && active && lastScrolled.current !== active.id) {
			scroll.scrollTop = index * step;
		}
		lastScrolled.current = scroll && active ? active.id : null;
		if (scroll && active && !blocked) {
			// Preserve the interpolated position when a drag crosses into another floor.
			const offset = scroll.scrollTop / step - index;
			const neighbor = catalog[index + Math.sign(offset)] ?? active;
			scene.current?.update(
				active,
				catalogMode,
				angle,
				active.mark + (neighbor.mark - active.mark) * Math.abs(offset),
				focused
			);
		} else scene.current?.update(active, catalogMode, angle, undefined, focused);
	}, [active, focused, index, angle, catalogMode, status, blocked, catalog, visible]);

	const pending = useRef(0);
	const hovered = useRef<string | undefined>(undefined);
	const pointer = useRef({ x: 0, y: 0 });
	function clearHover() {
		cancelAnimationFrame(pending.current);
		pending.current = 0;
		if (hovered.current) {
			hovered.current = undefined;
			hover();
		}
	}
	useLayoutEffect(() => {
		if (!focused) hovered.current = undefined;
		if (blocked || !visible || pinned || catalogMode || status !== "ready") clearHover();
		window.addEventListener("blur", clearHover);
		return () => {
			window.removeEventListener("blur", clearHover);
			cancelAnimationFrame(pending.current);
			pending.current = 0;
		};
	}, [blocked, visible, pinned, catalogMode, status, floors, focused]);
	function highlight(floor?: Floor) {
		if (pinned || blocked || catalogMode || hovered.current === floor?.id) return;
		hovered.current = floor?.id;
		hover(floor);
	}
	function pick(target: HTMLElement, x: number, y: number) {
		const rect = target.getBoundingClientRect();
		const name = scene.current?.pick(x - rect.left, y - rect.top);
		return floors.find((f) => f.id === name);
	}
	function move(event: React.PointerEvent<HTMLElement>) {
		if (blocked || status !== "ready" || event.pointerType !== "mouse") return;
		const target = event.currentTarget;
		pointer.current.x = event.clientX;
		pointer.current.y = event.clientY;
		if (pending.current) return;
		pending.current = requestAnimationFrame(() => {
			pending.current = 0;
			const { x, y } = pointer.current;
			// The badges never intercept a click or scroll. Offer their tooltip on the surface beneath them.
			let title = "";
			for (const badge of badges.current?.querySelectorAll<HTMLElement>("[data-priority-floor]") ?? []) {
				const box = badge.getBoundingClientRect();
				if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
					title = badge.title;
					break;
				}
			}
			if (title !== target.title) target.title = title;
			if (pinned || catalogMode) return;
			const hit = pick(target, x, y);
			target.style.cursor = hit ? "pointer" : "default";
			highlight(hit);
		});
	}
	function click(event: React.MouseEvent<HTMLElement>) {
		if (blocked || status !== "ready") return;
		select(pick(event.currentTarget, event.clientX, event.clientY));
	}
	function scrollFloors() {
		const scroll = scroller.current;
		if (!scroll || !active || blocked || !visible) return;
		const position = Math.max(0, Math.min(catalog.length - 1, scroll.scrollTop / step));
		const floor = catalog[Math.round(position)]!;
		const previous = catalog[Math.floor(position)]!;
		const next = catalog[Math.ceil(position)]!;
		const y = previous.mark + (next.mark - previous.mark) * (position % 1);
		lastScrolled.current = floor.id;
		if (floor !== active) scrollToFloor(floor);
		scene.current?.update(floor, true, angle, y, floor !== active || focused);
	}

	return (
		<div className="section-scene relative min-h-0 flex-1 [container-type:size]">
			{focused && active && status === "ready" && (
				<div
					className="section-datum pointer-events-none absolute inset-x-[8%] border-t border-dashed border-[color-mix(in_srgb,var(--ink)_47%,transparent)]"
					aria-hidden="true"
					style={{ top: catalogMode ? "50%" : markPosition(active.mark) }}
				/>
			)}
			<canvas
				ref={canvas}
				className="block size-full drop-shadow-[0_11px_9px_#1f466038]"
				aria-hidden="true"
				onPointerMove={move}
				onPointerLeave={clearHover}
				onPointerCancel={clearHover}
				onClick={click}
			/>
			<CablePath ref={overlay} trace={trace} ready={status === "ready"} />
			<FloorPriorityMarkers ref={badges} floors={floors} priority={priority} ready={status === "ready"} />
			{status === "loading" && (
				<span className={loadingStyle} role="status">
					<LoaderCircleIcon className="size-5 motion-safe:animate-spin" />
					Загрузка модели…
				</span>
			)}
			{status === "failed" && (
				<div className={loadingStyle} role="status">
					3D недоступно. Выберите отметку в списке или откройте схему.
					<Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
						Повторить
					</Button>
				</div>
			)}
			{status === "ready" && (
				<>
					{catalogMode && active ? (
						<div
							ref={scroller}
							onClick={click}
							onPointerMove={move}
							onPointerLeave={clearHover}
							onPointerCancel={clearHover}
							className="section-scroll no-scrollbar absolute inset-0 snap-y snap-mandatory overflow-y-auto overscroll-contain [touch-action:pan-y_pinch-zoom]"
							aria-label="Прокрутка этажей"
							role="region"
							tabIndex={0}
							onScroll={scrollFloors}>
							<div style={{ height: "calc(50% - " + step / 2 + "px)" }} />
							{catalog.map((item) => (
								<div key={item.id} className="snap-center" style={{ height: step }} />
							))}
							<div style={{ height: "calc(50% - " + step / 2 + "px)" }} />
						</div>
					) : (
						<>
							<span className="section-caption unit pointer-events-none absolute -bottom-1 left-[33.65%] -translate-x-1/2 text-xs font-[550] [[data-compact=true]_&]:hidden">
								Энергоблок
							</span>
							<span className="section-caption containment pointer-events-none absolute bottom-[21%] left-[76.53%] -translate-x-1/2 text-xs font-[550] [[data-compact=true]_&]:hidden">
								Гермообъём
							</span>
							{floors.map((floor) => (
								<button
									type="button"
									className={cn(
										"section-mark absolute -translate-y-1/2 cursor-pointer rounded-[10px] px-1.5 py-[3px] text-[clamp(10px,1.44cqw,13px)] leading-[1.15] font-[570] focus-visible:outline-2 focus-visible:outline-offset-2 motion-safe:transition-[background-color,color,box-shadow] [[data-compact=true]_&]:text-[9px] @max-[560px]:hidden",
										"after:absolute after:top-1/2 after:w-[2cqw] after:border-t after:border-(--ink) after:opacity-27",
										floor.building === "unit"
											? "unit left-[1.5%] after:left-full"
											: "containment right-[1.5%] after:right-full",
										floor.mark === 24.6 && "-mt-2",
										floor.mark === 24 && "mt-2",
										focused && active === floor ? selectedStyle : "hover:bg-card"
									)}
									aria-pressed={focused && floor === active}
									key={floor.id}
									data-mark={floor.mark}
									aria-label={
										(floor.building === "unit" ? "Энергоблок " : "Гермообъём ") + formatMark(floor.mark)
									}
									style={{ top: markPosition(floor.mark) }}
									onPointerEnter={(event) => {
										if (event.pointerType === "mouse") highlight(floor);
									}}
									onPointerLeave={clearHover}
									onPointerCancel={clearHover}
									onClick={() => !blocked && select(floor)}>
									{formatMark(floor.mark)}
								</button>
							))}
						</>
					)}
					{catalogMode && focused && active && (
						<span
							className={cn(
								"section-focus pointer-events-none absolute top-[calc(50%-23px)] left-2.5 -translate-y-1/2 rounded-[10px] px-[9px] py-1.5 text-xs leading-[1.15] font-[570]",
								selectedStyle
							)}>
							{formatMark(active.mark)} м
						</span>
					)}
					<div className="section-orbit text-foreground absolute right-3.5 bottom-0 flex items-center rounded-3xl border border-[#ffffff63] bg-(--glass) bg-[linear-gradient(155deg,#ffffff45,transparent_65%)] p-0.5 shadow-[0_4px_14px_#15375512,inset_0_1px_#ffffff42] backdrop-blur-[20px] backdrop-saturate-155 [[data-compact=true]_&]:right-2 [[data-compact=true]_&]:bottom-[3px] [&_button]:rounded-full">
						<Button
							size="icon"
							variant="ghost"
							aria-label="Повернуть влево"
							disabled={angle <= -0.6}
							onClick={() => setAngle((a) => Math.max(-0.6, a - 0.2))}>
							<ChevronLeftIcon />
						</Button>
						<Button size="icon" variant="ghost" aria-label="Исходный ракурс" onClick={() => setAngle(0)}>
							<RotateCcwIcon />
						</Button>
						<Button
							size="icon"
							variant="ghost"
							aria-label="Повернуть вправо"
							disabled={angle >= 0.6}
							onClick={() => setAngle((a) => Math.min(0.6, a + 0.2))}>
							<ChevronRightIcon />
						</Button>
					</div>
				</>
			)}
		</div>
	);
}

const CablePath = memo(function CablePath({
	ref: overlay,
	trace,
	ready,
}: {
	ref: Ref<SVGSVGElement>;
	trace?: CableTrace;
	ready: boolean;
}) {
	const green = trace?.cable.installationStatus === "commissioned";
	return (
		<svg
			ref={overlay}
			className={cn(
				"section-trace pointer-events-none absolute inset-0 size-full fill-none [stroke-linecap:round] [stroke-linejoin:round]",
				(!ready || !trace) && "invisible"
			)}
			aria-hidden="true"
			data-installation-status={trace?.cable.installationStatus}>
			{trace && (
				<g key={trace.cable.id}>
					{[true, false].map((gap) => (
						<g key={String(gap)} className={cn(gap && "[stroke-dasharray:6_5]")}>
							<path
								className={cn(
									"trace-edge stroke-[6]",
									gap && "gap",
									green ? "stroke-[#063b20]" : "stroke-[#431a0a]"
								)}
							/>
							<path
								pathLength={gap ? undefined : 1}
								className={cn(
									"trace-line stroke-[3.5]",
									gap ? "gap" : "[stroke-dasharray:1]",
									green ? "stroke-emerald-500" : "stroke-[#ff922b]"
								)}
							/>
						</g>
					))}
					{trace.stops.map(
						(stop, i) =>
							stop.floor && (
								<circle
									key={i}
									r={i === 0 || i === trace.stops.length - 1 ? 5 : 3.5}
									className={cn(
										"stroke-2 stroke-white drop-shadow-[0_1px_3px_#371204b0]",
										i === 0 ? "origin fill-[#251810]" : green ? "fill-emerald-600" : "fill-[#eb5800]"
									)}
								/>
							)
					)}
				</g>
			)}
		</svg>
	);
});

const FloorPriorityMarkers = memo(function FloorPriorityMarkers({
	ref: badges,
	floors,
	priority,
	ready,
}: {
	ref: Ref<HTMLDivElement>;
	floors: Floor[];
	priority: Map<string, number>;
	ready: boolean;
}) {
	return (
		<div ref={badges} className="pointer-events-none absolute inset-0 overflow-hidden">
			{ready &&
				floors.map((floor) => {
					const count = priority.get(floor.id);
					if (!count) return null;
					const title =
						buildings[floor.building] +
						" " +
						formatMark(floor.mark) +
						" м. Незавершённых первоочередных кабелей — " +
						count;
					return (
						<span
							key={floor.id}
							data-priority-floor={floor.id}
							title={title}
							aria-label={title}
							role="img"
							className="absolute flex h-4 min-w-7 items-center justify-center gap-0.5 rounded-full border border-violet-500/60 bg-card px-1 text-[10px] font-semibold text-violet-700 shadow-sm dark:text-violet-300">
							<StarIcon className="size-2.5 fill-current" aria-hidden="true" />
							{count}
						</span>
					);
				})}
		</div>
	);
});
