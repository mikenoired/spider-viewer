import {
	BoxGeometry,
	BufferGeometry,
	Color,
	CylinderGeometry,
	DoubleSide,
	Float32BufferAttribute,
	LatheGeometry,
	Mesh,
	MeshStandardMaterial,
	Vector2,
} from "three";

import { floorLimits } from "@/lib/cable-map/pse-floors";

import type { Floor } from "./levels";

// One vertex-coloured mesh per storey. Dimensions in model units; only Y uses the application’s elevation scale.
const porcelain = 0xe3edf6,
	steel = 0x9eb4ca,
	shadow = 0x49627f,
	windowBlue = 0x223f60,
	seam = 0x7294b1,
	brass = 0xf6b355;
class SectionMesh {
	positions: number[] = [];
	colors: number[] = [];
	normals: number[] = [];
	add(geometry: BufferGeometry, tint: number) {
		const color = new Color(tint);
		const { position, normal } = geometry.attributes;
		const index = geometry.index;
		for (let i = 0; i < (index?.count ?? position!.count); i++) {
			const v = index ? index.getX(i) : i;
			this.positions.push(position!.getX(v), position!.getY(v), position!.getZ(v));
			this.normals.push(normal!.getX(v), normal!.getY(v), normal!.getZ(v));
			this.colors.push(color.r, color.g, color.b);
		}
		geometry.dispose();
	}
	box(x: number, y: number, z: number, w: number, h: number, d: number, tint: number, angle = 0) {
		this.add(new BoxGeometry(w, h, d).rotateY(angle).translate(x, y, z), tint);
	}
	// Revolve a wall profile around the back half of the vertical axis, closing its two cut edges.
	shell(radius: number, base: number, height: number, thickness: number, tint: number, z = 0) {
		const r = radius - thickness,
			top = base + height;
		this.add(
			new LatheGeometry(
				[
					[r, base],
					[radius, base],
					[radius, top],
					[r, top],
					[r, base],
				].map(([x, y]) => new Vector2(x, y)),
				56,
				Math.PI / 2,
				Math.PI
			).translate(0, 0, z),
			tint
		);
		if (r === 0) this.box(0, base + height / 2, z, 2 * radius, height, 0.04, tint);
		else
			for (const sign of [-1, 1])
				this.box((sign * (radius + r)) / 2, base + height / 2, z, thickness, height, 0.06, tint);
	}
	build() {
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
		geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
		geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
		return new Mesh(
			geometry,
			new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.72, metalness: 0.14 })
		);
	}
}

function dome(m: SectionMesh, y: number) {
	const radius = 12;
	const profile = Array.from({ length: 25 }, (_, i) => {
		const a = ((i / 24) * Math.PI) / 2;
		return new Vector2(radius * Math.cos(a), y + 9 * Math.sin(a));
	});
	m.add(new LatheGeometry(profile, 80), porcelain);
	for (let i = 1; i <= 5; i++) {
		const a = (i * Math.PI) / 14;
		const r = radius * Math.cos(a);
		m.add(
			new LatheGeometry(
				[new Vector2(r + 0.06, y + 9 * Math.sin(a)), new Vector2(r + 0.04, y + 9 * Math.sin(a) + 0.045)],
				80
			),
			steel
		);
	}
	for (let i = 0; i < 32; i++) {
		const a = (i * Math.PI) / 16;
		m.add(
			new LatheGeometry(
				profile.map((p) => new Vector2(p.x + 0.04, p.y)),
				2,
				a,
				0.008
			),
			steel
		);
	}
	m.add(new LatheGeometry([new Vector2(12.1, y - 0.42), new Vector2(12.1, y)], 80), steel);
	m.box(0, y + 9.13, 0, 1.8, 0.32, 1.8, shadow);
	m.box(0, y + 9.78, 0, 0.13, 1.2, 0.13, seam);
}

function containment(m: SectionMesh, h: number, first: boolean, last: boolean) {
	const r = 12.4,
		slab = Math.min(h * 0.18, first ? 0.82 : 0.38);
	m.shell(r, 0, h, 0.95, steel);
	m.shell(r - 0.94, 0, h, 0.24, steel);
	m.shell(r + 0.1, 0, slab, r + 0.1, porcelain);
	m.shell(r - 1.2, slab, 0.035, r - 1.2, seam);
	m.shell(r + 0.12, h - 0.12, 0.12, 1.35, shadow);
	for (let i = 1; i < 16; i++) {
		const a = (i * Math.PI) / 16;
		m.box(11.13 * Math.cos(a), h / 2, -11.13 * Math.sin(a), 0.22, h, 0.38, porcelain, a);
	}
	if (h > 1) {
		m.shell(11.25, slab, Math.min(0.38, h * 0.2), 0.27, shadow);
		m.shell(11.2, h - 0.44, 0.24, 0.68, shadow);
		m.shell(11.14, h - 0.5, 0.07, 0.53, porcelain);
		m.box(0, slab / 2, 0.055, 22.8, slab * 0.42, 0.095, shadow);
		for (const side of [-1, 1]) {
			m.box(side * 11.88, h / 2, 0.1, 0.76, h, 0.31, porcelain);
			m.box(side * 11.88, h * 0.56, 0.265, 0.36, h * 0.67, 0.03, seam);
		}
		m.shell(11.19, h * 0.75, 0.11, 0.08, shadow);
		m.shell(11.18, h * 0.75 - 0.16, 0.09, 0.16, brass);
		for (const x of [-9.5, 9.5]) m.box(x, h / 2, -0.26, 0.24, h, 0.49, porcelain);
	}
	if (last) {
		m.shell(r + 0.15, h, 0.63, r + 0.15, porcelain);
		m.shell(r + 0.22, h + 0.12, 0.14, r + 0.22, steel);
		m.shell(r - 0.55, h + 0.63, 0.18, r - 0.55, steel);
	}
}

function unit(m: SectionMesh, mark: number, h: number, last: boolean) {
	const half = mark >= 36.6 ? 13.5 : mark >= 28.8 ? 17 : 20;
	const depth = 8.5,
		slab = Math.min(0.39, h * 0.24);
	m.box(0, slab / 2, 0, half * 2 + 0.6, slab, depth * 2 + 0.6, porcelain);
	m.box(0, slab * 0.27, depth + 0.34, half * 2 + 0.6, slab * 0.27, 0.06, seam);
	m.box(0, slab + 0.025, 0, half * 2, 0.05, depth * 2, steel);
	if (h <= 0.75) {
		m.box(0, (h + slab) / 2, 0, half * 2, h - slab, depth * 2, shadow);
	} else {
		// Recessed gallery, perimeter cladding and repeating structural bays.
		m.box(0, h / 2, -depth + 0.2, half * 2, h, 0.4, seam);
		m.box(0, h * 0.56, -depth + 0.45, half * 2, h * 0.46, 0.2, windowBlue);
		for (const side of [-1, 1]) {
			const x = side * (half - 0.4);
			m.box(x, h / 2, 0, 0.8, h, depth * 2, steel);
			m.box(x, h / 2, depth, 0.9, h, 0.18, porcelain);
			m.box(x + side * 0.44, h * 0.57, 0, 0.1, h * 0.49, depth * 2 - 0.55, windowBlue);
			for (let j = -7; j <= 7; j += 2) m.box(x + side * 0.53, h / 2, j, 0.19, h, 0.12, porcelain);
			m.box(side * (half - 2.2), h * 0.5, 2, 2, h * 0.88, 4, shadow);
			m.box(side * (half - 2.2), h * 0.56, 4.1, 1.6, h * 0.55, 0.21, steel);
		}
		const bays = half > 17 ? 10 : 8;
		for (let i = 1; i < bays; i++) {
			const x = ((i / bays) * 2 - 1) * (half - 0.4);
			const openBay = Math.abs(x) < half * 0.36 && mark >= 13;
			if (!openBay) m.box(x, h / 2, depth - 0.5, 0.36, h, 0.54, porcelain);
			m.box(x, h / 2, -6.8, 0.5, h, 1, steel);
			if (openBay) continue;
			if (i % 3 === 0) m.box(x, h / 2, 0.45, 0.32, h, 12.5, seam);
			else {
				const w = (half * 2) / bays;
				m.box(x - w * 0.5, h * 0.35, 1, w * 0.68, h * 0.55, 4, steel);
				m.box(x - w * 0.5, h * 0.37, 3.04, w * 0.55, h * 0.29, 0.09, shadow);
				m.box(x - w * 0.5, h * 0.5, 3.1, w * 0.55, 0.09, 0.08, brass);
			}
		}
		if (mark >= 13) {
			// A curved central gallery identifies the reactor building inside the cutaway.
			m.shell(half * 0.41, slab, h - slab, 0.47, windowBlue, 3);
			m.shell(half * 0.41, h - 0.43, 0.32, 0.6, steel, 3);
			for (const side of [-1, 1]) {
				const x = side * half * 0.37;
				m.box(x, h / 2, 4, 1.4, h, 8.5, steel);
				m.box(x, h / 2, 8.32, 0.93, h, 0.13, porcelain);
				m.box(x, h * 0.6, 8.42, 0.51, h * 0.43, 0.08, shadow);
			}
			if (mark < 36.6) {
				const r = mark < 28 ? 3.5 : 2.55;
				m.add(new CylinderGeometry(r, r, h, 40).translate(0, h / 2, 1.65), seam);
				m.add(new CylinderGeometry(r + 0.15, r + 0.15, 0.3, 40).translate(0, h * 0.68, 1.65), porcelain);
				for (const x of [-4.6, 4.6]) {
					m.add(new CylinderGeometry(0.48, 0.48, h, 12).translate(x, h / 2, 2.4), steel);
				}
			} else {
				m.box(0, h * 0.71, 3.8, half * 0.7, 0.4, 1.5, brass);
				m.box(-1.5, h * 0.71, 4.8, 2, 0.75, 0.9, steel);
			}
		}
		if (mark === 0 || mark === 28.8 || last) m.box(0, h - 0.3, depth + 0.12, half * 2, 0.29, 0.28, brass);
		m.box(0, h - 0.19, depth - 0.56, half * 2, 0.35, 0.61, steel);
		m.box(0, h - 0.46, depth - 1.05, half * 2, 0.12, 0.19, shadow);
		m.box(0, slab + 0.57, depth, half * 2, 0.076, 0.085, mark === 0 || mark === 28.8 ? brass : seam);
		for (let i = -half + 1; i < half; i += 1.55) m.box(i, slab + 0.29, depth, 0.07, 0.58, 0.07, seam);
	}
	if (mark === -4.2) m.box(0, -0.55, 0, 43, 1.1, 19, steel);
	if (last) {
		m.box(0, h + 0.25, 0, half * 2 + 1, 0.5, depth * 2 + 1, porcelain);
		dome(m, h + 0.7);
	}
}

export function makeFloor(floor: Floor) {
	const mesh = new SectionMesh();
	const h = floor.top - floor.mark;
	const last = floor.top === floorLimits[floor.building];
	if (floor.building === "unit") unit(mesh, floor.mark, h, last);
	else containment(mesh, h, floor.mark === 13.2, last);
	const result = mesh.build();
	result.name = floor.id;
	result.position.y = floor.mark;
	return result;
}
