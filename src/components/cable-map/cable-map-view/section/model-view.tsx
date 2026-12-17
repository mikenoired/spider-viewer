import { ChevronLeftIcon, ChevronRightIcon, LoaderCircleIcon, RotateCcwIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { type Floor, formatMark, markPosition, sharedLevels } from "./levels";
import type { createScene } from "./scene";
import type { CableTrace } from "./trace";

const step = 82;
const loadingClass =
	"absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center text-sm";
const captionClass =
	"pointer-events-none absolute -translate-x-1/2 text-xs font-semibold group-data-[compact=true]/model:hidden";

export function ModelView({
	floors,
	trace,
	active,
	catalogMode,
	pinned,
	select,
	blocked,
}: {
	floors: Floor[];
	trace?: CableTrace;
	active?: Floor;
	catalogMode: boolean;
	pinned: boolean;
	select: (floor: Floor, pin: boolean) => void;
	blocked: boolean;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const overlay = useRef<SVGSVGElement>(null);
	const scroller = useRef<HTMLDivElement>(null);
	const scene = useRef<ReturnType<typeof createScene> | null>(null);
	const [angle, setAngle] = useState(0);
	const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
	const [retry, setRetry] = useState(0);
	const catalog = sharedLevels(floors, active?.building);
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
			fail();
		}
		function restore() {
			setRetry((n) => n + 1);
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
						scene.current = createScene(target, overlay.current!);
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

	useEffect(() => {
		scene.current?.setTrace(trace);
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
				active.mark + (neighbor.mark - active.mark) * Math.abs(offset)
			);
		} else scene.current?.update(active, catalogMode, angle);
	}, [active, index, angle, catalogMode, status, blocked, floors, trace]);

	function pick(event: React.MouseEvent<HTMLElement>, click: boolean) {
		if (blocked || (!click && (catalogMode || pinned))) return;
		const rect = event.currentTarget.getBoundingClientRect();
		const name = scene.current?.pick(event.clientX - rect.left, event.clientY - rect.top);
		const hit = floors.find((f) => f.id === name);
		event.currentTarget.style.cursor = hit ? "pointer" : "default";
		if (hit) select(hit, click && (!pinned || hit !== active));
	}
	function scrollFloors() {
		const scroll = scroller.current;
		if (!scroll || !active || blocked) return;
		const position = Math.max(0, Math.min(catalog.length - 1, scroll.scrollTop / step));
		const floor = catalog[Math.round(position)]!;
		const previous = catalog[Math.floor(position)]!;
		const next = catalog[Math.ceil(position)]!;
		const y = previous.mark + (next.mark - previous.mark) * (position % 1);
		lastScrolled.current = floor.id;
		if (floor !== active) select(floor, false);
		scene.current?.update(floor, true, angle, y);
	}

	return (
		<div className="@container/scene relative min-h-0 flex-1 [container-type:size]">
			{active && status === "ready" && (
				<div
					className="pointer-events-none absolute inset-x-[8%] border-t border-dashed border-current/45"
					aria-hidden="true"
					style={{ top: catalogMode ? "50%" : markPosition(active.mark) }}
				/>
			)}
			<canvas
				ref={canvas}
				className="absolute inset-0 block size-full drop-shadow-[0_11px_9px_#1f466038]"
				aria-hidden="true"
				onPointerMove={(event) => {
					if (event.pointerType === "mouse") pick(event, false);
				}}
				onClick={(event) => pick(event, true)}
			/>
			<svg
				ref={overlay}
				className="pointer-events-none absolute inset-0 size-full [&_path]:fill-none [&_path]:[stroke-linecap:round] [&_path]:[stroke-linejoin:round] [&_circle]:stroke-white [&_circle]:stroke-2 [&_circle]:drop-shadow-sm"
				aria-hidden="true"
				style={{ visibility: status === "ready" && trace ? "visible" : "hidden" }}>
				{trace && (
					<g key={trace.cable.id}>
						<path data-gap="" className="stroke-[#431a0a] stroke-[6px] [stroke-dasharray:6_5]" />
						<path data-gap="" className="stroke-[#ff922b] stroke-[3.5px] [stroke-dasharray:6_5]" />
						<path className="stroke-[#431a0a] stroke-[6px]" />
						<path className="stroke-[#ff922b] stroke-[3.5px]" />
						{trace.stops.map(
							(stop, i) =>
								stop.floor && (
									<circle
										key={i}
										r={i === 0 || i === trace.stops.length - 1 ? 5 : 3.5}
										className={i === 0 ? "fill-[#251810]" : "fill-[#eb5800]"}
									/>
								)
						)}
					</g>
				)}
			</svg>
			{status === "loading" && (
				<span className={loadingClass} role="status">
					<LoaderCircleIcon className="size-5 animate-spin" />
					Загрузка модели…
				</span>
			)}
			{status === "failed" && (
				<div className={loadingClass} role="status">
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
							onClick={(event) => pick(event, true)}
							className="no-scrollbar absolute inset-0 snap-y snap-mandatory overflow-y-auto [touch-action:pan-y_pinch-zoom]"
							aria-label="Прокрутка этажей"
							role="region"
							tabIndex={0}
							onScroll={scrollFloors}>
							<div style={{ height: "calc(50% - " + step / 2 + "px)" }} />
							{catalog.map((item) => (
								<div key={item.id} style={{ height: step, scrollSnapAlign: "center" }} />
							))}
							<div style={{ height: "calc(50% - " + step / 2 + "px)" }} />
						</div>
					) : (
						<>
							<span className={cn(captionClass, "-bottom-1 left-[33.65%]")}>Энергоблок</span>
							<span className={cn(captionClass, "bottom-[21%] left-[76.53%]")}>Гермообъём</span>
							{floors.map((floor) => (
								<button
									type="button"
									className={cn(
										"absolute hidden -translate-y-1/2 cursor-pointer rounded-[10px] px-1.5 py-[3px] text-[clamp(10px,1.44cqw,13px)] leading-[1.15] font-semibold hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:bg-(--signal) aria-pressed:text-white motion-safe:transition-colors @min-[560px]/scene:block after:absolute after:top-1/2 after:w-[2cqw] after:border-t after:border-current/25",
										floor.building === "unit"
											? "left-[1.5%] after:left-full"
											: "right-[1.5%] after:right-full",
										floor.mark === 24.6 ? "-mt-2" : floor.mark === 24 && "mt-2"
									)}
									aria-pressed={floor === active}
									key={floor.id}
									aria-label={
										(floor.building === "unit" ? "Энергоблок " : "Гермообъём ") + formatMark(floor.mark)
									}
									style={{ top: markPosition(floor.mark) }}
									onPointerEnter={(event) => {
										if (event.pointerType === "mouse" && !pinned && !blocked) select(floor, false);
									}}
									onClick={() => select(floor, !pinned || active !== floor)}>
									{formatMark(floor.mark)}
								</button>
							))}
						</>
					)}
					{catalogMode && active && (
						<span className="pointer-events-none absolute top-[calc(50%-23px)] left-2.5 -translate-y-1/2 rounded-[10px] bg-(--signal) px-2 py-1.5 text-xs font-semibold text-white">
							{formatMark(active.mark)} м
						</span>
					)}
					<div className="absolute right-2 bottom-0 flex items-center rounded-full border border-white/40 bg-card/85 p-0.5 text-foreground shadow-sm backdrop-blur-xl *:rounded-full sm:right-3.5">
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
