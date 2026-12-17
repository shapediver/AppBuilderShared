import {fetchExportText} from "@AppBuilderLib/entities/parameter/lib/filterableDatabase/exportEngine";
import {useShapeDiverStoreParameters} from "@AppBuilderLib/entities/parameter/model/useShapeDiverStoreParameters";
import {
	IUseSessionDto,
	useSession,
} from "@AppBuilderLib/entities/session/model/useSession";
import {useAppBuilderCustomParameters} from "@AppBuilderLib/features/appbuilder/model/useAppBuilderCustomParameters";
import {useAppBuilderResetValueOverrides} from "@AppBuilderLib/features/appbuilder/model/useAppBuilderResetValueOverrides";
import {
	IAppBuilder,
	IAppBuilderDataExportRef,
	IAppBuilderSettingsSession,
} from "../config/appbuilder";
import type {IAppBuilderAgent} from "../config/appbuilderagent";
import {getAppBuilderDataExportRef} from "../config/appbuilderDataExportRef";
import {parseAppBuilderSkeleton} from "../config/parseAppBuilderJson";
import {
	getIgnoredAgentFields,
	resolveAgentsForVisitor,
} from "../config/resolveAgentsForVisitor";

import {useShapeDiverStoreSession} from "@AppBuilderLib/entities/session/model/useShapeDiverStoreSession";
import {Logger} from "@AppBuilderLib/shared/lib/logger";
import {useShapeDiverStoreProcessManager} from "@AppBuilderLib/shared/model/useShapeDiverStoreProcessManager";
import {IOutputApi, ITreeNode, OutputApiData} from "@shapediver/viewer.session";
import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {registerAppBuilderDataExport} from "./appBuilderDataExports";
import {useAppBuilderInstances} from "./useAppBuilderInstances";
import {useAppBuilderSessions} from "./useAppBuilderSessions";

/**
 * Hook for creating a session with a ShapeDiver model using the ShapeDiver 3D Viewer.
 *
 * Registers all parameters and exports defined by the model as abstracted
 * parameters and exports for use by the UI components.
 *
 * TODO SS-7484 This hook also registers custom parameters and UI elements defined by a data output component
 * of the model named "AppBuilder". Updates of the custom parameter values are fed back to the model as JSON into
 * a text input named "AppBuilder".
 *
 * @param props session to start
 * @param appBuilderOverride optional AppBuilder data to override the data from the model
 * @param agentOverride optional agents list to override `IAppBuilder.agents`
 * @param agentsAllowed whether agents from the settings are honored (localhost or
 * ShapeDiver login); if not true, `agentOverride` and `appBuilderOverride.agents`
 * are ignored and the agents of the model's own output are used
 * @returns
 */
export function useSessionWithAppBuilder(
	props: (IUseSessionDto & IAppBuilderSettingsSession) | undefined,
	appBuilderOverride?: IAppBuilder,
	agentOverride?: IAppBuilderAgent[],
	agentsAllowed?: boolean,
) {
	const namespace = props?.id ?? "";

	// start session and register parameters and exports
	const {sessionApi, error: sessionError} = useSession(props);
	const sessionInitialized = !!sessionApi;

	const {addOutputUpdateCallback} = useShapeDiverStoreSession();
	const {
		addProcess,
		createProcessManager,
		removeProcessManager,
		processManagers,
	} = useShapeDiverStoreProcessManager();
	const [parsedData, setParsedData] = useState<
		IAppBuilder | Error | undefined
	>(undefined);
	const [outputApi, setOutputApi] = useState<IOutputApi | undefined>(
		undefined,
	);
	const [appBuilderOutputId, setAppBuilderOutputId] = useState<
		string | undefined
	>(undefined);
	const [sessionSettings, setSessionSettings] = useState<
		(IUseSessionDto & IAppBuilderSettingsSession) | undefined
	>(props);

	const initialProcessManagerIdRef = useRef<string | undefined>(undefined);
	// create an initial process manager to handle the session creation process
	// and bridge the gap until the callback for the app builder output is called
	useEffect(() => {
		if (!initialProcessManagerIdRef.current) {
			initialProcessManagerIdRef.current =
				createProcessManager(namespace);
		}
	}, [namespace]);

	const processManagerIdRef = useRef<string | undefined>(undefined);
	const [appBuilderProcessManagerId, setAppBuilderProcessManagerId] =
		useState<string | undefined>(undefined);
	const resolveProcessManagerBridgeRef = useRef<(() => void) | undefined>(
		undefined,
	);

	/** The settings override replaces the AppBuilder data from the model. */
	const overrideActive = !!appBuilderOverride && sessionInitialized;

	/**
	 * Parse AppBuilder layout from the model output, or use settings override as-is.
	 * Override is not re-validated here (validated in settings JSON when env is on).
	 * `agentOverride` replaces only `agents` after that resolve.
	 */
	const validationResult = useCallback(
		(data: IAppBuilder | string | undefined) => {
			const allowed = agentsAllowed === true;
			if (allowed && agentOverride !== undefined) {
				Logger.debug("Overriding AppBuilder agents from settings!");
			}
			if (appBuilderOverride && overrideActive && data)
				Logger.debug("Overriding AppBuilder data from settings!");

			const parseModelData = (): IAppBuilder | Error | undefined => {
				if (!data) return undefined;
				if (typeof data === "string") {
					let parsedJson: unknown;
					try {
						parsedJson = JSON.parse(data);
					} catch (e: any) {
						return new Error(
							`Parsing AppBuilder JSON data failed: ${e?.message ?? "unknown error"}`,
						);
					}

					return parseAppBuilderSkeleton(parsedJson);
				}

				return parseAppBuilderSkeleton(data);
			};

			return resolveAgentsForVisitor({
				allowed,
				overrideActive,
				appBuilderOverride,
				agentOverride,
				parseModelData,
			});
		},
		[agentOverride, agentsAllowed, appBuilderOverride, overrideActive],
	);

	// warn once per page load about settings agents that are ignored
	const warnedIgnoredAgentsRef = useRef(false);
	useEffect(() => {
		if (agentsAllowed === true || warnedIgnoredAgentsRef.current) return;
		const fields = getIgnoredAgentFields(appBuilderOverride, agentOverride);
		if (fields.length === 0) return;
		warnedIgnoredAgentsRef.current = true;
		Logger.warn(
			`Ignoring ${fields.join(", ")} from the settings: no ShapeDiver login is present.`,
		);
	}, [agentsAllowed, appBuilderOverride, agentOverride]);

	useEffect(() => {
		if (!sessionApi) {
			setAppBuilderOutputId(undefined);
			return;
		}

		if (props?.loadPlatformSettingsFromViewer !== undefined) {
			if (props.loadPlatformSettingsFromViewer === "platform") {
				// Load platform settings from viewer
				setSessionSettings({
					...(props as IAppBuilderSettingsSession),
					acceptRejectMode: sessionApi.parametersCommit,
					hideAttributeVisualization:
						sessionApi.hideAttributeVisualization,
					hideJsonMenu: sessionApi.hideJsonMenu,
					hideSavedStates: sessionApi.hideSavedStates,
					hideDesktopClients: sessionApi.hideDesktopClients,
					hideExports: sessionApi.hideExports,
				});
			} else if (props.loadPlatformSettingsFromViewer === "iframe") {
				// Load iframe settings from viewer
				setSessionSettings({
					...(props as IAppBuilderSettingsSession),
					acceptRejectMode: sessionApi.parametersCommit,
					hideAttributeVisualization:
						sessionApi.hideAttributeVisualizationIframe,
					hideJsonMenu: sessionApi.hideJsonMenuIframe,
					hideSavedStates: sessionApi.hideSavedStatesIframe,
					hideExports: sessionApi.hideExportsIframe,
				});
			}
		} else {
			setSessionSettings(props);
		}

		const outputs = sessionApi.getOutputByName(CUSTOM_DATA_OUTPUT_NAME);
		const outputId = outputs.length > 0 ? outputs[0].id : "";

		if (outputId === "") {
			// as there is not app builder output, we can set the parsed data to undefined
			// unless the app builder override is set, in which case we set it to the override
			setParsedData(validationResult(undefined));
		}

		setAppBuilderOutputId(outputId);
	}, [sessionApi, props]);

	/**
	 * Increased on every call of {@link cb} that runs, and whenever a registration of it is removed.
	 * A call whose number is no longer the latest drops its result.
	 */
	const cbCallCounterRef = useRef(0);
	/** Promise of the latest call of {@link cb}. Superseded calls wait for it. */
	const latestCallRef = useRef<
		{callId: number; promise: Promise<void>} | undefined
	>(undefined);
	/** Number of the call that is currently loading an export, if any. */
	const exportLoadingCallIdRef = useRef<number | undefined>(undefined);
	/**
	 * Export text loaded for an output node. Calls with the same node (re-registration
	 * of the callback) reuse it instead of requesting the export again.
	 */
	const exportCacheRef = useRef<
		{node: ITreeNode; promise: Promise<string>; text?: string} | undefined
	>(undefined);
	/** True while the first AppBuilder data is loaded from an export. */
	const [waitingForInitialExport, setWaitingForInitialExport] =
		useState(false);

	const removeInitialProcessManager = useCallback(() => {
		if (initialProcessManagerIdRef.current) {
			removeProcessManager(initialProcessManagerIdRef.current);
			initialProcessManagerIdRef.current = undefined;
		}
		setWaitingForInitialExport(false);
	}, [removeProcessManager]);

	/**
	 * Loads the App Builder JSON from the export referenced by the output.
	 * Returns the text synchronously if this node's export was already loaded.
	 */
	const loadExportText = useCallback(
		(
			node: ITreeNode,
			exportRef: IAppBuilderDataExportRef,
		): string | Promise<string> => {
			const cached = exportCacheRef.current;
			if (cached?.node === node) return cached.text ?? cached.promise;

			Logger.debug(
				`Loading ${CUSTOM_DATA_OUTPUT_NAME} data from export "${exportRef.export.name}" (${exportRef.size} bytes)`,
			);
			// resolve id, name or displayname to the export id, so that its request
			// events don't run `export*` action slots
			const exportId = useShapeDiverStoreParameters
				.getState()
				.getExport(namespace, exportRef.export.name)
				?.getState().definition.id;
			if (exportId) registerAppBuilderDataExport(namespace, exportId);
			const promise = fetchExportText({
				name: exportRef.export.name,
				sessionId: namespace,
			}).then((text) => {
				if (!text.trim()) throw new Error("the export is empty");
				return text;
			});
			const entry: {
				node: ITreeNode;
				promise: Promise<string>;
				text?: string;
			} = {node, promise};
			exportCacheRef.current = entry;
			promise.then(
				(text) => (entry.text = text),
				() => {
					// a failed download is requested again on the next call
					if (exportCacheRef.current === entry)
						exportCacheRef.current = undefined;
				},
			);

			return promise;
		},
		[namespace],
	);

	/**
	 * Callback for updating the AppBuilder data.
	 * This callback already validates the data and creates a process manager if necessary.
	 * This has to be done before the returned promise resolves, as the viewer waits for it
	 * before it updates the scene, and the process manager has to exist before that.
	 *
	 * If the output holds a reference to an export (SS-10272), the export is requested
	 * and its JSON is used instead. Otherwise everything runs synchronously.
	 *
	 * @param newNode
	 */
	const runCallback = useCallback(
		async (newNode: ITreeNode | undefined, callId: number) => {
			const api = (
				newNode?.data.find((d) => d instanceof OutputApiData) as
					OutputApiData | undefined
			)?.api;
			setOutputApi(api);

			const outputData = api?.content?.[0]?.data as
				IAppBuilder | string | undefined;

			const exportRef =
				newNode && !overrideActive
					? getAppBuilderDataExportRef(outputData)
					: undefined;

			let parsedData: IAppBuilder | Error | undefined;
			if (newNode && exportRef) {
				try {
					const textOrPromise = loadExportText(newNode, exportRef);
					let text: string;
					if (typeof textOrPromise === "string") {
						text = textOrPromise;
					} else {
						exportLoadingCallIdRef.current = callId;
						if (initialProcessManagerIdRef.current)
							setWaitingForInitialExport(true);
						text = await textOrPromise;
					}
					parsedData = validationResult(text);
				} catch (e) {
					parsedData = new Error(
						`Loading AppBuilder data from export failed: ${
							e instanceof Error ? e.message : String(e)
						}`,
					);
				}
				if (exportLoadingCallIdRef.current === callId)
					exportLoadingCallIdRef.current = undefined;

				if (callId !== cbCallCounterRef.current) {
					// superseded: let the viewer wait for the latest call,
					// so that the new UI and the new scene still appear together
					const latest = latestCallRef.current;
					if (latest && latest.callId !== callId)
						await latest.promise;
					return;
				}
			} else {
				parsedData = validationResult(outputData);
			}

			const appBuilderData =
				parsedData instanceof Error ? undefined : parsedData;

			// For instances, this check and the creation of the process manager
			// has to be done here, as otherwise the viewer would already
			// update the scene before the instances are processed
			const instancedSessions = !!appBuilderData?.instances;

			// if there are instances defined in the app builder data, we need a process manager
			let newProcessManagerId: string | undefined = undefined;
			let resolveBridge: (() => void) | undefined = undefined;
			if (instancedSessions && sessionApi) {
				newProcessManagerId = createProcessManager(sessionApi.id);
				const bridgePromise = new Promise<void>((resolve) => {
					resolveBridge = resolve;
				});
				addProcess(newProcessManagerId, {
					name: "AppBuilder Instance Bridge",
					promise: bridgePromise,
				});
			}

			// if there is still a processManager active, we remove it
			// and assign the id of the new one
			// we have to do this after creating the new one, as otherwise
			// the viewer would already update the scene before the instances are processed
			if (processManagerIdRef.current) {
				removeProcessManager(processManagerIdRef.current);
			}

			// assign the new process manager id (or undefined) to the ref
			processManagerIdRef.current = newProcessManagerId;
			resolveProcessManagerBridgeRef.current = resolveBridge;
			setAppBuilderProcessManagerId(newProcessManagerId);

			setParsedData(parsedData);

			// The session counts as loaded once the AppBuilder data is there, or the
			// output was removed. The call without node while the callback is being
			// unregistered doesn't count: the next registration follows.
			if (newNode || !unregisteringRef.current)
				removeInitialProcessManager();
		},
		[
			addProcess,
			createProcessManager,
			loadExportText,
			overrideActive,
			removeInitialProcessManager,
			removeProcessManager,
			sessionApi,
			validationResult,
		],
	);

	/** True while a registration of {@link cb} is being removed. */
	const unregisteringRef = useRef(false);

	const cb = useCallback(
		(newNode?: ITreeNode): Promise<void> => {
			// The session store calls the callback without node when it is unregistered.
			// While an export is loading, keep the old data: the next registration
			// continues with the same export.
			if (
				!newNode &&
				unregisteringRef.current &&
				exportLoadingCallIdRef.current === cbCallCounterRef.current
			)
				return Promise.resolve();

			const callId = ++cbCallCounterRef.current;
			const promise = runCallback(newNode, callId);
			latestCallRef.current = {callId, promise};
			return promise;
		},
		[runCallback],
	);

	// if the process manager id is not valid anymore, reset it
	useEffect(() => {
		if (!processManagerIdRef.current) return;

		if (!processManagers[processManagerIdRef.current]) {
			const removedProcessManagerId = processManagerIdRef.current;
			processManagerIdRef.current = undefined;
			resolveProcessManagerBridgeRef.current = undefined;
			setAppBuilderProcessManagerId((current) =>
				current === removedProcessManagerId ? undefined : current,
			);
		}
	}, [processManagers]);

	useEffect(() => {
		if (appBuilderOutputId === undefined) return;
		const removeOutputUpdateCallback = addOutputUpdateCallback(
			namespace,
			appBuilderOutputId,
			cb,
		);

		// If the callback was called on registration and is loading an export,
		// it removes the initial process manager once the AppBuilder data is set.
		// Otherwise (data already set, no AppBuilder output, or output not loaded yet),
		// remove it now.
		if (exportLoadingCallIdRef.current !== cbCallCounterRef.current) {
			removeInitialProcessManager();
		}

		return () => {
			unregisteringRef.current = true;
			removeOutputUpdateCallback();
			unregisteringRef.current = false;
			// drop results of calls that are still loading an export
			cbCallCounterRef.current++;
		};
	}, [namespace, appBuilderOutputId, cb]);

	useEffect(() => {
		Logger.debug(CUSTOM_DATA_OUTPUT_NAME, parsedData);
	}, [parsedData]);

	const error =
		sessionError ?? (parsedData instanceof Error ? parsedData : undefined);
	const appBuilderData = parsedData instanceof Error ? undefined : parsedData;
	const hasAppBuilderOutput = !!outputApi;
	// "" = session inspected, no AppBuilder output (parsedData stays undefined)
	const appBuilderParseSettled =
		parsedData !== undefined || appBuilderOutputId === "";

	// register custom parameters
	const {loaded: customParametersRegistered} = useAppBuilderCustomParameters({
		sessionApi,
		appBuilderData,
		acceptRejectMode: props?.acceptRejectMode,
	});
	// While the first AppBuilder data loads from an export, its custom parameters
	// are not known yet (keeps e.g. the parameter history from starting too early).
	// The output is checked here too, as the callback only runs after the first renders.
	const initialExportPending =
		parsedData === undefined &&
		!overrideActive &&
		!!sessionApi &&
		!!getAppBuilderDataExportRef(
			sessionApi.getOutputByName(CUSTOM_DATA_OUTPUT_NAME)[0]?.content?.[0]
				?.data,
		);
	const customParametersLoaded =
		customParametersRegistered &&
		!waitingForInitialExport &&
		!initialExportPending;

	// register the reset values defined by the overrides of parameter references
	useAppBuilderResetValueOverrides({namespace, appBuilderData});

	const handleProcessManagerAttached = useCallback(
		(processManagerId: string | undefined) => {
			if (!processManagerId) return;
			if (processManagerIdRef.current !== processManagerId) return;

			resolveProcessManagerBridgeRef.current?.();
			resolveProcessManagerBridgeRef.current = undefined;
			processManagerIdRef.current = undefined;
			setAppBuilderProcessManagerId((current) =>
				current === processManagerId ? undefined : current,
			);
		},
		[],
	);

	// resolve any orphaned bridge on unmount
	useEffect(() => {
		return () => {
			resolveProcessManagerBridgeRef.current?.();
			resolveProcessManagerBridgeRef.current = undefined;
			if (processManagerIdRef.current) {
				removeProcessManager(processManagerIdRef.current);
			}
			if (initialProcessManagerIdRef.current)
				removeProcessManager(initialProcessManagerIdRef.current);
		};
	}, [removeProcessManager]);

	// create sessions declared on the App Builder data output
	const controller = useMemo(
		() => ({modelViewUrl: props?.modelViewUrl, ticket: props?.ticket}),
		[props?.modelViewUrl, props?.ticket],
	);
	useAppBuilderSessions({namespace, appBuilderData, controller});

	// create the instances defined in the AppBuilder data
	useAppBuilderInstances({
		namespace,
		sessionApi,
		appBuilderData,
		processManagerId: appBuilderProcessManagerId,
		onProcessManagerAttached: handleProcessManagerAttached,
		controller,
	});

	return {
		sessionApi,
		namespace,
		error,
		appBuilderData,
		hasAppBuilderOutput,
		appBuilderParseSettled,
		customParametersLoaded,
		sessionSettings,
	};
}

/**
 * Name of data output used to define the AppBuilder UI
 */
const CUSTOM_DATA_OUTPUT_NAME = "AppBuilder";
