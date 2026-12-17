import type { GraphBucketView } from "@/lib/cable-map/shared";

export const sectionRoomGrid =
	"grid w-full grid-cols-[minmax(0,1fr)_40px_96px_14px] items-center gap-1.5 px-1.5 text-left [&>:nth-child(2)]:text-center";

export const shaftPalette = {
	0: {
		line: "#111827",
		fill: "#6b7280",
	},
	1: {
		line: "#0f84db",
		fill: "#1ea7fd",
	},
	2: {
		line: "#4b9a11",
		fill: "#71c71a",
	},
	3: {
		line: "#ea580c",
		fill: "#ff7a00",
	},
	4: {
		line: "#991b1b",
		fill: "#b1003c",
	},
} as const satisfies Record<
	GraphBucketView["shaft"],
	{
		line: string;
		fill: string;
	}
>;

export const boardColumnWidths = [252, 96, 320, 112, 320, 96, 252] as const;
export const boardColumns = boardColumnWidths.map((width) => `${width}px`).join(" ");
export const boardWidth = boardColumnWidths.reduce((total, width) => total + width, 0);
export const dirtyPathColumnStart = boardColumnWidths.slice(0, 2).reduce((total, width) => total + width, 0);
export const cleanPathColumnStart = boardColumnWidths.slice(0, 4).reduce((total, width) => total + width, 0);
export const pathColumnWidth = boardColumnWidths[2];
export const bandBorderThickness = 2;
export const shaftCapInset = 4;
export const pdfRowVerticalInset = 16;
export const minPdfRowHeight = 140;
export const pdfRoomGridColumns = 2;
export const pdfRoomLineHeight = 16;
export const pdfRoomRowGap = 4;
export const pdfRoomBlockVerticalPadding = 44;
export const pdfRoomCharsPerLine = 5;
export const pdfPriorityRoomCharsPerLine = 4;
export const pdfPriorityRoomVerticalChrome = 26;
export const manualRoomItemVerticalChrome = 14;
export const manualRoomItemCharsPerLine = 6;
export const manualRoomItemHeight = 30;
export const manualRoomItemGap = 4;
export const manualRoomBlockVerticalPadding = 20;
export const manualRoomActionGap = 8;
export const manualRoomActionHeight = 50;
export const manualRoomPlaceholderHeight = 140;

const levelValuePattern = /^-?\d+(?:,\d+)?$/;
const zonePriority = new Map<string, number>([
	["ГЗ", 0],
	["ЧЗ", 1],
	["ГО", 2],
	["МЗ", 3],
	["РДЭС", 4],
]);

export function isLevelValue(level: string) {
	return levelValuePattern.test(level);
}

export function getZonePriority(zone: string) {
	return zonePriority.get(zone) ?? 99;
}

function estimateWrappedLineCount(text: string, charsPerLine: number) {
	const trimmed = text.trim();

	if (!trimmed) {
		return 1;
	}

	const tokens = trimmed.match(/[^\s/-]+[\s/-]*|[\s/-]+/g) ?? [trimmed];
	let lines = 1;
	let currentLength = 0;

	for (const token of tokens) {
		if (currentLength > 0 && currentLength + token.length <= charsPerLine) {
			currentLength += token.length;
			continue;
		}

		if (currentLength > 0) {
			lines += 1;
			currentLength = 0;
		}

		if (token.length <= charsPerLine) {
			currentLength = token.length;
			continue;
		}

		const extraLines = Math.ceil(token.length / charsPerLine) - 1;
		lines += extraLines;
		currentLength = token.length % charsPerLine || charsPerLine;
	}

	return lines;
}

export function getPdfRoomGridRowCount(roomCount: number) {
	return Math.max(1, Math.ceil(roomCount / pdfRoomGridColumns));
}

export function getPdfImportedRoomBlockHeight(importedRoomCount: number) {
	const roomRows = getPdfRoomGridRowCount(importedRoomCount);

	return roomRows * pdfRoomLineHeight + (roomRows - 1) * pdfRoomRowGap + pdfRoomBlockVerticalPadding;
}

export function formatMapRoomLabel(roomName: string) {
	return roomName.length > 15 ? `${roomName.slice(0, 15)}...` : roomName;
}

export function getPdfImportedRoomBlockHeightForRooms(
	rooms: Array<{ roomName: string; priorityAuthors: string[] }>
) {
	if (rooms.length === 0) {
		return getPdfImportedRoomBlockHeight(0);
	}

	const getRoomHeight = (room: { roomName: string; priorityAuthors: string[] }) => {
		const displayedName = formatMapRoomLabel(room.roomName);
		const hasPriority = room.priorityAuthors.length > 0;
		const lines = estimateWrappedLineCount(
			displayedName,
			hasPriority ? pdfPriorityRoomCharsPerLine : pdfRoomCharsPerLine
		);

		return lines * pdfRoomLineHeight + (hasPriority ? pdfPriorityRoomVerticalChrome : 0);
	};

	let rowsHeight = 0;
	let rowCount = 0;

	for (let index = 0; index < rooms.length; index += pdfRoomGridColumns) {
		const left = getRoomHeight(rooms[index]!);
		const rightRoom = rooms[index + 1];
		const right = rightRoom ? getRoomHeight(rightRoom) : 0;
		rowsHeight += Math.max(left, right);
		rowCount += 1;
	}

	return rowsHeight + Math.max(0, rowCount - 1) * pdfRoomRowGap + pdfRoomBlockVerticalPadding;
}

export function getPdfManualRoomBlockHeight(manualRoomCount: number) {
	if (manualRoomCount <= 0) {
		return manualRoomPlaceholderHeight;
	}

	return (
		manualRoomCount * manualRoomItemHeight +
		(manualRoomCount - 1) * manualRoomItemGap +
		manualRoomBlockVerticalPadding +
		manualRoomActionGap +
		manualRoomActionHeight
	);
}

export function getPdfManualRoomBlockHeightForRooms(rooms: Array<{ roomName: string }>) {
	if (rooms.length === 0) {
		return manualRoomPlaceholderHeight;
	}

	const itemsHeight = rooms.reduce(
		(total, room) =>
			total +
			manualRoomItemVerticalChrome +
			estimateWrappedLineCount(room.roomName, manualRoomItemCharsPerLine) * pdfRoomLineHeight,
		0
	);

	return (
		itemsHeight +
		(rooms.length - 1) * manualRoomItemGap +
		manualRoomBlockVerticalPadding +
		manualRoomActionGap +
		manualRoomActionHeight
	);
}
