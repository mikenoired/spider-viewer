export const importCommentMaxLength = 4000;

export function readImportComment(formData: FormData) {
	const value = formData.get("importComment");
	if (value === null) return "";
	if (typeof value !== "string" || value.trim().length > importCommentMaxLength) {
		throw new Error(`Введите комментарий длиной до ${importCommentMaxLength} символов.`);
	}
	return value.trim();
}
