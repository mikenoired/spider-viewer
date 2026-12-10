#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(import.meta.dirname, "..");
const outputRoot = path.join(projectRoot, "public", "vision");

function packageRoot(packageName) {
	return path.dirname(require.resolve(`${packageName}/package.json`));
}

async function languageModel(packageName, language) {
	const root = packageRoot(packageName);
	const directories = (await readdir(root, { withFileTypes: true }))
		.filter((entry) => entry.isDirectory() && entry.name.endsWith("_best_int"))
		.map((entry) => entry.name);

	if (directories.length !== 1) {
		throw new Error(`Expected one best_int model in ${packageName}, found ${directories.length}`);
	}

	return path.join(root, directories[0], `${language}.traineddata.gz`);
}

const tesseractRoot = packageRoot("tesseract.js");
// Resolve the core required by the worker, not a different top-level version.
const coreRoot = path.dirname(
	createRequire(path.join(tesseractRoot, "package.json")).resolve("tesseract.js-core/package.json")
);
const assets = [
	[path.join(tesseractRoot, "dist", "worker.min.js"), "tesseract/worker.min.js"],
	[path.join(tesseractRoot, "dist", "worker.min.js.LICENSE.txt"), "tesseract/worker.min.js.LICENSE.txt"],
	[path.join(coreRoot, "tesseract-core-lstm.wasm.js"), "tesseract-core/tesseract-core-lstm.wasm.js"],
	[
		path.join(coreRoot, "tesseract-core-simd-lstm.wasm.js"),
		"tesseract-core/tesseract-core-simd-lstm.wasm.js",
	],
	[
		path.join(coreRoot, "tesseract-core-relaxedsimd-lstm.wasm.js"),
		"tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js",
	],
	[await languageModel("@tesseract.js-data/eng", "eng"), "tessdata/eng.traineddata.gz"],
	[await languageModel("@tesseract.js-data/rus", "rus"), "tessdata/rus.traineddata.gz"],
	[path.join(tesseractRoot, "LICENSE.md"), "licenses/tesseract.js.txt"],
	[path.join(coreRoot, "LICENSE"), "licenses/tesseract.js-core.txt"],
];

const paddleRoot = path.join(outputRoot, "paddle-0.4.2");
const paddleDist = path.dirname(fileURLToPath(import.meta.resolve("@paddleocr/paddleocr-js")));
// Match the ONNX Runtime release bundled into the PaddleOCR SDK worker.
const ortDist = path.dirname(createRequire(path.join(paddleDist, "index.mjs")).resolve("onnxruntime-web"));
const workerAssets = path.join(paddleDist, "assets");
const workers = (await readdir(workerAssets)).filter((file) => /^worker-entry-.+\.js$/.test(file));
if (workers.length !== 1) throw new Error("Expected one PaddleOCR worker");
assets.push(
	[path.join(workerAssets, workers[0]), "paddle-0.4.2/worker.js"],
	[path.join(ortDist, "ort-wasm-simd-threaded.jsep.mjs"), "paddle-0.4.2/ort-wasm-simd-threaded.jsep.mjs"],
	[path.join(ortDist, "ort-wasm-simd-threaded.jsep.wasm"), "paddle-0.4.2/ort-wasm-simd-threaded.jsep.wasm"]
);

const modelCache = path.join(projectRoot, "node_modules", ".cache", "spider-paddle-0.4.2");
const recognitionSource =
	"https://huggingface.co/metrika-labs/PP-OCRv6_tiny_rec_cyrillic_onnx/resolve/e838603bf31387c34742a15b1140fee77c138801/";
const recognitionFiles = {
	"inference.onnx": "865649b6bdf99456597646dcca5dcc04f1cda1e66e54dde46f65a2b3b0a1cc15",
	"inference.yml": "ffacf98f1bf3341a06ec2054d34361c4838026ae40644b8cff3b117833dd16a9",
	"LICENSE": "7cee4a0f79107556a3e2db609b15655d07925497ecea3b66c21f43b58ef1616e",
	"NOTICE": "5a4a4b6c9e20d1a1be7e3a8ae6d0de82e7bbdd983d3c49404fc70c7b0e2e97e5",
};

async function prepareModelAsset(name, url, sha256) {
	const target = path.join(modelCache, name);
	const matches = (bytes) => createHash("sha256").update(bytes).digest("hex") === sha256;
	const cached = await readFile(target).catch((error) => {
		if (error.code !== "ENOENT") throw error;
	});
	if (cached && matches(cached)) return;
	const response = await fetch(url, { signal: AbortSignal.timeout(90_000) });
	if (!response.ok) throw new Error(`OCR model ${name}: HTTP ${response.status}`);
	const bytes = Buffer.from(await response.arrayBuffer());
	if (!matches(bytes)) throw new Error(`OCR model ${name}: unexpected SHA-256`);
	await writeFile(target, bytes);
}

await mkdir(modelCache, { recursive: true });
await Promise.all([
	prepareModelAsset(
		"detection.tar",
		"https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/PP-OCRv6_tiny_det_onnx_infer.tar",
		"ff6ab415b0a6e0c488550f2fb5d5046f1719848df220b2dc21b56402a65bc05d"
	),
	prepareModelAsset(
		"onnxruntime-LICENSE",
		"https://raw.githubusercontent.com/microsoft/onnxruntime/v1.24.3/LICENSE",
		"2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c"
	),
	...Object.entries(recognitionFiles).map(([name, hash]) =>
		prepareModelAsset(name, recognitionSource + name, hash)
	),
]);

await rm(outputRoot, { recursive: true, force: true });

for (const [source, relativeTarget] of assets) {
	const target = path.join(outputRoot, relativeTarget);
	await mkdir(path.dirname(target), { recursive: true });
	await cp(source, target);
}

for (const name of ["detection.tar", "LICENSE", "NOTICE", "onnxruntime-LICENSE"]) {
	await cp(path.join(modelCache, name), path.join(paddleRoot, name));
}
execFileSync(
	"tar",
	["--format=ustar", "-cf", path.join(paddleRoot, "recognition.tar"), "inference.onnx", "inference.yml"],
	{
		cwd: modelCache,
	}
);
process.stdout.write("[ocr-assets] Prepared Tesseract and PaddleOCR in public/vision\n");
