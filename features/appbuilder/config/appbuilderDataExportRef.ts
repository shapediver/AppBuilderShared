import {z} from "@AppBuilderLib/shared/lib/zod";
import type {IAppBuilderDataExportRef} from "./appbuilder";

/** Zod schema for {@link IAppBuilderDataExportRef}. Unknown keys are allowed for forward compatibility. */
const IAppBuilderDataExportRefSchema = z.object({
	type: z.literal("exportRef"),
	export: z.object({
		name: z.string().min(1),
	}),
	size: z.number(),
});

/**
 * Whether the content of the "AppBuilder" data output is a reference to an
 * export that holds the App Builder JSON (SS-10272), instead of the JSON itself.
 */
export function isAppBuilderDataExportRef(
	data: unknown,
): data is IAppBuilderDataExportRef {
	return IAppBuilderDataExportRefSchema.safeParse(data).success;
}

/**
 * Strings longer than this are App Builder JSON, never an export reference.
 * Keeps large outputs from being parsed twice.
 */
const MAX_EXPORT_REF_STRING_LENGTH = 4096;

/**
 * Returns the export reference held by the "AppBuilder" data output, if any.
 * The output content can be an object or a JSON string.
 */
export function getAppBuilderDataExportRef(
	data: unknown,
): IAppBuilderDataExportRef | undefined {
	if (typeof data === "string") {
		if (data.length > MAX_EXPORT_REF_STRING_LENGTH) return undefined;
		try {
			data = JSON.parse(data);
		} catch {
			return undefined;
		}
	}

	return isAppBuilderDataExportRef(data) ? data : undefined;
}
