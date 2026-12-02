import {nameMessageSchema} from "@AppBuilderLib/features/model-state/config/importModelState.zod";
import {z} from "@AppBuilderLib/shared/lib/zod";
import {
	parameterValueSchema,
	parameterValueSchemaOptions,
} from "./listParameterDefinitions";

const setParameterUpdateSchema = z.strictObject({
	name: z
		.string()
		.describe(
			"Parameter id, internal name, or display name from list_parameter_definitions.",
		),
	sessionId: z
		.string()
		.optional()
		.describe("Optional session namespace. Omit for the main model."),
	value: parameterValueSchema.describe(
		"New value. StringList: 0-based integer index (e.g. 1 for second choice), not the label text and not {index:N}. Selection: {names: [...]} with node names from props.availableNodes of get_parameter_values.",
	),
});

export const setParameterValuesInputSchema = z.strictObject({
	updates: z
		.array(setParameterUpdateSchema)
		.describe(
			"Required array of changes. Use this field name exactly — not parameters or ids.",
		),
});

/**
 * A String parameter update that names a file in the current thread.
 * The stored value is the https URL created for that file, not the path.
 * Kept out of {@link parameterValueSchema}: reads stay plain strings, and
 * `prepareParameterStoreValue` stays synchronous.
 */
export const threadFileUrlValueSchema = z.strictObject({
	threadFile: z
		.string()
		.min(1)
		.describe(
			"Absolute path of a file in the current thread. String parameters only. The stored value is an https URL created for that file when this update is applied.",
		),
});

export type ThreadFileUrlValue = z.infer<typeof threadFileUrlValueSchema>;

export function isThreadFileUrlValue(
	value: unknown,
): value is ThreadFileUrlValue {
	return threadFileUrlValueSchema.safeParse(value).success;
}

const setParameterValueWithThreadFileSchema = z.union([
	...parameterValueSchemaOptions,
	threadFileUrlValueSchema,
]);

const setParameterUpdateWithThreadFileSchema = z.strictObject({
	name: z
		.string()
		.describe(
			"Parameter id, internal name, or display name from list_parameter_definitions.",
		),
	sessionId: z
		.string()
		.optional()
		.describe("Optional session namespace. Omit for the main model."),
	value: setParameterValueWithThreadFileSchema.describe(
		"New value. StringList: 0-based integer index (e.g. 1 for second choice), not the label text and not {index:N}. Selection: {names: [...]} with node names from props.availableNodes of get_parameter_values. String parameters also accept {threadFile: absolutePath}; the stored value is an https URL created for that file when this update is applied. A plain string is stored as itself.",
	),
});

/** Advertised only when `listTools({supportsThreadFileUrl: true})`. */
export const setParameterValuesWithThreadFileInputSchema = z.strictObject({
	updates: z
		.array(setParameterUpdateWithThreadFileSchema)
		.describe(
			"Required array of changes. Use this field name exactly — not parameters or ids.",
		),
});

export type ParameterUpdateInput = z.infer<
	typeof setParameterUpdateWithThreadFileSchema
>;
export type SetParameterValuesError = z.infer<typeof nameMessageSchema>;
/** A numeric update the slider projected onto a different value. */
export type ParameterValueAdjustment = {
	name: string;
	requested: number;
	value: number;
};
export type SetParameterValuesOutput = {
	applied: string[];
	errors: SetParameterValuesError[];
	/** Present only when at least one written value differs from the request. */
	adjustments?: ParameterValueAdjustment[];
};
