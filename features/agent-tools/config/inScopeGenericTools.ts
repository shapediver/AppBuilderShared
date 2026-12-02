import {
	GenericToolName,
	type GenericToolSettings,
} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";

/**
 * Generic tools App Builder runs for the agent.
 * Excludes `ask_user_question` and `get_metric`.
 * `ask_user_question` is only an allow/block setting: the Agent chat runs it
 * (see `isAskUserQuestionAllowed`).
 * `get_metric` stays in the agent schema so saved apps still load, and is ignored.
 */
export type InScopeGenericToolName = Exclude<
	GenericToolName,
	GenericToolName.AskUserQuestion | GenericToolName.GetMetric
>;

export const IN_SCOPE_GENERIC_TOOL_NAMES: InScopeGenericToolName[] = [
	GenericToolName.ListParameterDefinitions,
	GenericToolName.GetParameterValues,
	GenericToolName.SetParameterValues,
	GenericToolName.ListActionControls,
	GenericToolName.TriggerActionControl,
	GenericToolName.SetCamera,
	GenericToolName.GetCamera,
	GenericToolName.GetScreenshot,
	GenericToolName.GetOutput,
	GenericToolName.ListExportDefinitions,
	GenericToolName.RequestExport,
];

const IN_SCOPE_GENERIC_TOOL_NAME_SET = new Set<string>(
	IN_SCOPE_GENERIC_TOOL_NAMES,
);

export function isInScopeGenericToolName(
	name: string,
): name is InScopeGenericToolName {
	return IN_SCOPE_GENERIC_TOOL_NAME_SET.has(name);
}

export function isGenericToolSettingsFor<N extends InScopeGenericToolName>(
	settings: GenericToolSettings,
	name: N,
): settings is Extract<GenericToolSettings, {name: N}> {
	return settings.name === name;
}

type DefaultGenericToolSettings = {
	[K in InScopeGenericToolName]: Extract<GenericToolSettings, {name: K}>;
};

const DEFAULT_GENERIC_TOOL_SETTINGS: DefaultGenericToolSettings = {
	[GenericToolName.ListParameterDefinitions]: {
		name: GenericToolName.ListParameterDefinitions,
	},
	[GenericToolName.GetParameterValues]: {
		name: GenericToolName.GetParameterValues,
	},
	[GenericToolName.SetParameterValues]: {
		name: GenericToolName.SetParameterValues,
	},
	[GenericToolName.ListActionControls]: {
		name: GenericToolName.ListActionControls,
	},
	[GenericToolName.TriggerActionControl]: {
		name: GenericToolName.TriggerActionControl,
	},
	[GenericToolName.SetCamera]: {
		name: GenericToolName.SetCamera,
	},
	[GenericToolName.GetCamera]: {name: GenericToolName.GetCamera},
	[GenericToolName.GetScreenshot]: {name: GenericToolName.GetScreenshot},
	[GenericToolName.GetOutput]: {name: GenericToolName.GetOutput},
	[GenericToolName.ListExportDefinitions]: {
		name: GenericToolName.ListExportDefinitions,
	},
	[GenericToolName.RequestExport]: {name: GenericToolName.RequestExport},
};

/** Default generic-tool settings: `{name}` only. Overlay fields come from `genericTools`. */
export function defaultSettingsFor<T extends InScopeGenericToolName>(
	name: T,
): DefaultGenericToolSettings[T] {
	return DEFAULT_GENERIC_TOOL_SETTINGS[name];
}
