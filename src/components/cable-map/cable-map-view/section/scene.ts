import {
	AmbientLight,
	Color,
	DirectionalLight,
	Group,
	HemisphereLight,
	OrthographicCamera,
	Raycaster,
	Scene,
	Vector2,
	Vector3,
	WebGLRenderer,
} from "three";

import { makeFloor } from "./architecture";
import { type Building, buildSection, type Floor, sectionView } from "./levels";
import type { CableTrace } from "./trace";

export function createScene(canvas: HTMLCanvasElement, overlay: SVGSVGElement, priorities: HTMLDivElement) {
	const scene = new Scene();
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 320);
	const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
	const key = new DirectionalLight(0xfff8ec, 3.05);
	key.position.set(-35, 83, 49);
	key.target.position.y = 25;
	scene.add(key.target);
	renderer.shadowMap.enabled = true;
	key.castShadow = true;
	key.shadow.mapSize.set(1024, 1024);
	Object.assign(key.shadow.camera, { left: -48, right: 48, bottom: -50, top: 50, near: 1, far: 170 });
	key.shadow.normalBias = 0.09;
	key.shadow.bias = -0.0003;
	const fill = new DirectionalLight(0x9acfff, 1.05);
	fill.position.set(44, 18, -16);
	scene.add(key, fill, new HemisphereLight(0xe4f6ff, 0xaabbd3, 0.81), new AmbientLight(0xffffff, 0.14));
	const unit = new Group(),
		containment = new Group();
	unit.position.x = -16;
	containment.position.x = 26;
	scene.add(unit, containment);
	const pieces = buildSection([]).floors.map((floor) => {
		const piece = makeFloor(floor);
		piece.geometry.computeBoundingBox();
		piece.castShadow = piece.receiveShadow = true;
		(floor.building === "unit" ? unit : containment).add(piece);
		return piece;
	});
	const white = new Color(0xffffff),
		cyan = new Color(0x60edff),
		glow = new Color(0x008bdd);
	const ray = new Raycaster();
	const pointer = new Vector2();
	// Raycast against the original, unexpanded floors. The clones share geometry and
	// materials and stay outside the scene so they never add a draw call.
	const targets = pieces.map((piece) => {
		const target = piece.clone(false);
		target.updateMatrix();
		return target;
	});
	const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
	let width = 0,
		height = 0,
		pixelRatio = 0,
		visible = true;
	let selected: Floor | undefined;
	let focused = false;
	let center: number | undefined;
	let trace: CableTrace | undefined;
	let catalogMode = false,
		frame = 0,
		lastTime = 0;
	let yaw = 0,
		angle = 0;
	const weights = pieces.map(() => 0);
	const tracedFloors = new Set<string>();
	let traceChanged = false;
	const amber = new Color(0xff9f40);
	const green = new Color(0x10b981);
	const meshes = new Map(pieces.map((p) => [p.name, p]));
	const point = new Vector3();
	// Project schematic room slots through the same transforms as the meshes.
	// Draw on top so a cable remains visible even behind a wall.
	function projectTrace() {
		if (!trace) return;
		const markers = overlay.querySelectorAll("circle");
		const { stops } = trace;
		let last = "",
			solid = "",
			gap = "",
			markerIndex = 0;
		stops.forEach(({ floor }, i) => {
			if (!floor) return;
			const mesh = meshes.get(floor.id)!;
			const slot = i === 0 ? -1 : i === stops.length - 1 ? 1 : 0;
			const x = slot * (floor.building === "unit" ? 9 : 6);
			point
				.set(x, Math.min(1.2, (floor.top - floor.mark) / 2), floor.building === "unit" ? 6 : 0)
				.applyMatrix4(mesh.matrixWorld)
				.project(camera);
			const px = ((point.x + 1) * width) / 2,
				py = ((1 - point.y) * height) / 2;
			const marker = markers[markerIndex++];
			marker?.setAttribute("cx", String(px));
			marker?.setAttribute("cy", String(py));
			const pointText = px + "," + py;
			if (last) {
				const segment = "M" + last + " L" + pointText;
				if (stops[i - 1]?.floor) solid += segment;
				else gap += segment;
			}
			last = pointText;
		});
		for (const line of overlay.querySelectorAll("path"))
			line.setAttribute("d", line.classList.contains("gap") ? gap : solid);
	}

	// Project each badge from the outer wall of its floor, keeping close elevations
	// (notably +24.60 and +24.00) in separate rows on each side.
	function projectPriorities() {
		if (!visible || !width || !height) return;
		const rows: Record<Building, { badge: HTMLElement; top: number; distance: number }[]> = {
			unit: [],
			containment: [],
		};
		for (const badge of priorities.querySelectorAll<HTMLElement>("[data-priority-floor]")) {
			const mesh = meshes.get(badge.dataset.priorityFloor!)!;
			const side = mesh.parent === unit ? "unit" : "containment";
			const bounds = mesh.geometry.boundingBox!;
			const x = side === "unit" ? bounds.min.x : bounds.max.x;
			point
				.set(x, (bounds.max.y + bounds.min.y) / 2, 0)
				.applyMatrix4(mesh.matrixWorld)
				.project(camera);
			const y = ((1 - point.y) * height) / 2;
			badge.hidden = y < 0 || y > height;
			if (badge.hidden) continue;
			const distance = ((1 + (side === "unit" ? point.x : -point.x)) * width) / 2;
			rows[side].push({ badge, top: y - 8, distance });
		}
		for (const side of ["unit", "containment"] as const) {
			const markers = rows[side];
			if (!markers.length) continue;
			// Stagger the badges if a short viewport cannot hold one column.
			const pitch = Math.min(18, Math.max(1, height - 16) / Math.max(1, markers.length - 1));
			const columns = Math.ceil(16 / pitch);
			const margin = catalogMode || width < 560 ? 2 : 65;
			const edge = Math.min(...markers.map((m) => m.distance));
			let next = 0;
			for (const [index, { badge, top, distance }] of markers.entries()) {
				const offset = columns === 1 ? distance - 44 : edge - 44 * columns;
				badge.style[side === "unit" ? "left" : "right"] =
					Math.max(margin, offset) + (index % columns) * 44 + "px";
				const limit = height - 16 - (markers.length - index - 1) * pitch;
				const position = Math.min(limit, Math.max(next, top));
				badge.style.top = position + "px";
				next = position + pitch;
			}
		}
	}

	function render(now: number) {
		frame = 0;
		const t = motion.matches ? 1 : 1 - Math.exp(-Math.min(40, Math.max(0, now - lastTime)) / 62);
		lastTime = now;
		angle += (yaw - angle) * t;
		if (Math.abs(angle - yaw) < 0.001) angle = yaw;
		let moving = angle !== yaw;
		const tint = trace?.cable.installationStatus === "commissioned" ? green : amber;
		unit.rotation.y = -0.28 + angle;
		containment.rotation.y = 0.18 + angle;
		for (const [i, piece] of pieces.entries()) {
			const target = focused && selected?.id === piece.name ? 1 : 0;
			if (weights[i] === target && !traceChanged) continue;
			const value = weights[i]! + (target - weights[i]!) * t;
			const amount = Math.abs(target - value) < 0.001 ? target : value;
			weights[i] = amount;
			moving ||= amount !== target;
			piece.scale.set(1 + 0.108 * amount, 1, 1 + 0.32 * amount);
			const traced = tracedFloors.has(piece.name);
			if (traced) piece.material.color.copy(tint);
			else piece.material.color.copy(white).lerp(cyan, amount);
			piece.material.emissive.copy(traced ? tint : glow).multiplyScalar(amount * 0.31);
		}
		traceChanged = false;
		renderer.render(scene, camera);
		for (const target of targets) {
			const group = meshes.get(target.name)!.parent!;
			target.matrixWorld.multiplyMatrices(group.matrixWorld, target.matrix);
		}
		projectTrace();
		projectPriorities();
		if (moving) schedule();
	}
	function schedule() {
		if (visible && width && height && !frame) frame = requestAnimationFrame(render);
	}
	function updateCamera() {
		const focus = catalogMode && selected;
		const span = focus ? 91 : Math.max(sectionView.width, (sectionView.height * width) / height);
		const halfHeight = ((span / 2) * height) / width;
		camera.left = -span / 2;
		camera.right = span / 2;
		camera.top = focus ? Math.min(halfHeight * 0.74, 24) : halfHeight;
		camera.bottom = -camera.top;
		const tilt = focus ? 0.12 : sectionView.tilt;
		const y = focus ? (center ?? focus.mark) : sectionView.center;
		camera.position.set(0, y + 130 * Math.sin(tilt), 130 * Math.cos(tilt));
		camera.lookAt(0, y, 0);
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();
	}
	function update(
		floor: Floor | undefined,
		catalog: boolean,
		rotation: number,
		position?: number,
		highlight = true
	) {
		const moved = catalogMode !== catalog || (catalog && (selected?.id !== floor?.id || center !== position));
		if (!moved && selected?.id === floor?.id && rotation === yaw && focused === highlight) return;
		selected = floor;
		focused = highlight;
		yaw = rotation;
		catalogMode = catalog;
		center = position;
		if (moved && width && height) updateCamera();
		schedule();
	}
	function resize() {
		if (!visible) return;
		const w = canvas.clientWidth,
			h = canvas.clientHeight;
		const ratio = Math.min(window.devicePixelRatio, 2);
		if (width === w && height === h && pixelRatio === ratio) return;
		cancelAnimationFrame(frame);
		frame = 0;
		width = w;
		height = h;
		pixelRatio = ratio;
		if (!width || !height) return;
		// Resizing clears the WebGL buffer. Redraw it before the browser paints.
		renderer.setDrawingBufferSize(width, height, pixelRatio);
		updateCamera();
		render(performance.now());
		return true;
	}
	const observer = new ResizeObserver(resize);
	observer.observe(canvas);
	window.addEventListener("resize", resize);
	resize();
	return {
		update,
		projectPriorities,
		setVisible(next: boolean) {
			if (next === visible) return;
			visible = next;
			if (visible) {
				if (!resize() && width && height) {
					updateCamera();
					schedule();
				}
			} else {
				cancelAnimationFrame(frame);
				frame = 0;
			}
		},
		setTrace(next?: CableTrace) {
			if (trace === next) return;
			if (
				trace &&
				next &&
				trace.cable.id === next.cable.id &&
				trace.cable.installationStatus === next.cable.installationStatus &&
				trace.stops.length === next.stops.length &&
				trace.stops.every((stop, index) => stop.floor?.id === next.stops[index]?.floor?.id)
			) {
				trace = next;
				return;
			}
			trace = next;
			traceChanged = true;
			tracedFloors.clear();
			for (const stop of trace?.stops ?? []) if (stop.floor) tracedFloors.add(stop.floor.id);
			schedule();
		},
		pick(x: number, y: number) {
			if (!visible || !width || !height) return;
			ray.setFromCamera(pointer.set((2 * x) / width - 1, 1 - (2 * y) / height), camera);
			return ray.intersectObjects(targets, false)[0]?.object.name;
		},
		dispose() {
			cancelAnimationFrame(frame);
			observer.disconnect();
			window.removeEventListener("resize", resize);
			for (const mesh of pieces) {
				mesh.geometry.dispose();
				mesh.material.dispose();
			}
			key.shadow.dispose();
			renderer.dispose();
			if (!canvas.isConnected) renderer.forceContextLoss();
		},
	};
}
