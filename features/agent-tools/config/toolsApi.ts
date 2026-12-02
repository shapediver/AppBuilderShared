import type {
	ICrossWindowApiOptions,
	ICrossWindowPeerInfo,
} from "@AppBuilderLib/shared/config/crosswindowapi/crosswindowapi";
import type {MantineThemeOverrideProps} from "@AppBuilderLib/shared/mantine-props/themeOverride";
import type {
	IModelStateWireCreateData,
	IModelStateWireCreateResult,
	IModelStateWireImportData,
	IModelStateWireImportResult,
} from "../../model-state/config/modelStateWire";
import type {JsonSchema} from "../lib/zodToJsonSchema";

/**
 * CrossWindow message type: agent asks App Builder which tools exist.
 * Payload is unused. Reply is {@link IListToolsReply}.
 */
export const MESSAGE_TYPE_LIST_TOOLS = "LIST_TOOLS";

/**
 * CrossWindow message type: agent asks App Builder to run one tool.
 * Payload is {@link IExecuteToolData}. Reply is the handler JSON (never a throw).
 */
export const MESSAGE_TYPE_EXECUTE_TOOL = "EXECUTE_TOOL";

/**
 * CrossWindow message type: agent asks App Builder for Agent config prompt fields.
 * Payload is unused. Reply is {@link IAgentConfigReply} or `null` when agents[] is
 * missing/empty. Includes `profileName` when the agent sets a non-empty one.
 * Never throws across the wire.
 */
export const MESSAGE_TYPE_GET_AGENT_CONFIG = "GET_AGENT_CONFIG";

/**
 * CrossWindow message type: agent asks App Builder for controller session fields
 * used to authenticate (`jwtToken`) and identify the model (`slug`, `modelStateId`).
 * Payload is unused. Reply is {@link IAgentSessionInfo} (never `null`).
 */
export const MESSAGE_TYPE_GET_SESSION_INFO = "GET_SESSION_INFO";

/**
 * CrossWindow message type: agent asks App Builder for a new geometry JWT.
 * Payload is unused. Reply is `{ jwtToken }`. Throws when this session has
 * no `refreshJwtToken` callback.
 */
export const MESSAGE_TYPE_REFRESH_JWT_TOKEN = "REFRESH_JWT_TOKEN";

/**
 * CrossWindow message type: agent asks App Builder for the complete theme
 * created by `useCustomTheme`. Payload is unused. Reply is {@link IAgentTheme}
 * (`{}` until that hook has published a theme). Never throws across the wire.
 */
export const MESSAGE_TYPE_GET_THEME = "GET_THEME";

/**
 * CrossWindow message type: App Builder tells the agent that `useCustomTheme`
 * published a new theme. Payload is unused. The agent calls `getTheme` to read it.
 */
export const MESSAGE_TYPE_THEME_UPDATED = "THEME_UPDATED";

/**
 * CrossWindow message type: agent asks App Builder to snapshot the current model.
 * Not an agent tool — omitted from `listTools`. Payload is
 * {@link IToolsApiCreateModelStateData}. Reply is {@link IToolsApiCreateModelStateResult}.
 */
export const MESSAGE_TYPE_CREATE_MODEL_STATE = "CREATE_MODEL_STATE";

/**
 * CrossWindow message type: agent asks App Builder to load a saved model state.
 * Not an agent tool — omitted from `listTools`. Payload is
 * {@link IToolsApiImportModelStateData}. Reply is {@link IToolsApiImportModelStateResult}.
 */
export const MESSAGE_TYPE_IMPORT_MODEL_STATE = "IMPORT_MODEL_STATE";

/**
 * CrossWindow message type: agent asks App Builder to download an https file
 * and upload it to a file parameter. Not an agent tool — omitted from
 * `listTools`. Payload is {@link IUploadParameterFileData}. Reply is
 * {@link IUploadParameterFileResult}.
 */
export const MESSAGE_TYPE_UPLOAD_PARAMETER_FILE = "UPLOAD_PARAMETER_FILE";

/**
 * CrossWindow reverse call: App Builder asks the agent window for an https
 * download URL while `EXECUTE_TOOL` for that `callId` is still in flight.
 * Payload is {@link IResolveThreadFileUrlData}. Reply is
 * {@link IResolveThreadFileUrlResult}.
 */
export const MESSAGE_TYPE_RESOLVE_THREAD_FILE_URL =
	"RESOLVE_THREAD_FILE_URL";

/** Resolves an absolute thread path to an https download URL. No lifetime argument. */
export type ThreadFileUrlResolver = (path: string) => Promise<string>;

export interface IListToolsOptions {
	/** `true` when this agent can answer {@link MESSAGE_TYPE_RESOLVE_THREAD_FILE_URL}. */
	supportsThreadFileUrl?: boolean;
}

export interface IExecuteToolOptions {
	resolveThreadFileUrl?: ThreadFileUrlResolver;
}

export interface IResolveThreadFileUrlData {
	callId: string;
	path: string;
}

export interface IResolveThreadFileUrlResult {
	url: string;
}

export type AgentToolExecutionContext = {
	resolveThreadFileUrl?: ThreadFileUrlResolver;
	/** Overlaps WebMCP execute options `{signal}` so that object is assignable here. */
	signal?: AbortSignal;
};

/**
 * CrossWindow handshake name for ToolsApi (same role as ECommerce's ready handshake).
 * Listeners for LIST_TOOLS / EXECUTE_TOOL / GET_AGENT_CONFIG / GET_SESSION_INFO /
 * REFRESH_JWT_TOKEN / GET_THEME / CREATE_MODEL_STATE / IMPORT_MODEL_STATE /
 * UPLOAD_PARAMETER_FILE / GET_DOWNLOAD_EXPORT_FILE must be registered **before** this runs,
 * or the agent can send into a window that is not listening yet.
 */
export const MESSAGE_TYPE_TOOLS_API_HANDSHAKE = "TOOLS_API_HANDSHAKE";

/** CrossWindow `name` of the App Builder side (server / connector). */
export const TOOLS_API_NAME_APP = "tools_app";

/** CrossWindow `name` of the agent side (client). */
export const TOOLS_API_NAME_AGENT = "tools_agent";

/** Default CrossWindow timeout for handshake and request/reply (ms). */
export const TOOLS_API_TIMEOUT_MS = 20000;

/** CrossWindow timeout for {@link MESSAGE_TYPE_UPLOAD_PARAMETER_FILE} (ms). */
export const UPLOAD_PARAMETER_FILE_TIMEOUT_MS = 180_000;

/** One tool as advertised by `listTools()` (schema-only; execution stays in App Builder). */
export interface IListToolsTool {
	name: string;
	description: string;
	inputSchema: JsonSchema;
}

export interface IListToolsReply {
	tools: IListToolsTool[];
}

/**
 * Body of EXECUTE_TOOL. `name` is a resolved generic or specific tool name (snake_case).
 * `callId` is set by {@link IToolsApi.execute} when the caller passes a thread-file resolver.
 */
export interface IExecuteToolData {
	name: string;
	input: unknown;
	callId?: string;
}

/**
 * Agent config fields ToolsApi exposes after handshake.
 * Subset of `IAppBuilderAgent` — never the full object (`genericTools` /
 * `specificTools` stay in App Builder).
 */
export interface IAgentConfigReply {
	id: string;
	name: string;
	message: string;
	/**
	 * Optional name of the settings profile to use for this agent.
	 * Leave empty to use the default profile.
	 */
	profileName?: string;
	/**
	 * Resolved AgentUi history flag. Older hosts omit it; the agent then keeps
	 * the history sidebar.
	 */
	showThreadHistory?: boolean;
	/**
	 * Resolved AgentUi load flag. Older hosts omit it; the agent then resumes
	 * the latest thread when one exists.
	 */
	createThreadOnLoad?: boolean;
	/**
	 * Resolved `ask_user_question` setting: `true` when the agent may ask the
	 * user questions. App Builder does not run this tool; the agent chat
	 * registers it. Older hosts omit it; the agent then registers the tool.
	 */
	askUserQuestion?: boolean;
}

/**
 * `{ id, name, message, profileName? }` from parameterized Agent config, or
 * `null` when `agents[]` is missing/empty. Strips other `IAppBuilderAgent`
 * fields. A missing or empty `profileName` is omitted so the agent uses its
 * default profile. History and load flags are resolved AgentUi values, not
 * fields of the agent. `askUserQuestion` is resolved from the agent's generic
 * tool settings by `isAskUserQuestionAllowed`.
 */
export function agentConfigReplyFrom(
	agent: IAgentConfigReply | null | undefined,
	showThreadHistory?: boolean,
	createThreadOnLoad?: boolean,
	askUserQuestion?: boolean,
): IAgentConfigReply | null {
	if (agent == null) {
		return null;
	}
	const reply: IAgentConfigReply = {
		id: agent.id,
		name: agent.name,
		message: agent.message,
	};
	if (typeof agent.profileName === "string" && agent.profileName !== "") {
		reply.profileName = agent.profileName;
	}
	if (typeof showThreadHistory === "boolean") {
		reply.showThreadHistory = showThreadHistory;
	}
	if (typeof createThreadOnLoad === "boolean") {
		reply.createThreadOnLoad = createThreadOnLoad;
	}
	if (typeof askUserQuestion === "boolean") {
		reply.askUserQuestion = askUserQuestion;
	}
	return reply;
}

/**
 * Controller session fields ToolsApi exposes after handshake.
 * Sourced from the App Builder session DTO, not from `IAppBuilder.agents[0]`.
 * All fields optional: ticket-only sessions omit `jwtToken` (and often `slug`).
 */
export interface IAgentSessionInfo {
	jwtToken?: string;
	slug?: string;
	modelStateId?: string;
}

/**
 * `{ jwtToken, slug, modelStateId }` from the controller session, omitting empty
 * or missing fields. `null` / `undefined` → `{}`. Never returns `null`.
 */
export function agentSessionInfoFrom(
	session: IAgentSessionInfo | null | undefined,
): IAgentSessionInfo {
	if (session == null) {
		return {};
	}
	const result: IAgentSessionInfo = {};
	if (session.jwtToken) {
		result.jwtToken = session.jwtToken;
	}
	if (session.slug) {
		result.slug = session.slug;
	}
	if (session.modelStateId) {
		result.modelStateId = session.modelStateId;
	}
	return result;
}

/**
 * JSON form of the theme `useCustomTheme` built (defaults, global overrides,
 * and the theme file). `{}` when that hook has not published yet.
 * Functions are omitted; they cannot cross the window.
 */
export type IAgentTheme = MantineThemeOverrideProps;

/** Create-model-state payload sent across ToolsApi. */
export type IToolsApiCreateModelStateData = IModelStateWireCreateData;

/** Reply from {@link IToolsApi.createModelState}. `modelStateId` is absent when no session is open. */
export type IToolsApiCreateModelStateResult = IModelStateWireCreateResult;

/** Payload for {@link IToolsApi.importModelState}. */
export type IToolsApiImportModelStateData = IModelStateWireImportData;

/** Reply from {@link IToolsApi.importModelState}. */
export type IToolsApiImportModelStateResult = IModelStateWireImportResult;

/** Body of UPLOAD_PARAMETER_FILE. `size` is the declared byte length. */
export interface IUploadParameterFileData {
	name: string;
	url: string;
	size: number;
	sessionId?: string;
	filename?: string;
}

/** Reply from {@link IToolsApi.uploadParameterFile}. */
export interface IUploadParameterFileResult {
	fileId: string;
}

/**
 * CrossWindow message type: agent asks App Builder for one file from a download export.
 * Not an agent tool — omitted from `listTools`. Payload is
 * {@link IToolsApiGetDownloadExportFileData}. Reply is
 * {@link IToolsApiGetDownloadExportFileResult}.
 */
export const MESSAGE_TYPE_GET_DOWNLOAD_EXPORT_FILE = "GET_DOWNLOAD_EXPORT_FILE";

export const GET_DOWNLOAD_EXPORT_FILE_TIMEOUT_MS = 180_000;

/** Payload for {@link IToolsApi.getDownloadExportFile}. */
export interface IToolsApiGetDownloadExportFileData {
	name: string;
	index: number;
	version: string;
	sessionId?: string;
	maximumBytes?: number;
}

/**
 * Success reply from {@link IToolsApi.getDownloadExportFile}.
 * `contents` is standard padded base64 of the raw bytes.
 * `contentType` is omitted when the export part has none.
 * Failure rejects. The rejection is not this object.
 */
export type IToolsApiGetDownloadExportFileResult = {
	filename: string;
	contents: string;
	contentType?: string;
};

export type GetDownloadExportFileHandler = (
	input: unknown,
) => Promise<IToolsApiGetDownloadExportFileResult>;

/**
 * Agent-window **client**. Lives in the peer that does **not** run tool handlers.
 *
 * Obtained via {@link IToolsApiFactory.getClientApi} (peer `Window`) or
 * {@link IToolsApiFactory.getParentClientApi} (`window.parent`).
 *
 * Await `peerIsReady` (or let `listTools` / `execute` / `getAgentConfig` /
 * `getSessionInfo` / `getTheme` / `createModelState` / `importModelState` /
 * `getDownloadExportFile` await it) before assuming App Builder is listening.
 *
 * `createModelState` and `importModelState` snapshot and restore the App Builder
 * model. `getDownloadExportFile` returns one download-export file as base64.
 * They are not agent tools and do not appear in `listTools`.
 */
export interface IToolsApi {
	readonly peerIsReady: Promise<ICrossWindowPeerInfo>;
	listTools(options?: IListToolsOptions): Promise<IListToolsReply>;
	execute(
		data: IExecuteToolData,
		options?: IExecuteToolOptions,
	): Promise<unknown>;
	getAgentConfig(): Promise<IAgentConfigReply | null>;
	getSessionInfo(): Promise<IAgentSessionInfo>;
	/**
	 * New geometry JWT from the viewer session's `refreshJwtToken` callback.
	 * App Builder also stores it with `setJwtToken`. Throws when this session
	 * cannot refresh.
	 */
	refreshJwtToken(): Promise<{jwtToken: string}>;
	/** Complete theme from `useCustomTheme`. `{}` until that hook has published. */
	getTheme(): Promise<IAgentTheme>;
	/**
	 * Fires when App Builder publishes a new `useCustomTheme` result.
	 * Call `getTheme` to read it. Returns an unsubscribe function.
	 */
	onThemeUpdated(listener: () => void): () => void;
	createModelState(
		data?: IToolsApiCreateModelStateData,
	): Promise<IToolsApiCreateModelStateResult>;
	importModelState(
		data: IToolsApiImportModelStateData,
	): Promise<IToolsApiImportModelStateResult>;
	/**
	 * Download an https file and upload it to a file parameter.
	 * Not an agent tool — omitted from `listTools`.
	 * Uses {@link UPLOAD_PARAMETER_FILE_TIMEOUT_MS}.
	 *
	 * The agent passes a presigned URL. That URL must not enter the agent's
	 * LLM context. A generic tool would expose this input schema through
	 * `listTools`, and the agent would have to rewrite the schema so the
	 * model never sees the URL.
	 */
	uploadParameterFile(
		data: IUploadParameterFileData,
	): Promise<IUploadParameterFileResult>;
	/**
	 * One file from a download export, as standard base64.
	 * Not an agent tool and omitted from `listTools`.
	 * Uses {@link GET_DOWNLOAD_EXPORT_FILE_TIMEOUT_MS}, not the 20s default.
	 */
	getDownloadExportFile(
		data: IToolsApiGetDownloadExportFileData,
	): Promise<IToolsApiGetDownloadExportFileResult>;
}

/**
 * Agent-window **client** factory. Same CrossWindow pattern as ECommerce,
 * roles inverted: App Builder is the server, the agent window is the client.
 *
 * Default names: this side `"agent"`, peer `"app"`. Timeout 20s unless
 * `options.timeout` overrides.
 *
 * Topology is **not** auto-detected. The caller passes the peer `Window`:
 * - App Builder `window.open` agent → client uses `opener`
 * - Agent iframe inside App Builder → client uses the App Builder frame
 * - App Builder iframe inside host agent → client uses {@link getParentClientApi}
 */
export interface IToolsApiFactory {
	/**
	 * Client in the agent window, talking to an explicit App Builder `Window`.
	 * Default names: this side `"agent"`, peer `"app"`.
	 */
	getClientApi(
		window: Window,
		name?: string,
		peerName?: string,
		options?: ICrossWindowApiOptions,
	): Promise<IToolsApi>;
	/**
	 * Client that talks to `window.parent` (App Builder iframe inside a host agent).
	 * Default names: this side `"agent"`, peer `"app"`.
	 */
	getParentClientApi(
		name?: string,
		peerName?: string,
		options?: ICrossWindowApiOptions,
	): Promise<IToolsApi>;
}
