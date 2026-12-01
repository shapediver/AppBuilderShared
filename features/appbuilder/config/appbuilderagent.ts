import type {
	IAppBuilderActionDefinition,
	IAppBuilderControlActionRef,
} from "./appbuilder";
import {AppBuilderActionType} from "./appBuilderActionType";
import type {JsonValue} from "./jsonValue";

/** Names of generic tool definitions */
export enum GenericToolName {
	ListParameterDefinitions = "list_parameter_definitions",
	GetParameterValues = "get_parameter_values",
	SetParameterValues = "set_parameter_values",
	ListActionControls = "list_action_controls",
	TriggerActionControl = "trigger_action_control",
	SetCamera = "set_camera",
	GetCamera = "get_camera",
	GetScreenshot = "get_screenshot",
	AskUserQuestion = "ask_user_question",
	/**
	 * Kept so saved agent JSON that names this tool still validates.
	 * The tool is not exposed. Read outputs with {@link GenericToolName.GetOutput}.
	 */
	GetMetric = "get_metric",
	GetOutput = "get_output",
	ListExportDefinitions = "list_export_definitions",
	RequestExport = "request_export",
}

/** Agent-specific reference for a parameter */
export interface IAgentParameterRef {
	/** Id or name or displayname of the referenced parameter (in that order). */
	name: string;

	/** Optional id of the session the referenced parameter belongs to. */
	sessionId?: string;

	/**
	 * Optional description of the parameter, providing further context to the agent.
	 */
	description?: string;
}

/** Agent-specific reference for an export. Same fields as {@link IAgentParameterRef}. */
export interface IAgentExportRef {
	/** Id or name or displayname of the referenced export (in that order). */
	name: string;

	/** Optional id of the session the referenced export belongs to. */
	sessionId?: string;

	/**
	 * Optional description of the export, providing further context to the agent.
	 */
	description?: string;
}

/**
 * Agent-specific reference for an action control.
 */
export interface IAgentActionControlRef {
	/**
	 * Id or label (in that order) of the action control that should be referenced.
	 * This considers all action controls available anywhere in the App Builder
	 * output, which are part of some controls widget.
	 * @see IAppBuilderWidgetPropsControls
	 * @see IAppBuilderControlActionRef
	 */
	name?: string;

	/**
	 * Optional embedded action control definition.
	 * If this is provided, the @see IAgentActionControlRef.name property will be ignored.
	 */
	action?: Required<Pick<IAppBuilderControlActionRef, "id">> &
		IAppBuilderControlActionRef;

	/**
	 * Optional description of the action, providing further context to the agent.
	 */
	description?: string;
}

type FilterValue = "include" | "exclude";

export type ListParameterDefinitionsToolSettings = {
	name: GenericToolName.ListParameterDefinitions;

	/**
	 * Optional list of parameters that should be exposed to the agent.
	 * In case this list is not provided, parameters will be filtered
	 * based on the @see ListParameterDefinitionsToolSettings.filter property.
	 */
	parameters?: IAgentParameterRef[];

	/**
	 * Optional filter for parameters that should be exposed to the agent.
	 * This property is ignored if the @see ListParameterDefinitionsToolSettings.parameters property is provided.
	 */
	filter?: {
		/**
		 * Whether to include parameters whose "hidden" property is true.
		 * Defaults to "exclude" if not provided.
		 * @see https://help.shapediver.com/doc/inputs-and-outputs#Hiding-inputs-by-default
		 */
		hidden?: FilterValue;
		/**
		 * Whether to include parameters that are currently not exposed in the UI.
		 * We define "not exposed in the UI" as "referenced by some parameter control or accordion widget".
		 * This filter applies on top of the "hidden" filter.
		 * Defaults to "include" if not provided.
		 */
		invisible?: FilterValue;
		/**
		 * Which sessions' parameters should be exposed to the agent.
		 * If not provided, parameters of the controller session will be exposed.
		 */
		sessionIds?: string[];
	};
};

export type GetParameterValuesToolSettings = {
	name: GenericToolName.GetParameterValues;
};

export type SetParameterValuesToolSettings = {
	name: GenericToolName.SetParameterValues;
};

/**
 * The "list_actions" tool is used to expose a list of action controls to the agent.
 *
 * It's important to note the distinction between "action controls" and "actions".
 * Action controls are the UI elements that trigger actions, while actions are the
 * underlying operations that can be performed.
 *
 * The "list_actions" tool allows you to specify which action *controls* should be
 * available to the agent, either by providing a list of specific action controls or
 * by applying filters to determine which actions should be exposed.
 *
 * Depending on the type of action definition underlying the action control,
 * triggering the action might show a UI element to the user (e.g., a modal dialog
 * asking the user to paste a model state ID or URL).
 *
 * If we want to allow the agent to make use of underlying actions without showing
 * a UI element to the user, we can define and implement further generic tools
 * (e.g. "import_model_state"), or use specific tool definitions.
 * @see IAppBuilderAgent.specificTools
 */
export type ListActionControlsToolSettings = {
	name: GenericToolName.ListActionControls;

	/**
	 * Optional list of actions that should be exposed to the agent.
	 * In case this list is not provided, actions will be filtered
	 * based on the @see ListActionControlsToolSettings.filter property. The filter
	 * will be applied to all actions available anywhere in the App Builder
	 * output, as well as to actions available via default toolbars.
	 */
	actions?: IAgentActionControlRef[];

	/**
	 * Optional filter for actions that should be exposed to the agent.
	 * This property is ignored if the @see ListActionControlsToolSettings.actions property is provided.
	 */
	filter?: {
		/**
		 * The types of actions that should be exposed to the agent.
		 * Defaults to {@link DefaultListActionControlType}.
		 */
		types?: AppBuilderActionType[];
	};
};

export type TriggerActionControlToolSettings = {
	name: GenericToolName.TriggerActionControl;
};

export type SetCameraToolSettings = {
	name: GenericToolName.SetCamera;
};

export type GetCameraToolSettings = {
	name: GenericToolName.GetCamera;
};

export type GetScreenshotToolSettings = {
	name: GenericToolName.GetScreenshot;
};

export type AskUserQuestionToolSettings = {
	name: GenericToolName.AskUserQuestion;
};

export type GetMetricToolSettings = {
	name: GenericToolName.GetMetric;
};

export type GetOutputToolSettings = {
	name: GenericToolName.GetOutput;
};

/**
 * Exports exposed to the agent.
 * When `exports` is present, including `[]`, it is the allow-list and `filter` is ignored.
 * An empty list exposes no exports.
 * When `exports` is absent, hidden defaults to "exclude", sessionIds defaults to the
 * controller session, and only download exports are listed.
 */
export type ListExportDefinitionsToolSettings = {
	name: GenericToolName.ListExportDefinitions;

	/**
	 * Optional list of exports that should be exposed to the agent.
	 * In case this list is not provided, exports will be filtered
	 * based on the @see ListExportDefinitionsToolSettings.filter property.
	 */
	exports?: IAgentExportRef[];

	/**
	 * Optional filter for exports that should be exposed to the agent.
	 * This property is ignored if the @see ListExportDefinitionsToolSettings.exports property is provided.
	 */
	filter?: {
		/**
		 * Only "download" is valid. Omit it for the same result.
		 * Email, shapeways, and unknown types are never listed.
		 */
		type?: "download";
		/**
		 * Whether to include exports whose "hidden" property is true.
		 * Defaults to "exclude" if not provided.
		 */
		hidden?: FilterValue;
		/**
		 * Which sessions' exports should be exposed to the agent.
		 * If not provided, exports of the controller session will be exposed.
		 */
		sessionIds?: string[];
	};
};

export type RequestExportToolSettings = {
	name: GenericToolName.RequestExport;
};

export type GenericToolSettings =
	| ListParameterDefinitionsToolSettings
	| GetParameterValuesToolSettings
	| SetParameterValuesToolSettings
	| ListActionControlsToolSettings
	| TriggerActionControlToolSettings
	| SetCameraToolSettings
	| GetCameraToolSettings
	| GetScreenshotToolSettings
	| AskUserQuestionToolSettings
	| GetMetricToolSettings
	| GetOutputToolSettings
	| ListExportDefinitionsToolSettings
	| RequestExportToolSettings;

/**
 * Settings of a tool to be executed remotely, typically by an API call,
 * the Agent2Agent protocol, model context protocol (MCP), etc.
 * To be defined.
 */
export interface RemoteToolExecutionSettings {}

export interface SpecificToolSettings {
	/** Name of the tool. Use snake case. */
	name: string;

	/** Optional description of the tool, providing context to the agent. */
	description?: string;

	/**
	 * JSON Schema for the tool call.
	 * Passed through to the agent as inputSchema.
	 * The call is validated against this schema before the action runs.
	 */
	inputSchema: Record<string, JsonValue>;

	/**
	 * Optional action that runs when the tool is triggered.
	 * Information about this action is not exposed to the agent.
	 * Several steps are an executeActions action.
	 * A value from the tool call can be mapped onto setParameterValue and
	 * setParameterValues, including inside executeActions, using the "agentTool"
	 * parameter value source.
	 * @see IAppBuilderParameterValueSourcePropsAgentTool
	 * @see IAppBuilderActionPropsExecuteActions
	 *
	 * A missing action fails with `{ success: false, message: "no action" }`.
	 * The action's own failure is returned as `{ success: false, message }`.
	 * When the action is executeActions, mode "parallel" (the default) still
	 * runs its sibling actions, and mode "sequential" stops at the first nested
	 * failure. Actions that already ran stay applied.
	 *
	 * setParameterValues `updateMode` defaults to "partial": an invalid
	 * value does not block the other values in that same action. Valid values
	 * are written, then the action fails with the first error message.
	 * "complete" leaves every value in that action unchanged, then fails
	 * the same way. A write happens only when every value is valid.
	 * @see IAppBuilderActionPropsSetParameterValues
	 */
	action?: IAppBuilderActionDefinition;

	/**
	 * Optional remote execution settings for the tool.
	 * Not implemented. Ignored.
	 */
	remoteExecution?: RemoteToolExecutionSettings;
}

/**
 * Definition of an agent that can be used with App Builder.
 */
export interface IAppBuilderAgent {
	/** Unique identifier of the agent. */
	id: string;

	/** Display name of the agent (exposed to the user). */
	name: string;

	/** The agent's system prompt. */
	message: string;

	/**
	 * Optional name of the settings profile to use for this agent.
	 * Leave empty to use the default profile.
	 */
	profileName?: string;

	/**
	 * Boolean indicating whether all available generic tools shall be exposed
	 * using their default settings.
	 * Default is true.
	 * If this is set to true, settings for individual generic tools can be overridden by
	 * including them in the genericTools property.
	 * If this is set to false, only the generic tools included in the genericTools
	 * property will be available to the agent.
	 */
	useGenericToolDefaults?: boolean;

	/** Settings of the generic tools that should be available to the agent. */
	genericTools?: GenericToolSettings[];

	/** Definition of specific tools that should be available to the agent. */
	specificTools?: SpecificToolSettings[];
}
