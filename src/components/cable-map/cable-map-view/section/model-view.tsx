import { ChevronLeftIcon, ChevronRightIcon, LoaderCircleIcon, RotateCcwIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { type Floor, formatMark, markPosition, sharedLevels } from "./levels";
import type { createScene } from "./scene";
import type { CableTrace } from "./trace";

const step = 82;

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
		<div className="section-scene">
			{active && status === "ready" && (
				<div
					className="section-datum"
					aria-hidden="true"
					style={{ top: catalogMode ? "50%" : markPosition(active.mark) }}
				/>
			)}
			<canvas
				ref={canvas}
				aria-hidden="true"
				onPointerMove={(event) => {
					if (event.pointerType === "mouse") pick(event, false);
				}}
				onClick={(event) => pick(event, true)}
			/>
			<svg
				ref={overlay}
				className="section-trace"
				aria-hidden="true"
				style={{ visibility: status === "ready" && trace ? "visible" : "hidden" }}>
				{trace && (
					<g key={trace.cable.id}>
						<path className="trace-edge gap" />
						<path className="trace-line gap" />
						<path className="trace-edge" />
						<path className="trace-line" pathLength={1} />
						{trace.stops.map(
							(stop, i) =>
								stop.floor && (
									<circle
										key={i}
										r={i === 0 || i === trace.stops.length - 1 ? 5 : 3.5}
										className={i === 0 ? "origin" : undefined}
									/>
								)
						)}
					</g>
				)}
			</svg>
			{status === "loading" && (
				<span className="section-loading" role="status">
					<LoaderCircleIcon className="size-5 animate-spin" />
					Загрузка модели…
				</span>
			)}
			{status === "failed" && (
				<div className="section-loading" role="status">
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
							className="section-scroll no-scrollbar"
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
							<span className="section-caption unit">Энергоблок</span>
							<span className="section-caption containment">Гермообъём</span>
							{floors.map((floor) => (
								<button
									type="button"
									className={"section-mark " + floor.building}
									aria-pressed={floor === active}
									key={floor.id}
									data-mark={floor.mark}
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
					{catalogMode && active && <span className="section-focus">{formatMark(active.mark)} м</span>}
					<div className="section-orbit">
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
