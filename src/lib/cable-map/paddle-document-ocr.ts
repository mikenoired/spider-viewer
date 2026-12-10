import { PaddleOCR } from "@paddleocr/paddleocr-js";

import type { RecognizedTextLine } from "@/lib/installation-photo/recognition";

const assets = "/vision/paddle-0.4.2/";

export async function createPaddleDocumentOcr() {
	const worker = new Worker(`${assets}worker.js`, { type: "module" });
	try {
		const ocr = await PaddleOCR.create({
			worker: { createWorker: () => worker },
			ortOptions: { backend: "wasm", wasmPaths: assets, numThreads: 1 },
			textDetectionModelName: "PP-OCRv6_tiny_det",
			textDetectionModelAsset: { url: `${assets}detection.tar` },
			textRecognitionModelName: "PP-OCRv6_tiny_rec",
			textRecognitionModelAsset: { url: `${assets}recognition.tar` },
		});
		return {
			async recognize(canvas: HTMLCanvasElement): Promise<RecognizedTextLine[]> {
				const [result] = await ocr.predict(canvas, {
					textDetLimitType: "max",
					textDetLimitSideLen: 1920,
					textRecScoreThresh: 0.4,
				});
				return (result?.items ?? []).map(({ poly, score, text }) => {
					const xs = poly.map(([x]) => x);
					const ys = poly.map(([, y]) => y);
					const left = Math.min(...xs);
					const top = Math.min(...ys);
					return {
						text,
						confidence: score * 100,
						boundingBox: { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top },
					};
				});
			},
			dispose: () => worker.terminate(),
		};
	} catch (error) {
		worker.terminate();
		throw error;
	}
}
