import {IShapeDiverParameter} from "@AppBuilderLib/entities/parameter/config/parameter";
import type {IShapeDiverStoreParameters} from "@AppBuilderLib/entities/parameter/config/shapediverStoreParameters";
import {projectNumericSliderValue} from "@AppBuilderLib/entities/parameter/lib/numericSliderValue";
import type {
	ParameterUpdateInput,
	ParameterValueAdjustment,
	SetParameterValuesError,
	SetParameterValuesOutput,
} from "@AppBuilderLib/features/agent-tools/config/setParameterValues";
import {isThreadFileUrlValue} from "@AppBuilderLib/features/agent-tools/config/setParameterValues";
import type {ThreadFileUrlResolver} from "@AppBuilderLib/features/agent-tools/config/toolsApi";
import type {AppBuilderSetParameterValuesUpdateMode} from "@AppBuilderLib/features/appbuilder/config/appbuilder";
import {ResParameterType} from "@shapediver/sdk.geometry-api-sdk-v2";
import {findParameterByName} from "./findParameterByName";
import {isAgentSettableParameter} from "./parameterTypeKey";
import {getSelectionSettings} from "./selectionParameter";
import {prepareParameterStoreValue} from "./setParameterValueValidators/prepareParameterStoreValue";
import type {ParameterValuePrepareContext} from "./setParameterValueValidators/types";

type PrepareOneUpdateResult =
	| {
			ok: true;
			paramId: string;
			namespace: string;
			storeValue: unknown;
			adjustment?: ParameterValueAdjustment;
	  }
	| {ok: false; error: SetParameterValuesError};

type ClaimedParameter =
	| {ok: false; error: SetParameterValuesError}
	| {
			ok: true;
			parameter: IShapeDiverParameter<any>;
			paramId: string;
			namespace: string;
	  };

type ThreadFileRow = {
	paramId: string;
	namespace: string;
	name: string;
	path: string;
	parameter: IShapeDiverParameter<any>;
};

/**
 * Sync preparation context, plus the optional thread-file resolver.
 * `prepareParameterStoreValue` does not receive the resolver and cannot mint.
 * Absent `resolveThreadFileUrl` means this host has no thread files.
 * The callback returns the https URL, or throws. It has no lifetime argument.
 */
export type ApplyParameterUpdatesContext = ParameterValuePrepareContext & {
	resolveThreadFileUrl?: ThreadFileUrlResolver;
};

function finiteNumber(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string" && value.trim() !== "") {
		const parsed = Number(value);
		if (Number.isFinite(parsed)) return parsed;
	}
	return undefined;
}

function claimParameter(
	update: ParameterUpdateInput,
	defaultNamespace: string,
	getParameters: (namespace: string) => IShapeDiverParameter<any>[],
	processedIds: Set<string>,
): ClaimedParameter {
	const targetNamespace = update.sessionId ?? defaultNamespace;
	const parameter = findParameterByName(
		getParameters(targetNamespace),
		update.name,
	);

	if (!parameter) {
		return {
			ok: false,
			error: {
				name: update.name,
				message: `Parameter with id/name/displayname "${update.name}" does not exist.`,
			},
		};
	}

	const paramId = parameter.definition.id;
	if (processedIds.has(paramId)) {
		return {
			ok: false,
			error: {
				name: update.name,
				message: `Refusing to update parameter "${update.name}" twice.`,
			},
		};
	}
	processedIds.add(paramId);

	if (!isAgentSettableParameter(parameter.definition)) {
		return {
			ok: false,
			error: {
				name: update.name,
				message: `Parameter type "${parameter.definition.type}" is not supported for setting via agent tools.`,
			},
		};
	}

	return {ok: true, parameter, paramId, namespace: targetNamespace};
}

function isPlainStringParameter(parameter: IShapeDiverParameter<any>): boolean {
	return (
		parameter.definition.type === ResParameterType.STRING &&
		getSelectionSettings(parameter.definition) === undefined
	);
}

function threadFileTypeMessage(
	parameter: IShapeDiverParameter<any>,
	path: string,
): string {
	const definition = parameter.definition;
	const label = definition.displayname || definition.name;
	if (definition.type === ResParameterType.FILE) {
		return `Value ${JSON.stringify({threadFile: path})} is not valid for parameter "${label}" (File). Use upload_file_parameter, then set a file id or "".`;
	}
	return `threadFile is only valid for String parameters. "${label}" cannot store a URL for "${path}".`;
}

function mintFailureMessage(path: string, error: unknown): string {
	const thrown = error instanceof Error ? error.message : String(error);
	const withoutUrl =
		thrown.includes("://") || thrown.trim() === ""
			? "Could not create a download URL."
			: thrown;
	return withoutUrl.includes(path) ? withoutUrl : `${withoutUrl} (${path})`;
}

function isHttpsUrl(value: string): boolean {
	try {
		return new URL(value).protocol === "https:";
	} catch {
		return false;
	}
}

function prepareOneUpdate(
	update: ParameterUpdateInput,
	claimed: Extract<ClaimedParameter, {ok: true}>,
	context: ParameterValuePrepareContext,
): PrepareOneUpdateResult {
	const {parameter, paramId, namespace} = claimed;
	if (isThreadFileUrlValue(update.value)) {
		return {
			ok: false,
			error: {
				name: update.name,
				message: `Thread file URLs are not available for "${update.value.threadFile}".`,
			},
		};
	}
	const prepared = prepareParameterStoreValue(
		parameter,
		update.value,
		context,
	);
	if (!prepared.success) {
		return {
			ok: false,
			error: {name: update.name, message: prepared.message},
		};
	}

	const requested = finiteNumber(prepared.storeValue);
	if (requested !== undefined) {
		const projected = projectNumericSliderValue(
			parameter.definition,
			requested,
		);
		if (projected !== undefined && projected !== requested) {
			return {
				ok: true,
				paramId,
				namespace,
				storeValue: projected,
				adjustment: {
					name: update.name,
					requested,
					value: projected,
				},
			};
		}
	}

	return {
		ok: true,
		paramId,
		namespace,
		storeValue: prepared.storeValue,
	};
}

async function storeThreadFileUrl(
	row: ThreadFileRow,
	resolve: ThreadFileUrlResolver,
): Promise<
	{ok: true; storeValue: string} | {ok: false; error: SetParameterValuesError}
> {
	let url: string;
	try {
		url = await resolve(row.path);
	} catch (error) {
		return {
			ok: false,
			error: {name: row.name, message: mintFailureMessage(row.path, error)},
		};
	}
	if (typeof url !== "string" || !isHttpsUrl(url)) {
		return {
			ok: false,
			error: {
				name: row.name,
				message: `Could not create an https download URL for "${row.path}".`,
			},
		};
	}
	if (!row.parameter.actions.isValid(url, false)) {
		const label =
			row.parameter.definition.displayname || row.parameter.definition.name;
		return {
			ok: false,
			error: {
				name: row.name,
				message: `Download URL was rejected for parameter "${label}" (${row.path}).`,
			},
		};
	}
	return {ok: true, storeValue: url};
}

/**
 * Validate each update, mint accepted thread-file URLs, then batch-write once.
 * Does not apply the agent parameter filter — any live param in the namespace can be set.
 *
 * `updateMode` `"partial"` (default) writes the valid updates and still
 * returns every error. `"complete"` writes nothing when any update fails,
 * and a failure in the first pass mints nothing.
 * `{threadFile}` is accepted only for a plain String parameter.
 * A string value is stored as that string. `context.resolveThreadFileUrl`
 * returns the https URL stored for an accepted thread-file row.
 */
export async function applyParameterUpdates(
	defaultNamespace: string,
	getParameters: (namespace: string) => IShapeDiverParameter<any>[],
	updates: ParameterUpdateInput[],
	batchUpdate: IShapeDiverStoreParameters["batchParameterValueUpdate"],
	updateMode: AppBuilderSetParameterValuesUpdateMode = "partial",
	context: ApplyParameterUpdatesContext = {},
): Promise<SetParameterValuesOutput> {
	const errors: SetParameterValuesError[] = [];
	const adjustments: ParameterValueAdjustment[] = [];
	const valuesByNamespace: Record<string, Record<string, unknown>> = {};
	const processedIds = new Set<string>();
	const pending: ThreadFileRow[] = [];

	for (const update of updates) {
		const claimed = claimParameter(
			update,
			defaultNamespace,
			getParameters,
			processedIds,
		);
		if (!claimed.ok) {
			errors.push(claimed.error);
			continue;
		}
		if (isThreadFileUrlValue(update.value)) {
			const path = update.value.threadFile;
			if (!isPlainStringParameter(claimed.parameter)) {
				errors.push({
					name: update.name,
					message: threadFileTypeMessage(claimed.parameter, path),
				});
				continue;
			}
			if (!context.resolveThreadFileUrl) {
				errors.push({
					name: update.name,
					message: `Thread file URLs are not available for "${path}".`,
				});
				continue;
			}
			pending.push({
				paramId: claimed.paramId,
				namespace: claimed.namespace,
				name: update.name,
				path,
				parameter: claimed.parameter,
			});
			continue;
		}

		const prepared = prepareOneUpdate(update, claimed, context);
		if (!prepared.ok) {
			errors.push(prepared.error);
			continue;
		}
		(valuesByNamespace[prepared.namespace] ??= {})[prepared.paramId] =
			prepared.storeValue;
		if (prepared.adjustment) adjustments.push(prepared.adjustment);
	}

	if (updateMode === "complete" && errors.length > 0) {
		return {applied: [], errors};
	}

	const resolve = context.resolveThreadFileUrl;
	if (resolve) {
		for (const row of pending) {
			const minted = await storeThreadFileUrl(row, resolve);
			if (!minted.ok) {
				errors.push(minted.error);
				continue;
			}
			(valuesByNamespace[row.namespace] ??= {})[row.paramId] =
				minted.storeValue;
		}
	}

	const blockAll = updateMode === "complete" && errors.length > 0;
	const applied = blockAll
		? []
		: Object.values(valuesByNamespace).flatMap(Object.keys);
	if (!blockAll && applied.length > 0) {
		await batchUpdate(valuesByNamespace);
	}

	return {
		applied,
		errors,
		...(blockAll || adjustments.length === 0 ? {} : {adjustments}),
	};
}
