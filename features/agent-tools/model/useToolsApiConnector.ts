import {useEffect, useRef, useState} from "react";
import {ToolsApiConnectorFactory} from "../api/toolsApiConnector";
import type {ExecutableSpecificTool} from "../config/resolveSpecificTools";
import type {ResolvedGenericTool} from "../config/resolveToolset";
import {
	TOOLS_API_NAME_AGENT,
	TOOLS_API_NAME_APP,
	TOOLS_API_TIMEOUT_MS,
	type IAgentConfigReply,
	type IAgentSessionInfo,
	type IToolsApiGetDownloadExportFileResult,
	type IUploadParameterFileResult,
} from "../config/toolsApi";
import type {
	IToolsApiConnector,
	IToolsApiHandlerMap,
	IToolsApiModelStateHandlers,
} from "../config/toolsApiConnector";

/**
 * Props for the App Builder ToolsApi **server** hook.
 *
 * `resolvedGenericTools` / `toolHandlers` / `snapshotComplete` come from
 * {@link useAgentToolRuntime} — the same snapshot WebMCP uses. Do not build a
 * second toolset here.
 */
export type UseToolsApiConnectorProps = {
	/**
	 * Peer agent `Window` (`window.open` result, `iframe.contentWindow`, or
	 * `window.parent` when App Builder is the iframe).
	 *
	 * Omit / `null` → hook is a no-op. `AppBuilderPage` currently omits this
	 * until Step 3 (agent window + LangChain client). WebMCP still works.
	 */
	window?: Window | null;
	/** Tools this connector may list and execute (`resolveToolset` output). */
	resolvedGenericTools: ResolvedGenericTool[];
	/** Specific tools from the same snapshot. Each carries `execute`. */
	resolvedSpecificTools?: ExecutableSpecificTool[];
	/** Live handlers keyed by generic tool name. Same object WebMCP registers. */
	toolHandlers: IToolsApiHandlerMap;
	/**
	 * Direct file read. Not an agent tool. Omit → that call throws.
	 * Not passed to WebMCP.
	 */
	getDownloadExportFile?: (
		input: unknown,
	) => Promise<IToolsApiGetDownloadExportFileResult>;
	/**
	 * `true` once `takeAgentSnapshot` left `"unset"`.
	 * Handshake must not start with a fluctuating / empty toolset.
	 */
	snapshotComplete: boolean;
	/**
	 * Parameterized Agent config (`IAppBuilder.agents[0]`). `undefined` / omit →
	 * `getAgentConfig` replies `null` (Chat page fallback prompt).
	 */
	agentConfig?: IAgentConfigReply | null;
	/**
	 * Controller session fields (`jwtToken`, `slug`, `modelStateId`).
	 * `undefined` / omit → `getSessionInfo` replies `{}`.
	 */
	sessionInfo?: IAgentSessionInfo;
	/**
	 * Resolved AgentUi history flag. Included on `getAgentConfig` at connect
	 * time. `undefined` leaves the reply without the field (older hosts).
	 */
	showThreadHistory?: boolean;
	/**
	 * Resolved AgentUi load flag. Included on `getAgentConfig` at connect
	 * time. Independent of history chrome.
	 */
	createThreadOnLoad?: boolean;
	/**
	 * Resolved `ask_user_question` setting. Included on `getAgentConfig` at
	 * connect time. `undefined` leaves the reply without the field.
	 */
	askUserQuestion?: boolean;
	/**
	 * Create and import model state. Omit → those ToolsApi calls reject.
	 * Not part of the agent tool list.
	 */
	modelState?: IToolsApiModelStateHandlers;
	/**
	 * Viewer session `refreshJwtToken`. The connector reads it when the agent
	 * asks, so a session that appears after handshake still refreshes.
	 * Omit → that call throws.
	 */
	refreshJwtToken?: () => Promise<string>;
	/**
	 * Downloads an https file into a file parameter. Read at call time from
	 * a ref, so a session that opens after handshake still uploads.
	 * Omit → that call throws.
	 */
	uploadParameterFile?: (
		input: unknown,
	) => Promise<IUploadParameterFileResult>;
};

/**
 * App Builder entry for window-to-window **ToolsApi** (CrossWindow).
 *
 * This is the **server**. It does not implement tools. It binds the already-built
 * runtime (`resolvedGenericTools` + `resolvedSpecificTools` + `toolHandlers`) to a peer window so an external
 * agent can `listTools()` / `execute()` without WebMCP.
 *
 * ```
 * App Builder page                         Agent window (Step 3)
 * -----------------                        ---------------------
 * useAgentToolRuntime                      ToolsApiFactory.getClientApi
 *   resolvedGenericTools + resolvedSpecificTools + toolHandlers + agentConfig + sessionInfo
 *         │                                         │
 *         ├─ useWebMcpTools (same map)              │
 *         └─ useToolsApiConnector  ←── postMessage ─┘
 *              ToolsApiConnector
 *              LIST_TOOLS  → listToolsFromResolved
 *              EXECUTE_TOOL → executeResolvedTool
 *              GET_AGENT_CONFIG → { id, name, message, profileName? } | null
 *              GET_SESSION_INFO → { jwtToken, slug, modelStateId }
 *              REFRESH_JWT_TOKEN → refreshJwtToken, then { jwtToken }
 *              GET_THEME → complete theme from useCustomTheme
 *              CREATE_MODEL_STATE / IMPORT_MODEL_STATE → modelState handlers
 *              GET_DOWNLOAD_EXPORT_FILE → getDownloadExportFile (not an agent tool)
 * ```
 *
 * **When it connects.** Effect runs only if `window` is set **and**
 * `snapshotComplete` is true. Otherwise it returns without creating a connector.
 *
 * **Why refs.** `resolvedGenericTools`, `resolvedSpecificTools`, `toolHandlers`, `agentConfig`, and `sessionInfo`
 * are stored in refs and read when `getConnectorApi` resolves. The effect depends
 * only on `[peerWindow, snapshotComplete]` so a new handler identity does not tear
 * down the handshake. The constructor of `ToolsApiConnector` still captures the
 * arrays/maps passed at connect time; keep those identities stable from
 * `useAgentToolRuntime` / `useAgentToolHandlers`.
 *
 * **Lifecycle.**
 * 1. `ToolsApiConnectorFactory.getConnectorApi(peer, tools, handlers, "app", "agent", {timeout: 20000}, …, getDownloadExportFile)`
 * 2. Connector registers LIST_TOOLS / EXECUTE_TOOL / GET_AGENT_CONFIG /
 *    GET_SESSION_INFO / REFRESH_JWT_TOKEN / GET_THEME **then** starts handshake.
 * 3. `peerIsReady` rejection is swallowed so a missed handshake is not an
 *    unhandled rejection. Transport throw → empty catch (no fake toolset).
 * 4. Cleanup sets `effectAbandoned` and `cancel()`s listeners + handshake.
 *    If `getConnectorApi` finishes after the effect was abandoned (unmount,
 *    Strict Mode remount, or a peer window swap), the connector is cancelled
 *    immediately. `peerIsReady` is caught before `cancel()` so the handshake
 *    rejection stays handled.
 *
 * **This hook returns whether the handshake is up.** Callers do not get
 * `IToolsApi`; that object lives in the agent window. Success is "peer can
 * list/execute/getAgentConfig/getSessionInfo/getTheme". Failure is silent at this layer
 * (no UI) and the result stays `false`.
 *
 * @see ToolsApiConnectorFactory.getConnectorApi
 * @see IToolsApi — client in the agent window
 * @see useAgentToolRuntime — shared snapshot + handlers
 * @see useWebMcpTools — parallel transport, not a dependency
 */
export function useToolsApiConnector(
	props: UseToolsApiConnectorProps,
): boolean {
	const {
		window: peerWindow,
		resolvedGenericTools,
		resolvedSpecificTools = [],
		toolHandlers,
		getDownloadExportFile,
		snapshotComplete,
		agentConfig,
		sessionInfo,
		showThreadHistory,
		createThreadOnLoad,
		askUserQuestion,
		modelState,
		refreshJwtToken,
		uploadParameterFile,
	} = props;

	const resolvedGenericToolsRef = useRef(resolvedGenericTools);
	resolvedGenericToolsRef.current = resolvedGenericTools;
	const resolvedSpecificToolsRef = useRef(resolvedSpecificTools);
	resolvedSpecificToolsRef.current = resolvedSpecificTools;
	const toolHandlersRef = useRef(toolHandlers);
	toolHandlersRef.current = toolHandlers;
	const getDownloadExportFileRef = useRef(getDownloadExportFile);
	getDownloadExportFileRef.current = getDownloadExportFile;
	const agentConfigRef = useRef(agentConfig);
	agentConfigRef.current = agentConfig;
	const sessionInfoRef = useRef(sessionInfo);
	sessionInfoRef.current = sessionInfo;
	const showThreadHistoryRef = useRef(showThreadHistory);
	showThreadHistoryRef.current = showThreadHistory;
	const createThreadOnLoadRef = useRef(createThreadOnLoad);
	createThreadOnLoadRef.current = createThreadOnLoad;
	const askUserQuestionRef = useRef(askUserQuestion);
	askUserQuestionRef.current = askUserQuestion;
	const modelStateRef = useRef(modelState);
	modelStateRef.current = modelState;
	const refreshJwtTokenRef = useRef(refreshJwtToken);
	refreshJwtTokenRef.current = refreshJwtToken;
	const uploadParameterFileRef = useRef(uploadParameterFile);
	uploadParameterFileRef.current = uploadParameterFile;
	const [peerConnected, setPeerConnected] = useState(false);

	useEffect(() => {
		if (!peerWindow || !snapshotComplete) {
			return;
		}

		let effectAbandoned = false;
		let connector: IToolsApiConnector | undefined;

		void (async () => {
			try {
				connector = await ToolsApiConnectorFactory.getConnectorApi(
					peerWindow,
					resolvedGenericToolsRef.current,
					toolHandlersRef.current,
					TOOLS_API_NAME_APP,
					TOOLS_API_NAME_AGENT,
					{timeout: TOOLS_API_TIMEOUT_MS},
					agentConfigRef.current,
					sessionInfoRef.current,
					resolvedSpecificToolsRef.current,
					showThreadHistoryRef.current,
					createThreadOnLoadRef.current,
					modelStateRef.current,
					() => {
						const refresh = refreshJwtTokenRef.current;
						if (!refresh) {
							throw new Error(
								"App Builder cannot refresh the JWT for this session.",
							);
						}
						return refresh();
					},
					askUserQuestionRef.current,
					(input: unknown) => {
						const upload = uploadParameterFileRef.current;
						if (!upload) {
							throw new Error("File upload is not available.");
						}
						return upload(input);
					},
					getDownloadExportFileRef.current,
				);
				if (effectAbandoned) {
					// cancel() rejects an in-flight handshake. Attach a handler
					// first so unmount, Strict Mode, and peer swaps stay quiet.
					const abandoned = connector.peerIsReady.catch(
						() => undefined,
					);
					connector.cancel();
					await abandoned;
					return;
				}
				await connector.peerIsReady;
				if (!effectAbandoned) {
					setPeerConnected(true);
				}
			} catch {
				// getConnectorApi / handshake failure — not a fake toolset
			}
		})();

		return () => {
			effectAbandoned = true;
			setPeerConnected(false);
			connector?.cancel();
		};
	}, [peerWindow, snapshotComplete]);

	return peerConnected;
}
