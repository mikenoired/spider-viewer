import { beforeEach, describe, expect, it, mock } from "bun:test";

import * as Xlsx from "xlsx";

import type * as CableImport from "./import.server";

const mocks = { from: mock(), select: mock(), ensureCanonicalCableBase: mock() };
mock.module("@/lib/db", () => ({ getDb: () => ({ select: mocks.select }) }));
const importServer = await import("./import.server");
mock.module("./import.server", () => ({
	...(importServer as typeof CableImport),
	ensureCanonicalCableBase: mocks.ensureCanonicalCableBase,
}));

const { getCableExternalKey } = await import("./import.server");
const { analyzeCableTaskListFromFormData } = await import("./task-workflow.server");

beforeEach(() => {
	mock.clearAllMocks();
	mocks.select.mockReturnValue({ from: mocks.from });
});

describe("task list analysis", () => {
	it("returns matched links with warnings and unsupported sheet notifications to the importer", async () => {
		const cable = {
			id: "cable-1",
			cableLabel: "1BV13-200 КВВГЭнг(А)-FRLS 4х1,5",
			cableMarking: "1BV13-200",
			cableJournal: "А-218495",
			cableNumber: "1.0001",
			fromRoom: "АЭ607/1",
			toRoom: "АЭ052",
		};
		mocks.from.mockResolvedValue([{ ...cable, externalKey: getCableExternalKey(cable) }]);
		const workbook = Xlsx.utils.book_new();
		Xlsx.utils.book_append_sheet(
			workbook,
			Xlsx.utils.aoa_to_sheet([
				["Кабель", "Журнал", "Номер", "Откуда", "Куда"],
				["1bv13-200", "Другой журнал", "1.0001", "АЭ607/1", "АЭ052"],
				["11bv13-200"],
			]),
			"ЭЦ"
		);
		Xlsx.utils.book_append_sheet(
			workbook,
			Xlsx.utils.aoa_to_sheet([
				["KKS", "Кабель", "Кабель"],
				["KKS-1", "CABLE-1", "CABLE-2"],
			]),
			"Пуск"
		);
		const formData = new FormData();
		formData.set(
			"file",
			new File([Xlsx.write(workbook, { type: "buffer", bookType: "xlsx" })], "priority.xlsx", {
				type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
			})
		);
		const result = await analyzeCableTaskListFromFormData(formData, {
			id: "user-1",
			login: "tester",
			role: "user",
			department: "tai",
		});
		expect(result).toMatchObject({
			totalCount: 2,
			matchedCount: 1,
			missing: ["11bv13-200"],
			ambiguous: [],
			documentReview: [],
			warnings: [
				{
					cableId: "cable-1",
					cableLabel: cable.cableLabel,
					differences: [{ field: "Журнал", source: "Другой журнал", matched: "А-218495" }],
				},
			],
			skippedSheets: [{ sheetName: "Пуск", cablePositionCount: 2 }],
		});
		expect(mocks.ensureCanonicalCableBase).toHaveBeenCalledTimes(1);
		expect(mocks.select.mock.calls[0][0]).toHaveProperty("cableMarking");
		expect(mocks.select.mock.calls[0][0]).toHaveProperty("fromRoom");
	});

	it("offers scan corrections without counting them as matches or changing ambiguous rows", async () => {
		const markings = [
			"1HX98K176",
			"1HX98K177",
			"11HX98K177",
			"1HX98K178",
			"11HX98K178",
			"11HX98K178",
			"1HX98K179",
			"1HX98K179",
		];
		mocks.from.mockResolvedValue(
			markings.map((label, index) => {
				const cable = {
					id: `cable-${index}`,
					cableLabel: label,
					cableMarking: label,
					cableJournal: "Журнал",
					cableNumber: String(index),
					fromRoom: `Room ${index}`,
					toRoom: "",
				};
				return { ...cable, externalKey: getCableExternalKey(cable) };
			})
		);
		const formData = new FormData();
		formData.set("file", new File(["%PDF-"], "scan.pdf", { type: "application/pdf" }));
		formData.set(
			"reviewedRows",
			JSON.stringify([
				{ page: 1, cableLabel: "11HX98K177" },
				{ page: 2, cableLabel: "11нх98к176" },
				{ page: 2, cableLabel: "11HX98K178" },
				{ page: 3, cableLabel: "11HX98K179", fromRoom: "Room 6" },
				{ page: 3, cableLabel: "111HX98K176" },
				{ page: 4, cableLabel: "2HX98K180" },
			])
		);
		const result = await analyzeCableTaskListFromFormData(formData, {
			id: "user-1",
			login: "tester",
			role: "user",
			department: "skm",
		});
		expect(result).toMatchObject({
			totalCount: 6,
			matchedCount: 1,
			missing: ["11нх98к176", "11HX98K179", "111HX98K176", "2HX98K180"],
			ambiguous: ["11HX98K178"],
			allowedStages: ["in_progress"],
		});
		expect(result.documentReview).toEqual([
			{ rowIndex: 2, suggestedLabel: "1нх98к176" },
			{ rowIndex: 3, suggestedLabel: null },
			{ rowIndex: 4, suggestedLabel: null },
			{ rowIndex: 5, suggestedLabel: null },
			{ rowIndex: 6, suggestedLabel: null },
		]);
	});

	it("keeps all scan review rows beyond the preview summary limit", async () => {
		mocks.from.mockResolvedValue([]);
		const formData = new FormData();
		formData.set("file", new File(["%PDF-"], "scan.pdf", { type: "application/pdf" }));
		formData.set(
			"reviewedRows",
			JSON.stringify(Array.from({ length: 101 }, (_, index) => ({ page: 1, cableLabel: `1HX98K${index}` })))
		);
		const result = await analyzeCableTaskListFromFormData(formData, {
			id: "user-1",
			login: "tester",
			role: "user",
			department: "skm",
		});
		expect(result.missing).toHaveLength(100);
		expect(result.documentReview).toEqual(
			Array.from({ length: 101 }, (_, index) => ({ rowIndex: index + 1, suggestedLabel: null }))
		);
	});
});
