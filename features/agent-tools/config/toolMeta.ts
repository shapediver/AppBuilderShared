import {GenericToolName} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import {AGENT_METRIC_OUTPUT_NAME} from "./getOutput";
import type {InScopeGenericToolName} from "./inScopeGenericTools";

export type AgentToolMeta = {
	description: string;
	annotations: {
		readOnlyHint: boolean;
	};
};

export const AGENT_TOOL_META: Record<InScopeGenericToolName, AgentToolMeta> = {
	[GenericToolName.ListParameterDefinitions]: {
		description:
			"Read configurator parameters before changing anything. " +
			"Call with no arguments. Which parameters appear is agent settings, not a tool argument. " +
			"Returns { parameters: [...], errors?: [{ name, message }] } with id, name, namespace (session id), type, settable, choices/min/max/step, settings, currentValue, and description when the agent settings provide one. " +
			"step is the slider step for Float, Int, Even, and Odd. " +
			"settable=false means read-only via set_parameter_values (unsupported type). " +
			"File parameters are settable. format lists the MIME types, or [] when the definition has none. max is the maximum size in bytes, or null when the definition has none. " +
			"Selection parameters have type Interaction and settings { type: 'selection', props: { minimumSelection, maximumSelection } } (number of nodes to select); values are {names: string[]}. " +
			"Their selectable node names are not listed here: read props.availableNodes with get_parameter_values. " +
			"Trust type over display name (e.g. name Color may still be StringList).",
		annotations: {readOnlyHint: true},
	},
	[GenericToolName.GetParameterValues]: {
		description:
			"Read current values of configurator parameters exposed to the agent. " +
			"Input: { names?: string[], namespace?: string }. " +
			"Omit names to read all exposed parameters; names match id, name, or displayname. " +
			"Omit namespace for no extra session filter (agent definition still applies). " +
			"Returns { values: [{ id, name, displayname, namespace, currentValue, props? }], errors?: [{ name, message }] }. " +
			"props is type-specific live state, only for some types. Selection parameters: { type: 'Interaction', settings: { type: 'selection' }, availableNodes } with the node names that can currently be selected; they change with the model, so read them again after parameter changes. " +
			"Unknown names are listed in errors; found names still appear in values. " +
			"On invalid input, returns { values: [], errors: [{ name: '*', message }] }.",
		annotations: {readOnlyHint: true},
	},
	[GenericToolName.SetParameterValues]: {
		description:
			"Change configurator parameters. " +
			"Input shape: { updates: [{ name, value }] } — use updates and name, not parameters/id. " +
			"Value rules: Bool=boolean; Int/Float/Even/Odd=number in range, written as the slider value (step, decimal places, or nearest mark); String=text; " +
			"StringList=0-based integer index only (1 = second choice), never the label and never {index:N}; " +
			"Color={red,green,blue,alpha} 0-255; " +
			'File=a file id or "" to clear, and this call does not upload a file. ' +
			"selection (Interaction)={names:[...]} with unique node names from props.availableNodes of get_parameter_values, count within settings.props minimumSelection/maximumSelection ({names:[]} clears when minimumSelection is 0). " +
			"Returns { applied: string[], errors: [{ name, message }], adjustments?: [{ name, requested, value }] }. " +
			"adjustments lists numbers that were snapped. Valid updates still apply when others fail.",
		annotations: {readOnlyHint: false},
	},
	[GenericToolName.ListActionControls]: {
		description:
			"List action controls the agent may trigger. " +
			"Call with no arguments. Which actions appear is agent settings, not a tool argument. " +
			"Returns { actions: [{ id, name, type, description? }], errors?: [{ name, message }] }. " +
			"Use name with trigger_action_control.",
		annotations: {readOnlyHint: true},
	},
	[GenericToolName.TriggerActionControl]: {
		description:
			"Run an action control without mounting App Builder UI. " +
			"Input: { name } — id or name from list_action_controls. " +
			"Success: { success: true, props? }. addToCart props are {modelStateId, cartItemId}. executeActions props are {results} of nested replies. Other actions omit props. " +
			"Failure: { success: false, message }. " +
			"Unsupported action types return message 'not supported'.",
		annotations: {readOnlyHint: false},
	},
	[GenericToolName.SetCamera]: {
		description:
			"Set the active viewport camera. " +
			"Input fields are optional: { position?: [x,y,z], target?: [x,y,z], type?, fov?, direction?, id?, name? }. " +
			"Omit id and name to update the active camera. With neither, a different type creates a camera of that type. An id or name selects that camera. " +
			"Uses the main viewport. " +
			"Success: { success: true }. Failure: { success: false, message } (e.g. Viewport not found).",
		annotations: {readOnlyHint: false},
	},
	[GenericToolName.GetCamera]: {
		description:
			"Read the active viewport camera. " +
			"Call with no arguments. Uses the main viewport. " +
			"Success: { success: true, camera } with id, type, position [x,y,z], target [x,y,z], and fov or direction. " +
			"camera is the App Builder camera document. " +
			"Failure: { success: false, message } (e.g. Viewport not found).",
		annotations: {readOnlyHint: true},
	},
	[GenericToolName.GetScreenshot]: {
		description:
			"Capture a screenshot of the 3D viewport as a data URL. " +
			'Input: { contentType?: "image/png" | "image/jpeg", quality?: 0-1, resolution?: {width, height} }. ' +
			"All fields optional; omit them for the current viewport. Uses the main viewport. " +
			"Success: { success: true, image_url } with a data URL. Failure: { success: false, message }.",
		annotations: {readOnlyHint: true},
	},
	[GenericToolName.GetOutput]: {
		description:
			"Read one model output by id, name, or displayname. " +
			"Input: { output, namespace? }. output is required. " +
			"Omit namespace to read the controller session. " +
			`The model's ${AGENT_METRIC_OUTPUT_NAME} data output, when present, is read with output "${AGENT_METRIC_OUTPUT_NAME}". ` +
			"If the output exists: { found: true, content } where content is the latest output content. " +
			"If missing: { found: false }.",
		annotations: {readOnlyHint: true},
	},
	[GenericToolName.ListExportDefinitions]: {
		description:
			"List the download exports the agent settings expose. " +
			"Call with no arguments. " +
			"Each entry includes name, and includes uid and displayname when the export has them. " +
			"This tool does not run an export.",
		annotations: {readOnlyHint: true},
	},
	[GenericToolName.RequestExport]: {
		description:
			"Run one exposed download export. " +
			"Input: { name, sessionId? }. name matches uid, then displayname, then name. " +
			"Omit sessionId for the controller session. An empty sessionId stays empty. " +
			"Success: { success: true, version, uid?, name, displayname?, count, files: [{ filename, size?, contentType? }], message? }. " +
			"Failure: { success: false, message }. " +
			"Does not return file bytes.",
		annotations: {readOnlyHint: false},
	},
};

/**
 * Appended to `set_parameter_values` only when `listTools` is called with
 * `{supportsThreadFileUrl: true}`. Other hosts keep {@link AGENT_TOOL_META}.
 */
export const SET_PARAMETER_VALUES_THREAD_FILE_NOTE =
	"A String parameter also accepts value {threadFile: absolutePath} for a file in the current thread. " +
	"The stored value is an https URL created for that file on this call and valid for 3600 seconds. " +
	"A plain string is stored as itself, including when it looks like a path. " +
	'File parameters still take a file id or "".';
