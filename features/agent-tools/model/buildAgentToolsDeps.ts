import type {
	IExportStore,
	IShapeDiverStoreParameters,
} from "@AppBuilderLib/entities/parameter/config/shapediverStoreParameters";
import {getOutputContent} from "@AppBuilderLib/entities/parameter/lib/getOutputContent";
import {resetParameterValues} from "@AppBuilderLib/entities/parameter/lib/parameterImportExport";
import {
	redoParameterHistory,
	undoParameterHistory,
} from "@AppBuilderLib/entities/parameter/lib/undoRedoParameters";
import {useShapeDiverStoreParameters} from "@AppBuilderLib/entities/parameter/model/useShapeDiverStoreParameters";
import type {IShapeDiverStoreSessions} from "@AppBuilderLib/entities/session/config/shapediverStoreSession";
import {
	planCameraUpdate,
	type ActiveCamera,
	type CameraToAssign,
} from "@AppBuilderLib/entities/viewport/lib/readActiveCamera";
import {useShapeDiverStoreViewportAccessFunctions} from "@AppBuilderLib/entities/viewport/model/useShapeDiverStoreViewportAccessFunctions";
import {
	isCameraAction,
	type IAppBuilder,
	type IAppBuilderActionDefinition,
	type IAppBuilderActionPropsCreateModelState,
	type IAppBuilderActionPropsImportModelState,
	type IAppBuilderControlActionRef,
	type IAppBuilderPropsCameraValues,
} from "@AppBuilderLib/features/appbuilder/config/appbuilder";
import {AppBuilderActionType} from "@AppBuilderLib/features/appbuilder/config/appBuilderActionType";
import type {IComponentContext} from "@AppBuilderLib/features/appbuilder/config/ComponentContext.types";
import type {ToolbarRegistration} from "@AppBuilderLib/features/appbuilder/config/shapediverStoreToolbars";
import {addToCartApiResult} from "@AppBuilderLib/features/appbuilder/model/runAppBuilderActionAddToCart";
import {createModelStateFromStores} from "@AppBuilderLib/features/appbuilder/model/runAppBuilderActionCreateModelState";
import {runAppBuilderActionSound} from "@AppBuilderLib/features/appbuilder/model/runAppBuilderActionSound";
import type {IImportModelStateData} from "@AppBuilderLib/features/model-state/config/importModelState";
import {importModelStateFromStore} from "@AppBuilderLib/features/model-state/lib/importModelStateFromStore";
import type {RunActionControlResult} from "../config/triggerActionControl";
import {collectFromToolbarItems} from "../lib/collectActionControls";
import {
	findExportByName,
	type AgentExportDefinition,
} from "../lib/filterExportsForAgent";
import type {AgentToolsDeps} from "./agentToolsDeps";
import type {
	DownloadExportDelivery,
	DownloadExportHandle,
	ExportBodyStream,
	ExportHref,
} from "./downloadExportTools";

export type BuildAgentToolsDepsArgs = {
	namespace: string;
	appBuilderData: IAppBuilder | undefined;
	viewportId: string;
	sessions: IShapeDiverStoreSessions;
	getParameters: IShapeDiverStoreParameters["getParameters"];
	batchParameterValueUpdate: IShapeDiverStoreParameters["batchParameterValueUpdate"];
	defaultToolbars: ToolbarRegistration[];
	componentContext: IComponentContext;
};

function failureResult(e: unknown): RunActionControlResult {
	return {
		success: false,
		message: e instanceof Error ? e.message : String(e),
	};
}

function flattenDefaultToolbarActions(
	defaultToolbars: ToolbarRegistration[],
): IAppBuilderControlActionRef[] {
	const refs: IAppBuilderControlActionRef[] = [];
	for (const toolbar of defaultToolbars) {
		for (const group of toolbar.groups) {
			refs.push(...collectFromToolbarItems(group));
		}
	}
	return refs;
}

/**
 * Read the active camera through the host-registered viewport access
 * functions. This keeps agent tools independent of the viewer
 * implementation (hosts without `@shapediver/viewer.viewport` register
 * their own `getCamera`).
 */
function readViewportCamera(viewportId: string): ActiveCamera | undefined {
	return useShapeDiverStoreViewportAccessFunctions
		.getState()
		.viewportAccessFunctions[viewportId]?.getCamera?.();
}

async function runHostCamera(
	componentContext: IComponentContext,
	definition: IAppBuilderActionDefinition,
	namespace: string,
	fallbackViewportId: string,
): Promise<RunActionControlResult> {
	const run = componentContext.actions?.camera?.run;
	if (!run) {
		return {success: false, message: "camera is not available"};
	}
	try {
		await run(definition, {
			namespace,
			viewportId: isCameraAction(definition)
				? (definition.props.viewportId ?? fallbackViewportId)
				: fallbackViewportId,
			strict: true,
		});
		return {success: true};
	} catch (e) {
		return failureResult(e);
	}
}

async function setViewportCamera(
	componentContext: IComponentContext,
	namespace: string,
	args: {
		viewportId: string;
		camera: CameraToAssign;
	},
): Promise<RunActionControlResult> {
	const live = readViewportCamera(args.viewportId);
	const active = live?.id
		? {
				id: live.id,
				type: live.type,
				position: live.position,
				target: live.target,
			}
		: undefined;
	const {assign, move} = planCameraUpdate(args.camera, active);
	if (Object.keys(assign).length > 0) {
		const assigned = await runHostCamera(
			componentContext,
			{
				type: AppBuilderActionType.Camera,
				props: {
					type: "assign",
					viewportId: args.viewportId,
					props: {
						camera: assign as IAppBuilderPropsCameraValues,
					},
				},
			},
			namespace,
			args.viewportId,
		);
		if (!assigned.success || !move) return assigned;
	}
	if (!move) {
		return {
			success: false,
			message: "At least one camera field is required.",
		};
	}
	return runHostCamera(
		componentContext,
		{
			type: AppBuilderActionType.Camera,
			props: {
				type: "set",
				viewportId: args.viewportId,
				props: {position: move.position, target: move.target},
			},
		},
		namespace,
		args.viewportId,
	);
}

async function requestDownload(
	store: IExportStore,
): Promise<DownloadExportDelivery> {
	const response = await store.getState().actions.request();
	return {
		version: response.version,
		uid: response.uid,
		name: response.name,
		displayname: response.displayname,
		filename: response.filename,
		msg: response.msg,
		parts: (response.content ?? []).map((part) => ({
			format: part.format,
			href: part.href,
			size: typeof part.size === "number" ? part.size : undefined,
			contentType: part.contentType,
		})),
	};
}

async function fetchDownloadBody(
	store: IExportStore,
	href: ExportHref,
): Promise<ExportBodyStream> {
	let response: Response;
	try {
		response = await store.getState().actions.fetch(href);
	} catch {
		throw new Error("Export file download failed.");
	}
	if (!response.ok) {
		if (response.body) {
			try {
				await response.body.cancel();
			} catch {
				// The status is the result. A cancel error must not replace it.
			}
		}
		return {ok: false, status: response.status};
	}
	if (response.body === null) {
		return {
			ok: true,
			status: response.status,
			read: async () => null,
			cancel: async () => undefined,
		};
	}
	const reader = response.body.getReader();
	return {
		ok: true,
		status: response.status,
		read: async () => {
			const next = await reader.read();
			if (next.done) return null;
			return next.value;
		},
		cancel: () => reader.cancel(),
	};
}

function getExportByName(
	namespace: string,
	name: string,
): DownloadExportHandle | undefined {
	const stores = Object.values(
		useShapeDiverStoreParameters.getState().getExports(namespace),
	);
	const definition = findExportByName(
		stores.map((store) => store.getState().definition),
		name,
	);
	const store = stores.find(
		(candidate) => candidate.getState().definition === definition,
	);
	if (!store) return undefined;
	const {id, name: exportName, type} = store.getState().definition;
	return {
		id,
		name: exportName,
		type,
		request: () => requestDownload(store),
		fetch: (href) => fetchDownloadBody(store, href),
	};
}

function listExports(namespace: string): AgentExportDefinition[] {
	return Object.values(
		useShapeDiverStoreParameters.getState().getExports(namespace),
	).map((store) => {
		const {id, uid, name, displayname, type, hidden} =
			store.getState().definition;
		const definition: AgentExportDefinition = {id, name, type, hidden};
		if (uid !== undefined) {
			definition.uid = uid;
		}
		if (displayname !== undefined) {
			definition.displayname = displayname;
		}
		return definition;
	});
}

/** Wire ShapeDiver stores into `AgentToolsDeps` for tool handlers. */
export function buildAgentToolsDeps(
	args: BuildAgentToolsDepsArgs,
): AgentToolsDeps {
	const {
		namespace,
		appBuilderData,
		viewportId,
		sessions,
		getParameters,
		batchParameterValueUpdate,
		defaultToolbars,
		componentContext,
	} = args;

	return {
		controllerNamespace: namespace,
		getExportByName,
		listExports,
		getLiveParameters: (targetNamespace) =>
			Object.values(getParameters(targetNamespace)).map((store) =>
				store.getState(),
			),
		listSessionNamespaces: () => [
			...new Set([
				...Object.keys(sessions),
				...Object.keys(
					useShapeDiverStoreParameters.getState().parameterStores,
				),
			]),
		],
		getAppBuilder: () => appBuilderData,
		batchParameterValueUpdate,
		getDefaultToolbarActions: () =>
			flattenDefaultToolbarActions(defaultToolbars),
		createModelState: async (
			props: IAppBuilderActionPropsCreateModelState,
		) => {
			try {
				const result = await createModelStateFromStores(
					namespace,
					viewportId,
					props,
				);
				if (!result.modelStateId) {
					return {
						success: false,
						message: "Failed to create model state.",
					};
				}
				return {success: true};
			} catch (e) {
				return failureResult(e);
			}
		},
		importModelState: async (
			props:
				IImportModelStateData | IAppBuilderActionPropsImportModelState,
		) => {
			try {
				const result = await importModelStateFromStore(
					namespace,
					props as IImportModelStateData,
				);
				if (!result.success) {
					return {success: false, message: result.message};
				}
				return {success: true};
			} catch (e) {
				return failureResult(e);
			}
		},
		undo: async () => undoParameterHistory(namespace),
		redo: async () => redoParameterHistory(namespace),
		resetParameters: async () => {
			try {
				await resetParameterValues(namespace, {notify: false});
				return {success: true};
			} catch (e) {
				return failureResult(e);
			}
		},
		getViewportId: () => viewportId,
		setCamera: (args) =>
			setViewportCamera(componentContext, namespace, args),
		getCamera: (viewportId) => readViewportCamera(viewportId),
		runCameraAction: (definition) =>
			runHostCamera(componentContext, definition, namespace, viewportId),
		addToCart: (props) =>
			addToCartApiResult(props, {
				namespace,
				viewportId,
			}),
		playSound: async (props) => {
			try {
				await runAppBuilderActionSound(props);
				return {success: true};
			} catch (e) {
				return failureResult(e);
			}
		},
		getScreenshot: async (id, props) => {
			const getScreenshot =
				useShapeDiverStoreViewportAccessFunctions.getState()
					.viewportAccessFunctions[id]?.getScreenshot;
			return getScreenshot ? await getScreenshot(props) : undefined;
		},
		getAvailableNodes: (nameFilter) =>
			useShapeDiverStoreViewportAccessFunctions
				.getState()
				.viewportAccessFunctions[viewportId]?.getAvailableNodes?.(
					nameFilter,
				),
		getOutputByName: (ns, name) => {
			const result = getOutputContent(ns, name);
			if (!result.found) return undefined;
			return {content: result.content};
		},
		isCustomComponentContextAction: (action) => {
			const actions = componentContext.actions;
			if (!actions) return false;
			return Object.values(actions).some((entry) =>
				entry.isAction(action.definition),
			);
		},
	};
}
