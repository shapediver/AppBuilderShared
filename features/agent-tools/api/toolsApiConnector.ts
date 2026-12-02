import {
	ICrossWindowApi,
	ICrossWindowApiOptions,
	ICrossWindowCancelable,
	ICrossWindowFactory,
	ICrossWindowPeerInfo,
} from "@AppBuilderLib/shared/config/crosswindowapi/crosswindowapi";
import {CrossWindowApiFactory} from "@AppBuilderLib/shared/lib/crosswindowapi/crosswindowapi";
import {useResolvedThemeStore} from "@AppBuilderLib/shared/model/useResolvedThemeStore";
import type {ExecutableSpecificTool} from "../config/resolveSpecificTools";
import type {ResolvedGenericTool} from "../config/resolveToolset";
import {
	MESSAGE_TYPE_CREATE_MODEL_STATE,
	MESSAGE_TYPE_EXECUTE_TOOL,
	MESSAGE_TYPE_GET_AGENT_CONFIG,
	MESSAGE_TYPE_GET_DOWNLOAD_EXPORT_FILE,
	MESSAGE_TYPE_GET_SESSION_INFO,
	MESSAGE_TYPE_GET_THEME,
	MESSAGE_TYPE_IMPORT_MODEL_STATE,
	MESSAGE_TYPE_LIST_TOOLS,
	MESSAGE_TYPE_REFRESH_JWT_TOKEN,
	MESSAGE_TYPE_THEME_UPDATED,
	MESSAGE_TYPE_TOOLS_API_HANDSHAKE,
	MESSAGE_TYPE_UPLOAD_PARAMETER_FILE,
	MESSAGE_TYPE_RESOLVE_THREAD_FILE_URL,
	TOOLS_API_NAME_AGENT,
	TOOLS_API_NAME_APP,
	TOOLS_API_TIMEOUT_MS,
	agentConfigReplyFrom,
	agentSessionInfoFrom,
	type AgentToolExecutionContext,
	type GetDownloadExportFileHandler,
	type IAgentConfigReply,
	type IAgentSessionInfo,
	type IExecuteToolData,
	type IListToolsOptions,
	type IResolveThreadFileUrlData,
	type IResolveThreadFileUrlResult,
	type IToolsApiCreateModelStateData,
	type IToolsApiGetDownloadExportFileResult,
	type IToolsApiImportModelStateData,
	type IUploadParameterFileResult,
} from "../config/toolsApi";
import type {
	IToolsApiConnector,
	IToolsApiConnectorFactory,
	IToolsApiHandlerMap,
	IToolsApiModelStateHandlers,
} from "../config/toolsApiConnector";
import {
	executeResolvedTool,
	unknownToolResult,
} from "../lib/executeResolvedTool";
import {listToolsFromResolved} from "../lib/listToolsFromResolved";
import {parseExecuteToolData} from "../lib/parseExecuteToolData";

function withDefaultTimeout(
	options?: ICrossWindowApiOptions,
): ICrossWindowApiOptions {
	return {
		timeout: TOOLS_API_TIMEOUT_MS,
		...options,
	};
}

function listToolsOptions(data: unknown): IListToolsOptions | undefined {
	if (typeof data !== "object" || data === null) return undefined;
	if (!("supportsThreadFileUrl" in data)) return undefined;
	if (data.supportsThreadFileUrl !== true) return undefined;
	return {supportsThreadFileUrl: true};
}

/**
 * App Builder server. Registers LIST_TOOLS, EXECUTE_TOOL, GET_AGENT_CONFIG,
 * GET_SESSION_INFO, REFRESH_JWT_TOKEN, GET_THEME, CREATE_MODEL_STATE, and IMPORT_MODEL_STATE **before**
 * handshake so an eager client cannot race.
 * `cancel()` removes listeners and aborts handshake.
 *
 * LIST_TOOLS → {@link listToolsFromResolved}.
 * EXECUTE_TOOL → {@link parseExecuteToolData}, then {@link executeResolvedTool}.
 * GET_AGENT_CONFIG → {@link agentConfigReplyFrom} (`null` if no Agent config).
 * GET_SESSION_INFO → {@link agentSessionInfoFrom} (`{}` if no session fields).
 * REFRESH_JWT_TOKEN → `refreshJwtToken`, then `{ jwtToken }`.
 * GET_THEME → the theme `useCustomTheme` published (`{}` until then).
 * CREATE_MODEL_STATE / IMPORT_MODEL_STATE → `modelState` handlers (not agent tools).
 * UPLOAD_PARAMETER_FILE → `uploadParameterFile` (not an agent tool).
 * GET_DOWNLOAD_EXPORT_FILE → `getDownloadExportFile` (not an agent tool).
 * A missing callback throws. A callback throw rejects the call.
 * Malformed EXECUTE_TOOL (missing string `name`) → unknown-tool JSON, not a throw.
 *
 * Construct via {@link ToolsApiConnectorFactoryClass.getConnectorApi}.
 */
export class ToolsApiConnector implements IToolsApiConnector {
	#listenerCancels: ICrossWindowCancelable[] = [];
	#unsubscribeTheme: () => void = () => undefined;
	#crossWindowApi: ICrossWindowApi;
	#timeout?: number;
	peerIsReady: Promise<ICrossWindowPeerInfo>;

	constructor(
		resolvedGenericTools: ResolvedGenericTool[],
		toolHandlers: IToolsApiHandlerMap,
		crossWindowApi: ICrossWindowApi,
		options?: ICrossWindowApiOptions,
		agentConfig?: IAgentConfigReply | null,
		sessionInfo?: IAgentSessionInfo | null,
		resolvedSpecificTools: ExecutableSpecificTool[] = [],
		showThreadHistory?: boolean,
		createThreadOnLoad?: boolean,
		modelState?: IToolsApiModelStateHandlers,
		refreshJwtToken?: () => Promise<string>,
		askUserQuestion?: boolean,
		uploadParameterFile?: (
			input: unknown,
		) => Promise<IUploadParameterFileResult>,
		getDownloadExportFile?: (
			input: unknown,
		) => Promise<IToolsApiGetDownloadExportFileResult>,
	) {
		this.#crossWindowApi = crossWindowApi;
		this.#timeout = options?.timeout;
		this.#listenerCancels.push(
			crossWindowApi.on(MESSAGE_TYPE_LIST_TOOLS, async (data: unknown) =>
				listToolsFromResolved(
					resolvedGenericTools,
					resolvedSpecificTools,
					listToolsOptions(data),
				),
			),
		);
		this.#listenerCancels.push(
			crossWindowApi.on(
				MESSAGE_TYPE_EXECUTE_TOOL,
				async (data: IExecuteToolData) => {
					const request = parseExecuteToolData(data);
					if (!request) {
						return unknownToolResult("");
					}
					return executeResolvedTool(
						request.name,
						request.input,
						resolvedGenericTools,
						toolHandlers,
						resolvedSpecificTools,
						this.#threadFileContext(request.callId),
					);
				},
			),
		);
		this.#listenerCancels.push(
			crossWindowApi.on(MESSAGE_TYPE_GET_AGENT_CONFIG, async () =>
				agentConfigReplyFrom(
					agentConfig,
					showThreadHistory,
					createThreadOnLoad,
					askUserQuestion,
				),
			),
		);
		this.#listenerCancels.push(
			crossWindowApi.on(MESSAGE_TYPE_GET_SESSION_INFO, async () =>
				agentSessionInfoFrom(sessionInfo),
			),
		);
		this.#listenerCancels.push(
			crossWindowApi.on(MESSAGE_TYPE_REFRESH_JWT_TOKEN, async () => {
				if (!refreshJwtToken) {
					throw new Error(
						"App Builder cannot refresh the JWT for this session.",
					);
				}
				const jwtToken = (await refreshJwtToken()).trim();
				if (!jwtToken) {
					throw new Error("App Builder returned an empty JWT.");
				}
				if (sessionInfo) {
					sessionInfo.jwtToken = jwtToken;
				}
				return {jwtToken};
			}),
		);
		this.#listenerCancels.push(
			crossWindowApi.on(
				MESSAGE_TYPE_GET_THEME,
				async () => useResolvedThemeStore.getState().theme,
			),
		);
		this.#listenerCancels.push(
			crossWindowApi.on(
				MESSAGE_TYPE_CREATE_MODEL_STATE,
				async (data: IToolsApiCreateModelStateData | undefined) => {
					if (!modelState) {
						throw new Error("Model state is not available.");
					}
					return modelState.createModelState(data ?? {});
				},
			),
		);
		this.#listenerCancels.push(
			crossWindowApi.on(
				MESSAGE_TYPE_IMPORT_MODEL_STATE,
				async (data: IToolsApiImportModelStateData) => {
					if (!modelState) {
						throw new Error("Model state is not available.");
					}
					return modelState.importModelState(data);
				},
			),
		);
		this.#listenerCancels.push(
			crossWindowApi.on(
				MESSAGE_TYPE_UPLOAD_PARAMETER_FILE,
				async (data: unknown) => {
					if (!uploadParameterFile) {
						throw new Error("File upload is not available.");
					}
					return uploadParameterFile(data);
				},
			),
		);
		this.#listenerCancels.push(
			crossWindowApi.on(
				MESSAGE_TYPE_GET_DOWNLOAD_EXPORT_FILE,
				async (data: unknown) => {
					if (!getDownloadExportFile) {
						throw new Error(
							"Download export file is not available.",
						);
					}
					return getDownloadExportFile(data);
				},
			),
		);
		this.peerIsReady = crossWindowApi.handshake(
			MESSAGE_TYPE_TOOLS_API_HANDSHAKE,
			options?.timeout,
		);
		this.#unsubscribeTheme = useResolvedThemeStore.subscribe(
			(state, previous) => {
				if (state.theme === previous.theme) {
					return;
				}
				void this.#crossWindowApi
					.send(MESSAGE_TYPE_THEME_UPDATED, undefined)
					.catch(() => undefined);
			},
		);
	}

	#threadFileContext(
		callId: string | undefined,
	): AgentToolExecutionContext | undefined {
		if (callId === undefined) return undefined;
		return {
			resolveThreadFileUrl: (path: string) =>
				this.#askThreadFileUrl(callId, path),
		};
	}

	async #askThreadFileUrl(callId: string, path: string): Promise<string> {
		const reply = await this.#crossWindowApi.send<
			IResolveThreadFileUrlData,
			IResolveThreadFileUrlResult
		>(
			MESSAGE_TYPE_RESOLVE_THREAD_FILE_URL,
			{callId, path},
			this.#timeout,
		);
		if (!reply || typeof reply.url !== "string" || reply.url === "") {
			throw new Error("Thread file URL resolution did not return a URL.");
		}
		return reply.url;
	}

	/** Drop tool and model-state listeners and cancel an in-flight handshake. */
	cancel(): void {
		this.#unsubscribeTheme();
		this.#unsubscribeTheme = () => undefined;
		for (const token of this.#listenerCancels) {
			token.cancel();
		}
		this.#listenerCancels = [];
		this.#crossWindowApi.cancelHandshake();
	}
}

/**
 * Builds {@link ToolsApiConnector} (App Builder server) on top of
 * {@link CrossWindowApiFactory}. Default timeout {@link TOOLS_API_TIMEOUT_MS}.
 *
 * Name defaults: this=`"app"` peer=`"agent"`.
 *
 * Pass an explicit peer `Window`. This factory does not `window.open` or guess topology.
 */
export class ToolsApiConnectorFactoryClass implements IToolsApiConnectorFactory {
	constructor(private readonly crossWindowFactory: ICrossWindowFactory) {}

	/**
	 * Server bound to the agent `window`. Registers listeners, then handshakes.
	 * Default names: `"app"` → `"agent"`.
	 *
	 * `resolvedGenericTools` filters generic names; `toolHandlers` runs those.
	 * `resolvedSpecificTools` are listed and run via each tool's `execute`.
	 * `agentConfig` is `IAppBuilder.agents[0]` (parameterized).
	 * `sessionInfo` is controller session fields for `getSessionInfo`.
	 * Called from {@link useToolsApiConnector} once snapshot + peer window exist.
	 */
	async getConnectorApi(
		window: Window,
		resolvedGenericTools: ResolvedGenericTool[],
		toolHandlers: IToolsApiHandlerMap,
		name = TOOLS_API_NAME_APP,
		peerName = TOOLS_API_NAME_AGENT,
		options?: ICrossWindowApiOptions,
		agentConfig?: IAgentConfigReply | null,
		sessionInfo?: IAgentSessionInfo | null,
		resolvedSpecificTools?: ExecutableSpecificTool[],
		showThreadHistory?: boolean,
		createThreadOnLoad?: boolean,
		modelState?: IToolsApiModelStateHandlers,
		refreshJwtToken?: () => Promise<string>,
		askUserQuestion?: boolean,
		uploadParameterFile?: (
			input: unknown,
		) => Promise<IUploadParameterFileResult>,
		getDownloadExportFile?: GetDownloadExportFileHandler,
	): Promise<IToolsApiConnector> {
		const optionsWithTimeout = withDefaultTimeout(options);
		const api = await this.crossWindowFactory.getWindowApi(
			window,
			name,
			peerName,
			optionsWithTimeout,
		);
		return new ToolsApiConnector(
			resolvedGenericTools,
			toolHandlers,
			api,
			optionsWithTimeout,
			agentConfig,
			sessionInfo,
			resolvedSpecificTools,
			showThreadHistory,
			createThreadOnLoad,
			modelState,
			refreshJwtToken,
			askUserQuestion,
			uploadParameterFile,
			getDownloadExportFile,
		);
	}
}

/** Process-wide factory used by App Builder (`useToolsApiConnector`). */
export const ToolsApiConnectorFactory = new ToolsApiConnectorFactoryClass(
	CrossWindowApiFactory,
);
