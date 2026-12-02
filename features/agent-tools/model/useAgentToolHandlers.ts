import {useShapeDiverStoreParameters} from "@AppBuilderLib/entities/parameter/model/useShapeDiverStoreParameters";
import {useShapeDiverStoreSession} from "@AppBuilderLib/entities/session/model/useShapeDiverStoreSession";
import {useViewportId} from "@AppBuilderLib/entities/viewport/model/useViewportId";
import {ComponentContext} from "@AppBuilderLib/features/appbuilder/config/ComponentContext";
import type {IAppBuilder} from "@AppBuilderLib/features/appbuilder/config/appbuilder";
import {
	GenericToolName,
	type GenericToolSettings,
	type ListExportDefinitionsToolSettings,
} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import {useShapeDiverStoreToolbars} from "@AppBuilderLib/features/appbuilder/model/useShapeDiverStoreToolbars";
import {useCallback, useContext, useMemo, useRef} from "react";
import {useShallow} from "zustand/react/shallow";
import {
	defaultSettingsFor,
	isGenericToolSettingsFor,
	type InScopeGenericToolName,
} from "../config/inScopeGenericTools";
import type {
	ExecutableSpecificTool,
	ResolvedSpecificTool,
} from "../config/resolveSpecificTools";
import type {ResolvedGenericTool} from "../config/resolveToolset";
import type {
	IToolsApiGetDownloadExportFileResult,
	IUploadParameterFileResult,
} from "../config/toolsApi";
import type {IToolsApiHandlerMap} from "../config/toolsApiConnector";
import {uploadParameterFile as runUploadParameterFile} from "../lib/uploadParameterFile";
import type {AgentToolsDeps} from "./agentToolsDeps";
import {buildAgentToolsDeps} from "./buildAgentToolsDeps";
import {collectFilteredParameters} from "./collectFilteredParameters";
import {
	handleGetDownloadExportFile,
	handleListExportDefinitions,
	handleRequestExport,
} from "./downloadExportTools";
import {handleGetCamera} from "./handlers/getCamera";
import {handleGetOutput} from "./handlers/getOutput";
import {handleGetParameterValues} from "./handlers/getParameterValues";
import {handleGetScreenshot} from "./handlers/getScreenshot";
import {handleListActionControls} from "./handlers/listActionControls";
import {handleListParameterDefinitions} from "./handlers/listParameterDefinitions";
import {handleSetCamera} from "./handlers/setCamera";
import {handleSetParameterValues} from "./handlers/setParameterValues";
import {handleTriggerActionControl} from "./handlers/triggerActionControl";
import {runSpecificTool} from "./runSpecificTool";

export type AgentToolHandlerMap = IToolsApiHandlerMap;

/** Settings for this generic tool from the resolved toolset, or `{name}` default. */
function settingsForTool<N extends InScopeGenericToolName>(
	resolvedGenericTools: ResolvedGenericTool[],
	name: N,
): Extract<GenericToolSettings, {name: N}> {
	const found = resolvedGenericTools.find((tool) => tool.name === name);
	if (found && isGenericToolSettingsFor(found.settings, name)) {
		return found.settings;
	}
	return defaultSettingsFor(name);
}

/**
 * Resolved `list_export_definitions` settings.
 * Absent from the resolved set is `undefined`, not the `{name}` default.
 * A present tool whose settings are only `{name}` still returns those settings,
 * and the handler then applies the default download filter.
 */
function listExportDefinitionsSettings(
	resolvedGenericTools: ResolvedGenericTool[],
): ListExportDefinitionsToolSettings | undefined {
	const found = resolvedGenericTools.find(
		(tool) => tool.name === GenericToolName.ListExportDefinitions,
	);
	if (
		found &&
		isGenericToolSettingsFor(
			found.settings,
			GenericToolName.ListExportDefinitions,
		)
	) {
		return found.settings;
	}
	return undefined;
}

/**
 * Builds the live handler map for in-scope generic tools (parameters, actions,
 * camera, screenshot, output). Map identity is stable (`useMemo` []); deps are
 * read from a ref so WebMCP and ToolsApi can share one object.
 *
 * This is execution, not transport. {@link useWebMcpTools} and
 * {@link useToolsApiConnector} only register / listen.
 */
export function useAgentToolHandlers(args: {
	namespace: string;
	appBuilderData: IAppBuilder | undefined;
	resolvedGenericTools: ResolvedGenericTool[];
	resolvedSpecificTools: ResolvedSpecificTool[];
}): {
	toolHandlers: AgentToolHandlerMap;
	resolvedSpecificTools: ExecutableSpecificTool[];
	getDownloadExportFile: (
		input: unknown,
	) => Promise<IToolsApiGetDownloadExportFileResult>;
	uploadParameterFile: (
		input: unknown,
	) => Promise<IUploadParameterFileResult>;
} {
	const {
		namespace,
		appBuilderData,
		resolvedGenericTools,
		resolvedSpecificTools,
	} = args;
	const componentContext = useContext(ComponentContext);
	const {viewportId} = useViewportId();

	const {sessions} = useShapeDiverStoreSession(
		useShallow((state) => ({
			sessions: state.sessions,
		})),
	);

	const {getParameters, batchParameterValueUpdate} =
		useShapeDiverStoreParameters(
			useShallow((state) => ({
				getParameters: state.getParameters,
				batchParameterValueUpdate: state.batchParameterValueUpdate,
			})),
		);

	const defaultToolbars = useShapeDiverStoreToolbars(
		(state) => state.defaultToolbars,
	);

	const resolvedGenericToolsRef = useRef(resolvedGenericTools);
	resolvedGenericToolsRef.current = resolvedGenericTools;

	const sessionsRef = useRef(sessions);
	sessionsRef.current = sessions;

	const depsRef = useRef<AgentToolsDeps>(null!);
	depsRef.current = buildAgentToolsDeps({
		namespace,
		appBuilderData,
		viewportId,
		sessions,
		getParameters,
		batchParameterValueUpdate,
		defaultToolbars,
		componentContext,
	});

	const toolHandlers = useMemo<AgentToolHandlerMap>(
		() => ({
			[GenericToolName.ListParameterDefinitions]: (input) =>
				handleListParameterDefinitions(
					input,
					settingsForTool(
						resolvedGenericToolsRef.current,
						GenericToolName.ListParameterDefinitions,
					),
					depsRef.current,
				),
			[GenericToolName.GetParameterValues]: (input) =>
				handleGetParameterValues(
					input,
					// Sharing ListParameterDefinitions settings is intentional.
					settingsForTool(
						resolvedGenericToolsRef.current,
						GenericToolName.ListParameterDefinitions,
					),
					depsRef.current,
				),
			[GenericToolName.SetParameterValues]: (input, context) =>
				handleSetParameterValues(input, depsRef.current, context),
			[GenericToolName.ListActionControls]: (input) =>
				handleListActionControls(
					input,
					settingsForTool(
						resolvedGenericToolsRef.current,
						GenericToolName.ListActionControls,
					),
					depsRef.current,
				),
			[GenericToolName.TriggerActionControl]: (input) =>
				handleTriggerActionControl(
					input,
					// Sharing ListActionControls settings is intentional.
					settingsForTool(
						resolvedGenericToolsRef.current,
						GenericToolName.ListActionControls,
					),
					depsRef.current,
				),
			[GenericToolName.SetCamera]: (input) =>
				handleSetCamera(input, depsRef.current),
			[GenericToolName.GetCamera]: (input) =>
				handleGetCamera(input, depsRef.current),
			[GenericToolName.GetScreenshot]: (input) =>
				handleGetScreenshot(input, depsRef.current),
			[GenericToolName.GetOutput]: (input) =>
				handleGetOutput(input, depsRef.current),
			[GenericToolName.ListExportDefinitions]: (input) =>
				handleListExportDefinitions(
					input,
					settingsForTool(
						resolvedGenericToolsRef.current,
						GenericToolName.ListExportDefinitions,
					),
					depsRef.current,
				),
			[GenericToolName.RequestExport]: (input) =>
				handleRequestExport(
					input,
					// Sharing ListExportDefinitions settings is intentional.
					listExportDefinitionsSettings(
						resolvedGenericToolsRef.current,
					),
					depsRef.current,
				),
		}),
		[],
	);

	const getDownloadExportFile = useMemo(
		() => (input: unknown) =>
			handleGetDownloadExportFile(
				input,
				listExportDefinitionsSettings(resolvedGenericToolsRef.current),
				depsRef.current,
			),
		[],
	);

	const executableSpecificTools = resolvedSpecificTools.map((tool) => ({
		...tool,
		execute: (input: unknown) =>
			runSpecificTool(tool, input, depsRef.current),
	}));

	const uploadParameterFile = useCallback(
		(input: unknown) =>
			runUploadParameterFile(input, {
				getControllerNamespace: () =>
					depsRef.current.controllerNamespace,
				getParameters: (namespace) =>
					depsRef.current.getLiveParameters(namespace),
				getSession: (namespace) => sessionsRef.current[namespace],
				isExposed: (namespace, parameter) =>
					collectFilteredParameters(
						settingsForTool(
							resolvedGenericToolsRef.current,
							GenericToolName.ListParameterDefinitions,
						),
						depsRef.current,
					).some(
						(item) =>
							item.namespace === namespace &&
							item.parameter.definition.id ===
								parameter.definition.id,
					),
			}),
		[],
	);

	return {
		toolHandlers,
		resolvedSpecificTools: executableSpecificTools,
		getDownloadExportFile,
		uploadParameterFile,
	};
}
