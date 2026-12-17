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
import { buildSection, type Floor, sectionView } from "./levels";
import type { CableTrace } from "./trace";

export function createScene(canvas: HTMLCanvasElement, overlay: SVGSVGElement) {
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
		piece.castShadow = piece.receiveShadow = true;
		(floor.building === "unit" ? unit : containment).add(piece);
		return piece;
	});
	const white = new Color(0xffffff),
		cyan = new Color(0x60edff),
		glow = new Color(0x008bdd);
	const ray = new Raycaster();
	const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
	let width = 0,
		height = 0,
		pixelRatio = 0;
	let needsResize = true;
	let cameraDirty = true;
	let center: number | undefined;
	let selected: Floor | undefined;
	let trace: CableTrace | undefined;
	let catalogMode = false,
		frame = 0,
		lastTime = 0;
	let yaw = 0,
		angle = 0;
	const weights = pieces.map(() => 0);
	const tracedFloors = new Set<string>();
	const amber = new Color(0xff9f40);
	const meshes = new Map(pieces.map((p) => [p.name, p]));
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
			const point = mesh
				.localToWorld(
					new Vector3(x, Math.min(1.2, (floor.top - floor.mark) / 2), floor.building === "unit" ? 6 : 0)
				)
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
			line.setAttribute("d", line.hasAttribute("data-gap") ? gap : solid);
	}

	function render(now: number) {
		frame = 0;
		if (needsResize) {
			needsResize = false;
			const nextWidth = canvas.clientWidth;
			const nextHeight = canvas.clientHeight;
			const nextRatio = Math.min(window.devicePixelRatio, 2);
			if (!nextWidth || !nextHeight) return;
			if (width !== nextWidth || height !== nextHeight || pixelRatio !== nextRatio) {
				width = nextWidth;
				height = nextHeight;
				pixelRatio = nextRatio;
				// Resizing clears the WebGL buffer. Redraw it in this frame, before the next paint.
				renderer.setDrawingBufferSize(width, height, pixelRatio);
				cameraDirty = true;
			}
		}
		if (!width || !height) return;
		if (cameraDirty) {
			updateCamera();
			cameraDirty = false;
		}
		const t = motion.matches ? 1 : 1 - Math.exp(-Math.min(40, now - lastTime) / 62);
		lastTime = now;
		angle += (yaw - angle) * t;
		let moving = Math.abs(angle - yaw) > 0.001;
		unit.rotation.y = -0.28 + angle;
		containment.rotation.y = 0.18 + angle;
		for (const [i, piece] of pieces.entries()) {
			const target = selected?.id === piece.name ? 1 : 0;
			const value = weights[i]! + (target - weights[i]!) * t;
			const amount = Math.abs(target - value) < 0.001 ? target : value;
			weights[i] = amount;
			moving ||= amount !== target;
			piece.scale.set(1 + 0.108 * amount, 1, 1 + 0.32 * amount);
			piece.material.color.copy(tracedFloors.has(piece.name) ? amber : white).lerp(cyan, amount);
			piece.material.emissive.copy(glow).multiplyScalar(amount * 0.31);
		}
		renderer.render(scene, camera);
		projectTrace();
		if (moving) schedule();
	}
	function schedule() {
		if (!frame) frame = requestAnimationFrame(render);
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
	const observer = new ResizeObserver(() => {
		needsResize = true;
		schedule();
	});
	observer.observe(canvas);
	schedule();
	return {
		update(floor: Floor | undefined, catalog: boolean, rotation: number, nextCenter?: number) {
			selected = floor;
			yaw = rotation;
			catalogMode = catalog;
			center = nextCenter;
			cameraDirty = true;
			schedule();
		},
		setTrace(next?: CableTrace) {
			trace = next;
			tracedFloors.clear();
			for (const stop of trace?.stops ?? []) if (stop.floor) tracedFloors.add(stop.floor.id);
			schedule();
		},
		pick(x: number, y: number) {
			if (!width || !height) return;
			ray.setFromCamera(new Vector2((2 * x) / width - 1, 1 - (2 * y) / height), camera);
			return ray.intersectObjects(pieces, false)[0]?.object.name;
		},
		dispose() {
			cancelAnimationFrame(frame);
			observer.disconnect();
			for (const mesh of pieces) {
				mesh.geometry.dispose();
				mesh.material.dispose();
			}
			key.shadow.dispose();
			renderer.dispose();
		},
	};
}
