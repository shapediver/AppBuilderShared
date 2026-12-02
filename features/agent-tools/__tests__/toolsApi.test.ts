/**
 * @jest-environment jsdom
 */
import type {IShapeDiverParameter} from "@AppBuilderLib/entities/parameter/config/parameter";
import type {
	ICrossWindowApi,
	ICrossWindowFactory,
	ICrossWindowPeerInfo,
} from "@AppBuilderLib/shared/config/crosswindowapi/crosswindowapi";
import {useResolvedThemeStore} from "@AppBuilderLib/shared/model/useResolvedThemeStore";
import {ResParameterType} from "@shapediver/sdk.geometry-api-sdk-v2";
import type {ISessionApi} from "@shapediver/viewer.session";
import {ReadableStream} from "node:stream/web";
import type {IAppBuilderAgent} from "../../appbuilder/config/appbuilderagent";
import {ToolsApi, ToolsApiFactoryClass} from "../api/toolsApi";
import {
	ToolsApiConnector,
	ToolsApiConnectorFactoryClass,
} from "../api/toolsApiConnector";
import {IN_SCOPE_GENERIC_TOOL_NAMES} from "../config/inScopeGenericTools";
import type {ExecutableSpecificTool} from "../config/resolveSpecificTools";
import {resolveToolset} from "../config/resolveToolset";
import {
	GET_DOWNLOAD_EXPORT_FILE_TIMEOUT_MS,
	MESSAGE_TYPE_CREATE_MODEL_STATE,
	MESSAGE_TYPE_EXECUTE_TOOL,
	MESSAGE_TYPE_GET_AGENT_CONFIG,
	MESSAGE_TYPE_GET_DOWNLOAD_EXPORT_FILE,
	MESSAGE_TYPE_GET_SESSION_INFO,
	MESSAGE_TYPE_GET_THEME,
	MESSAGE_TYPE_IMPORT_MODEL_STATE,
	MESSAGE_TYPE_LIST_TOOLS,
	MESSAGE_TYPE_RESOLVE_THREAD_FILE_URL,
	TOOLS_API_NAME_AGENT,
	TOOLS_API_NAME_APP,
} from "../config/toolsApi";
import type {IToolsApiHandlerMap} from "../config/toolsApiConnector";
import {
	executeResolvedTool,
	unknownToolResult,
} from "../lib/executeResolvedTool";
import {listToolsFromResolved} from "../lib/listToolsFromResolved";
import {uploadParameterFile} from "../lib/uploadParameterFile";

function screenshotOnlyAgent(): IAppBuilderAgent {
	return {
		id: "a",
		name: "A",
		message: "hi",
		useGenericToolDefaults: false,
		genericTools: [{name: "get_screenshot"}],
	};
}

function stubHandlers(
	overrides: Partial<IToolsApiHandlerMap> = {},
): IToolsApiHandlerMap {
	const unused = async () => ({unused: true});
	return {
		list_parameter_definitions: unused,
		get_parameter_values: unused,
		set_parameter_values: unused,
		list_action_controls: unused,
		trigger_action_control: unused,
		set_camera: unused,
		get_camera: unused,
		get_screenshot: unused,
		get_output: unused,
		list_export_definitions: unused,
		request_export: unused,
		...overrides,
	};
}

describe("listToolsFromResolved", () => {
	it("lists every default in-scope tool with description and inputSchema", () => {
		const {tools} = listToolsFromResolved(resolveToolset(undefined));
		expect(tools.map((t) => t.name)).toEqual([
			...IN_SCOPE_GENERIC_TOOL_NAMES,
		]);
		for (const tool of tools) {
			expect(typeof tool.description).toBe("string");
			expect(tool.description.length).toBeGreaterThan(0);
			expect(tool.inputSchema).toEqual(expect.any(Object));
		}
	});

	it("lists only get_screenshot when defaults are off and overlay is screenshot-only", () => {
		const {tools} = listToolsFromResolved(
			resolveToolset(screenshotOnlyAgent()),
		);
		expect(tools.map((t) => t.name)).toEqual(["get_screenshot"]);
	});

	it("returns an empty tools array for an empty resolved set", () => {
		expect(listToolsFromResolved([]).tools).toEqual([]);
	});

	it("lists generic tools before specific tools", () => {
		const {tools} = listToolsFromResolved(
			resolveToolset(screenshotOnlyAgent()),
			[
				{
					name: "set_length",
					description: "Set length",
					inputSchema: {type: "object"},
					action: undefined,
				},
			],
		);
		expect(tools.map((tool) => tool.name)).toEqual([
			"get_screenshot",
			"set_length",
		]);
		expect(tools[1]?.inputSchema).toEqual({type: "object"});
	});

	it("LIST_TOOLS includes both export tools with defaults and neither when genericTools is empty", async () => {
		const listedNames = async (
			agent: Parameters<typeof resolveToolset>[0] | "defaults",
		) => {
			const mock = createMockCrossWindowApi();
			const resolved =
				agent === "defaults"
					? resolveToolset(undefined)
					: resolveToolset(agent);
			const connector = new ToolsApiConnector(
				resolved,
				stubHandlers(),
				mock,
			);
			const client = new ToolsApi(mock);
			await Promise.all([connector.peerIsReady, client.peerIsReady]);
			const {tools} = await client.listTools();
			connector.cancel();
			return tools.map((tool) => tool.name);
		};

		const defaults = await listedNames("defaults");
		expect(defaults).toEqual(
			expect.arrayContaining([
				"list_export_definitions",
				"request_export",
			]),
		);
		expect(defaults).not.toContain("getDownloadExportFile");

		const empty = await listedNames({
			id: "a",
			name: "A",
			message: "hi",
			useGenericToolDefaults: false,
			genericTools: [],
		});
		expect(empty).not.toContain("list_export_definitions");
		expect(empty).not.toContain("request_export");
		expect(empty).not.toContain("getDownloadExportFile");
	});
});

describe("getDownloadExportFile on an empty resolved set", () => {
	it("does not list the file method", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector([], stubHandlers(), mock);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		const {tools} = await client.listTools();
		expect(tools).toEqual([]);
		connector.cancel();
	});

	it("calls the callback and returns the file object", async () => {
		const getDownloadExportFile = jest.fn(async () => ({
			filename: "Drawings.stl",
			contents: "AQID",
			contentType: "model/stl",
		}));
		const mock = createMockCrossWindowApi();
		const sent: Array<{type: string; data: unknown; timeout?: number}> = [];
		const inner = mock.send.bind(mock);
		mock.send = (async (type: string, data: unknown, timeout?: number) => {
			sent.push({type, data, timeout});
			return inner(type, data, timeout);
		}) as ICrossWindowApi["send"];
		const connector = new ToolsApiConnector(
			[],
			stubHandlers(),
			mock,
			undefined,
			undefined,
			undefined,
			[],
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			getDownloadExportFile,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		const fileInput = {name: "Drawings", index: 0, version: "v1"};
		await expect(client.getDownloadExportFile(fileInput)).resolves.toEqual({
			filename: "Drawings.stl",
			contents: "AQID",
			contentType: "model/stl",
		});
		expect(getDownloadExportFile).toHaveBeenCalledWith(fileInput);
		expect(sent).toContainEqual({
			type: MESSAGE_TYPE_GET_DOWNLOAD_EXPORT_FILE,
			data: fileInput,
			timeout: GET_DOWNLOAD_EXPORT_FILE_TIMEOUT_MS,
		});
		connector.cancel();
	});

	it("rejects when the callback is missing", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector([], stubHandlers(), mock);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(
			client.getDownloadExportFile({
				name: "Drawings",
				index: 0,
				version: "v1",
			}),
		).rejects.toThrow("Download export file is not available.");
		connector.cancel();
	});

	it("rejects when the file handler throws", async () => {
		const getDownloadExportFile = jest.fn(async () => {
			throw new Error("Export file is 10 bytes, above the maximum of 4.");
		});
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			[],
			stubHandlers(),
			mock,
			undefined,
			undefined,
			undefined,
			[],
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			getDownloadExportFile,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(
			client.getDownloadExportFile({
				name: "Drawings",
				index: 0,
				version: "v1",
			}),
		).rejects.toThrow("Export file is 10 bytes, above the maximum of 4.");
		expect(getDownloadExportFile).toHaveBeenCalledWith({
			name: "Drawings",
			index: 0,
			version: "v1",
		});
		connector.cancel();
	});

	it('execute of an unknown name is still Tool "nope" does not exist', async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector([], stubHandlers(), mock);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(
			client.execute({name: "nope", input: {}}),
		).resolves.toEqual({
			success: false,
			message: 'Tool "nope" does not exist.',
		});
		connector.cancel();
	});
});

describe("executeResolvedTool", () => {
	it("calls the matching handler with input and returns its JSON", async () => {
		const get_screenshot = jest.fn(async (input: unknown) => ({
			success: true,
			echo: input,
		}));
		const result = await executeResolvedTool(
			"get_screenshot",
			{viewportId: "vp"},
			resolveToolset(undefined),
			stubHandlers({get_screenshot}),
		);
		expect(get_screenshot).toHaveBeenCalledWith({viewportId: "vp"});
		expect(result).toEqual({success: true, echo: {viewportId: "vp"}});
	});

	it("returns JSON for an unknown name without calling handlers", async () => {
		const handlers = stubHandlers();
		const spy = jest.spyOn(handlers, "get_screenshot");
		const result = await executeResolvedTool(
			"nope",
			{},
			resolveToolset(undefined),
			handlers,
		);
		expect(result).toEqual({
			success: false,
			message: 'Tool "nope" does not exist.',
		});
		expect(spy).not.toHaveBeenCalled();
	});

	it("treats a handler that is not in resolved as unknown", async () => {
		const list_parameter_definitions = jest.fn(async () => ({
			parameters: [],
		}));
		const result = await executeResolvedTool(
			"list_parameter_definitions",
			{},
			resolveToolset(screenshotOnlyAgent()),
			stubHandlers({list_parameter_definitions}),
		);
		expect(result).toEqual({
			success: false,
			message: 'Tool "list_parameter_definitions" does not exist.',
		});
		expect(list_parameter_definitions).not.toHaveBeenCalled();
	});

	it("calls a specific tool execute and returns its JSON", async () => {
		const execute = jest.fn(async () => ({success: true, applied: 4}));
		const specific: ExecutableSpecificTool = {
			name: "set_length",
			description: "Set length",
			inputSchema: {type: "object"},
			action: undefined,
			execute,
		};
		const result = await executeResolvedTool(
			"set_length",
			{length: 4},
			[],
			stubHandlers(),
			[specific],
		);
		expect(execute).toHaveBeenCalledWith({length: 4});
		expect(result).toEqual({success: true, applied: 4});
	});

	it("wraps a specific tool execute throw as JSON", async () => {
		const specific: ExecutableSpecificTool = {
			name: "set_length",
			description: "Set length",
			inputSchema: {type: "object"},
			action: undefined,
			execute: async () => {
				throw new Error("specific boom");
			},
		};
		const result = await executeResolvedTool(
			"set_length",
			{},
			[],
			stubHandlers(),
			[specific],
		);
		expect(result).toEqual({success: false, message: "specific boom"});
	});

	it("wraps handler throw as JSON", async () => {
		const result = await executeResolvedTool(
			"get_screenshot",
			{},
			resolveToolset(undefined),
			stubHandlers({
				get_screenshot: async () => {
					throw new Error("boom");
				},
			}),
		);
		expect(result).toEqual({success: false, message: "boom"});
	});
});

function createMockCrossWindowApi(options?: {
	handshake?: () => Promise<ICrossWindowPeerInfo>;
}): ICrossWindowApi & {cancelHandshake: jest.Mock} {
	const handlers = new Map<string, (data: unknown) => Promise<unknown>>();
	const peer: ICrossWindowPeerInfo = {origin: "test", name: "agent"};
	return {
		name: "app",
		peerName: "agent",
		peerIsReady: Promise.resolve(peer),
		send: async (type, data) => {
			const handler = handlers.get(type);
			if (!handler) {
				throw new Error(`No handler for ${type}`);
			}
			return handler(data) as never;
		},
		on: (type, handler) => {
			handlers.set(type, handler as (data: unknown) => Promise<unknown>);
			return {
				cancel: () => {
					handlers.delete(type);
				},
			};
		},
		once: async () => {
			throw new Error("once unused in ToolsApi tests");
		},
		handshake: options?.handshake ?? (async () => peer),
		cancelHandshake: jest.fn(),
	};
}

describe("ToolsApi over mock ICrossWindowApi", () => {
	it("listTools returns the resolved set", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		const {tools} = await client.listTools();
		expect(tools.map((t) => t.name)).toEqual([
			...IN_SCOPE_GENERIC_TOOL_NAMES,
		]);
		connector.cancel();
	});

	it("listTools never includes ask_user_question, even when the agent allows it", async () => {
		const mock = createMockCrossWindowApi();
		const agent: IAppBuilderAgent = {
			...screenshotOnlyAgent(),
			genericTools: [
				{name: "ask_user_question"},
				{name: "get_screenshot"},
			],
		};
		const connector = new ToolsApiConnector(
			resolveToolset(agent),
			stubHandlers(),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		const {tools} = await client.listTools();
		expect(tools.map((t) => t.name)).toEqual(["get_screenshot"]);
		expect(tools.map((t) => t.name)).not.toContain("ask_user_question");
		connector.cancel();
	});

	it("getAgentConfig includes the resolved askUserQuestion flag", async () => {
		for (const allowed of [true, false]) {
			const mock = createMockCrossWindowApi();
			const agent = screenshotOnlyAgent();
			const connector = new ToolsApiConnector(
				resolveToolset(agent),
				stubHandlers(),
				mock,
				undefined,
				agent,
				undefined,
				[],
				undefined,
				undefined,
				undefined,
				undefined,
				allowed,
			);
			const client = new ToolsApi(mock);
			await Promise.all([connector.peerIsReady, client.peerIsReady]);
			await expect(client.getAgentConfig()).resolves.toEqual({
				id: "a",
				name: "A",
				message: "hi",
				askUserQuestion: allowed,
			});
			connector.cancel();
		}
	});

	it("getAgentConfig returns id, name, and message from the parameterized Agent config", async () => {
		const mock = createMockCrossWindowApi();
		const agent = screenshotOnlyAgent();
		const connector = new ToolsApiConnector(
			resolveToolset(agent),
			stubHandlers(),
			mock,
			undefined,
			agent,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.getAgentConfig()).resolves.toEqual({
			id: "a",
			name: "A",
			message: "hi",
		});
		connector.cancel();
	});

	it("getAgentConfig includes a non-empty profileName and omits an empty one", async () => {
		const withName = createMockCrossWindowApi();
		const connectorWithName = new ToolsApiConnector(
			resolveToolset(screenshotOnlyAgent()),
			stubHandlers(),
			withName,
			undefined,
			{...screenshotOnlyAgent(), profileName: "org-default"},
		);
		const clientWithName = new ToolsApi(withName);
		await Promise.all([
			connectorWithName.peerIsReady,
			clientWithName.peerIsReady,
		]);
		await expect(clientWithName.getAgentConfig()).resolves.toEqual({
			id: "a",
			name: "A",
			message: "hi",
			profileName: "org-default",
		});
		connectorWithName.cancel();

		const empty = createMockCrossWindowApi();
		const connectorEmpty = new ToolsApiConnector(
			resolveToolset(screenshotOnlyAgent()),
			stubHandlers(),
			empty,
			undefined,
			{...screenshotOnlyAgent(), profileName: ""},
		);
		const clientEmpty = new ToolsApi(empty);
		await Promise.all([
			connectorEmpty.peerIsReady,
			clientEmpty.peerIsReady,
		]);
		await expect(clientEmpty.getAgentConfig()).resolves.toEqual({
			id: "a",
			name: "A",
			message: "hi",
		});
		connectorEmpty.cancel();
	});

	it("getAgentConfig includes AgentUi flags when the host passes them", async () => {
		const mock = createMockCrossWindowApi();
		const agent = screenshotOnlyAgent();
		const connector = new ToolsApiConnector(
			resolveToolset(agent),
			stubHandlers(),
			mock,
			undefined,
			agent,
			undefined,
			[],
			false,
			true,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.getAgentConfig()).resolves.toEqual({
			id: "a",
			name: "A",
			message: "hi",
			showThreadHistory: false,
			createThreadOnLoad: true,
		});
		connector.cancel();
	});

	it("getAgentConfig omits genericTools and specificTools", async () => {
		const mock = createMockCrossWindowApi();
		const agent: IAppBuilderAgent = {
			...screenshotOnlyAgent(),
			specificTools: [
				{
					name: "do_thing",
					inputSchema: {type: "object"},
				},
			],
		};
		const connector = new ToolsApiConnector(
			resolveToolset(agent),
			stubHandlers(),
			mock,
			undefined,
			agent,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		const reply = await client.getAgentConfig();
		expect(reply).not.toHaveProperty("genericTools");
		expect(reply).not.toHaveProperty("specificTools");
		expect(reply).not.toHaveProperty("useGenericToolDefaults");
		connector.cancel();
	});

	it("getAgentConfig returns null when Agent config is missing, does not throw", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.getAgentConfig()).resolves.toBeNull();
		connector.cancel();
	});

	it("getAgentConfig returns null for empty agents[], does not throw", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
			undefined,
			undefined,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.getAgentConfig()).resolves.toBeNull();
		connector.cancel();
	});

	it("getSessionInfo returns jwtToken, slug, and modelStateId", async () => {
		const mock = createMockCrossWindowApi();
		const sessionInfo = {
			jwtToken: "tok",
			slug: "my-model",
			modelStateId: "ms-1",
		};
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
			undefined,
			undefined,
			sessionInfo,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.getSessionInfo()).resolves.toEqual(sessionInfo);
		connector.cancel();
	});

	it("refreshJwtToken stores the session callback result", async () => {
		const mock = createMockCrossWindowApi();
		const sessionInfo = {jwtToken: "old", slug: "my-model"};
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
			undefined,
			undefined,
			sessionInfo,
			[],
			undefined,
			undefined,
			undefined,
			async () => "next-token",
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.refreshJwtToken()).resolves.toEqual({
			jwtToken: "next-token",
		});
		await expect(client.getSessionInfo()).resolves.toEqual({
			jwtToken: "next-token",
			slug: "my-model",
		});
		connector.cancel();
	});

	it("refreshJwtToken throws when the session cannot refresh", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.refreshJwtToken()).rejects.toThrow(
			"App Builder cannot refresh the JWT for this session.",
		);
		connector.cancel();
	});

	it("getSessionInfo omits empty and missing fields", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
			undefined,
			undefined,
			{jwtToken: "tok", slug: "", modelStateId: undefined},
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.getSessionInfo()).resolves.toEqual({
			jwtToken: "tok",
		});
		connector.cancel();
	});

	it("getSessionInfo returns {} when session info is missing, does not throw", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.getSessionInfo()).resolves.toEqual({});
		connector.cancel();
	});

	it("getSessionInfo is independent of Agent config", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
			undefined,
			undefined,
			{slug: "my-model"},
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.getAgentConfig()).resolves.toBeNull();
		await expect(client.getSessionInfo()).resolves.toEqual({
			slug: "my-model",
		});
		connector.cancel();
	});

	it("handshake then listTools, execute, getAgentConfig, and getSessionInfo all work", async () => {
		const mock = createMockCrossWindowApi();
		const agent = screenshotOnlyAgent();
		const get_screenshot = jest.fn(async () => ({success: true}));
		const sessionInfo = {
			jwtToken: "tok",
			slug: "my-model",
			modelStateId: "ms-1",
		};
		const connector = new ToolsApiConnector(
			resolveToolset(agent),
			stubHandlers({get_screenshot}),
			mock,
			undefined,
			agent,
			sessionInfo,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		const {tools} = await client.listTools();
		expect(tools.map((t) => t.name)).toEqual(["get_screenshot"]);
		await expect(
			client.execute({name: "get_screenshot", input: {}}),
		).resolves.toEqual({success: true});
		await expect(client.getAgentConfig()).resolves.toEqual({
			id: "a",
			name: "A",
			message: "hi",
		});
		await expect(client.getSessionInfo()).resolves.toEqual(sessionInfo);
		await expect(client.getTheme()).resolves.toEqual({});
		connector.cancel();
	});

	it("getTheme returns the theme published by useCustomTheme", async () => {
		const mock = createMockCrossWindowApi();
		const theme = {
			primaryColor: "teal",
			defaultRadius: "md",
			components: {
				Button: {defaultProps: {variant: "filled"}},
			},
		};
		useResolvedThemeStore.getState().setTheme(theme);
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.getTheme()).resolves.toEqual(theme);
		useResolvedThemeStore.getState().setTheme({
			primaryColor: "gray",
		});
		await expect(client.getTheme()).resolves.toEqual({
			primaryColor: "gray",
		});
		useResolvedThemeStore.getState().setTheme({});
		connector.cancel();
	});

	it("tells the agent to call getTheme again when the published theme changes", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		const updates: string[] = [];
		client.onThemeUpdated(() => {
			updates.push("theme");
		});
		useResolvedThemeStore.getState().setTheme({primaryColor: "teal"});
		await Promise.resolve();
		await Promise.resolve();
		expect(updates).toEqual(["theme"]);
		await expect(client.getTheme()).resolves.toEqual({
			primaryColor: "teal",
		});
		connector.cancel();
		useResolvedThemeStore.getState().setTheme({primaryColor: "gray"});
		await Promise.resolve();
		await Promise.resolve();
		expect(updates).toEqual(["theme"]);
		useResolvedThemeStore.getState().setTheme({});
	});

	it("execute routes to the handler through EXECUTE_TOOL", async () => {
		const mock = createMockCrossWindowApi();
		const get_screenshot = jest.fn(async (input: unknown) => ({
			success: true,
			input,
		}));
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers({get_screenshot}),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		const result = await client.execute({
			name: "get_screenshot",
			input: {viewportId: "vp"},
		});
		expect(get_screenshot).toHaveBeenCalledWith({viewportId: "vp"});
		expect(result).toEqual({
			success: true,
			input: {viewportId: "vp"},
		});
		connector.cancel();
	});

	it("execute of a name not in resolved does not call the handler", async () => {
		const mock = createMockCrossWindowApi();
		const list_parameter_definitions = jest.fn(async () => ({
			parameters: [],
		}));
		const connector = new ToolsApiConnector(
			resolveToolset(screenshotOnlyAgent()),
			stubHandlers({list_parameter_definitions}),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		const result = await client.execute({
			name: "list_parameter_definitions",
			input: {},
		});
		expect(result).toEqual({
			success: false,
			message: 'Tool "list_parameter_definitions" does not exist.',
		});
		expect(list_parameter_definitions).not.toHaveBeenCalled();
		connector.cancel();
	});

	it("EXECUTE_TOOL with missing or non-object data returns unknown-tool JSON, does not throw", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);

		await expect(
			mock.send(MESSAGE_TYPE_EXECUTE_TOOL, undefined),
		).resolves.toEqual(unknownToolResult(""));
		await expect(
			mock.send(MESSAGE_TYPE_EXECUTE_TOOL, null as never),
		).resolves.toEqual(unknownToolResult(""));
		await expect(
			mock.send(MESSAGE_TYPE_EXECUTE_TOOL, {} as never),
		).resolves.toEqual(unknownToolResult(""));

		connector.cancel();
	});

	it("cancel calls cancelHandshake once", () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		expect(mock.cancelHandshake).not.toHaveBeenCalled();
		connector.cancel();
		expect(mock.cancelHandshake).toHaveBeenCalledTimes(1);
	});

	it("createModelState and importModelState are not agent tools", async () => {
		const mock = createMockCrossWindowApi();
		const createModelState = jest.fn(async () => ({modelStateId: "ms-1"}));
		const importModelState = jest.fn(async () => ({
			success: true as const,
			data: {id: "ms-1"},
		}));
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
			undefined,
			undefined,
			undefined,
			[],
			undefined,
			undefined,
			{createModelState, importModelState},
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		const {tools} = await client.listTools();
		expect(tools.map((tool) => tool.name)).not.toContain(
			"createModelState",
		);
		expect(tools.map((tool) => tool.name)).not.toContain(
			"importModelState",
		);
		await expect(
			client.createModelState({includeImage: false}),
		).resolves.toEqual({modelStateId: "ms-1"});
		expect(createModelState).toHaveBeenCalledWith({includeImage: false});
		await expect(
			client.importModelState({modelStateId: "ms-1"}),
		).resolves.toEqual({success: true, data: {id: "ms-1"}});
		expect(importModelState).toHaveBeenCalledWith({modelStateId: "ms-1"});
		connector.cancel();
	});

	it("createModelState and importModelState reject when no handlers are registered", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.createModelState()).rejects.toThrow(
			"Model state is not available.",
		);
		await expect(
			client.importModelState({modelStateId: "ms-1"}),
		).rejects.toThrow("Model state is not available.");
		connector.cancel();
	});

	it("cancel unregisters LIST_TOOLS, EXECUTE_TOOL, GET_AGENT_CONFIG, GET_SESSION_INFO, GET_THEME, and model state", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		connector.cancel();
		await expect(client.listTools()).rejects.toThrow(
			`No handler for ${MESSAGE_TYPE_LIST_TOOLS}`,
		);
		await expect(
			client.execute({name: "get_screenshot", input: {}}),
		).rejects.toThrow(`No handler for ${MESSAGE_TYPE_EXECUTE_TOOL}`);
		await expect(client.getAgentConfig()).rejects.toThrow(
			`No handler for ${MESSAGE_TYPE_GET_AGENT_CONFIG}`,
		);
		await expect(client.getSessionInfo()).rejects.toThrow(
			`No handler for ${MESSAGE_TYPE_GET_SESSION_INFO}`,
		);
		await expect(client.getTheme()).rejects.toThrow(
			`No handler for ${MESSAGE_TYPE_GET_THEME}`,
		);
		await expect(client.createModelState()).rejects.toThrow(
			`No handler for ${MESSAGE_TYPE_CREATE_MODEL_STATE}`,
		);
		await expect(
			client.importModelState({modelStateId: "ms-1"}),
		).rejects.toThrow(`No handler for ${MESSAGE_TYPE_IMPORT_MODEL_STATE}`);
	});

	it("cancel before handshake resolves unregisters both listeners", async () => {
		let resolveHandshake!: (peer: ICrossWindowPeerInfo) => void;
		const pendingHandshake = new Promise<ICrossWindowPeerInfo>(
			(resolve) => {
				resolveHandshake = resolve;
			},
		);
		const mock = createMockCrossWindowApi({
			handshake: () => pendingHandshake,
		});
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		connector.cancel();
		resolveHandshake({origin: "test", name: "agent"});
		await connector.peerIsReady;
		await expect(
			mock.send(MESSAGE_TYPE_LIST_TOOLS, undefined),
		).rejects.toThrow(`No handler for ${MESSAGE_TYPE_LIST_TOOLS}`);
		await expect(
			mock.send(MESSAGE_TYPE_EXECUTE_TOOL, {
				name: "get_screenshot",
				input: {},
			}),
		).rejects.toThrow(`No handler for ${MESSAGE_TYPE_EXECUTE_TOOL}`);
		await expect(
			mock.send(MESSAGE_TYPE_GET_AGENT_CONFIG, undefined),
		).rejects.toThrow(`No handler for ${MESSAGE_TYPE_GET_AGENT_CONFIG}`);
		await expect(
			mock.send(MESSAGE_TYPE_GET_SESSION_INFO, undefined),
		).rejects.toThrow(`No handler for ${MESSAGE_TYPE_GET_SESSION_INFO}`);
		await expect(
			mock.send(MESSAGE_TYPE_CREATE_MODEL_STATE, {}),
		).rejects.toThrow(`No handler for ${MESSAGE_TYPE_CREATE_MODEL_STATE}`);
		await expect(
			mock.send(MESSAGE_TYPE_IMPORT_MODEL_STATE, {modelStateId: "ms-1"}),
		).rejects.toThrow(`No handler for ${MESSAGE_TYPE_IMPORT_MODEL_STATE}`);
	});
});

function createMockCrossWindowFactory(
	api: ICrossWindowApi = createMockCrossWindowApi(),
) {
	const getWindowApi = jest.fn(async () => api);
	const getParentApi = jest.fn(async () => api);
	const factory: ICrossWindowFactory = {getWindowApi, getParentApi};
	return {factory, getWindowApi, getParentApi};
}

describe("ToolsApiFactoryClass defaults", () => {
	const peerWindow = {} as Window;

	it("getClientApi calls getWindowApi with agent/app and default timeout", async () => {
		const {factory, getWindowApi} = createMockCrossWindowFactory();
		await new ToolsApiFactoryClass(factory).getClientApi(peerWindow);
		expect(getWindowApi).toHaveBeenCalledWith(
			peerWindow,
			TOOLS_API_NAME_AGENT,
			TOOLS_API_NAME_APP,
			expect.objectContaining({timeout: 20000}),
		);
	});

	it("getParentClientApi calls getParentApi with agent/app and default timeout", async () => {
		const {factory, getParentApi} = createMockCrossWindowFactory();
		await new ToolsApiFactoryClass(factory).getParentClientApi();
		expect(getParentApi).toHaveBeenCalledWith(
			TOOLS_API_NAME_AGENT,
			TOOLS_API_NAME_APP,
			expect.objectContaining({timeout: 20000}),
		);
	});

	it("timeout override wins over default for getClientApi", async () => {
		const {factory, getWindowApi} = createMockCrossWindowFactory();
		await new ToolsApiFactoryClass(factory).getClientApi(
			peerWindow,
			undefined,
			undefined,
			{timeout: 5},
		);
		expect(getWindowApi).toHaveBeenCalledWith(
			peerWindow,
			TOOLS_API_NAME_AGENT,
			TOOLS_API_NAME_APP,
			expect.objectContaining({timeout: 5}),
		);
	});

	it("timeout override wins over default for getParentClientApi", async () => {
		const {factory, getParentApi} = createMockCrossWindowFactory();
		await new ToolsApiFactoryClass(factory).getParentClientApi(
			undefined,
			undefined,
			{timeout: 5},
		);
		expect(getParentApi).toHaveBeenCalledWith(
			TOOLS_API_NAME_AGENT,
			TOOLS_API_NAME_APP,
			expect.objectContaining({timeout: 5}),
		);
	});
});

describe("ToolsApiConnectorFactoryClass defaults", () => {
	const peerWindow = {} as Window;

	it("getConnectorApi calls getWindowApi with app/agent and default timeout", async () => {
		const {factory, getWindowApi} = createMockCrossWindowFactory();
		await new ToolsApiConnectorFactoryClass(factory).getConnectorApi(
			peerWindow,
			resolveToolset(undefined),
			stubHandlers(),
		);
		expect(getWindowApi).toHaveBeenCalledWith(
			peerWindow,
			TOOLS_API_NAME_APP,
			TOOLS_API_NAME_AGENT,
			expect.objectContaining({timeout: 20000}),
		);
	});

	it("timeout override wins over default for getConnectorApi", async () => {
		const {factory, getWindowApi} = createMockCrossWindowFactory();
		await new ToolsApiConnectorFactoryClass(factory).getConnectorApi(
			peerWindow,
			resolveToolset(undefined),
			stubHandlers(),
			undefined,
			undefined,
			{timeout: 5},
		);
		expect(getWindowApi).toHaveBeenCalledWith(
			peerWindow,
			TOOLS_API_NAME_APP,
			TOOLS_API_NAME_AGENT,
			expect.objectContaining({timeout: 5}),
		);
	});

	it("getConnectorApi forwards parameterized Agent config to getAgentConfig", async () => {
		const mock = createMockCrossWindowApi();
		const {factory} = createMockCrossWindowFactory(mock);
		const agent = screenshotOnlyAgent();
		const connector = await new ToolsApiConnectorFactoryClass(
			factory,
		).getConnectorApi(
			peerWindow,
			resolveToolset(agent),
			stubHandlers(),
			undefined,
			undefined,
			undefined,
			agent,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.getAgentConfig()).resolves.toEqual({
			id: "a",
			name: "A",
			message: "hi",
		});
		connector.cancel();
	});

	it("getConnectorApi forwards sessionInfo to getSessionInfo", async () => {
		const mock = createMockCrossWindowApi();
		const {factory} = createMockCrossWindowFactory(mock);
		const sessionInfo = {
			jwtToken: "tok",
			slug: "my-model",
			modelStateId: "ms-1",
		};
		const connector = await new ToolsApiConnectorFactoryClass(
			factory,
		).getConnectorApi(
			peerWindow,
			resolveToolset(undefined),
			stubHandlers(),
			undefined,
			undefined,
			undefined,
			undefined,
			sessionInfo,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		await expect(client.getSessionInfo()).resolves.toEqual(sessionInfo);
		connector.cancel();
	});
});

const UPLOADED_FILE_ID = "11111111-1111-4111-8111-111111111111";

/**
 * jsdom in this suite has no Response constructor. The operation only reads
 * ok, status, Content-Type, and body.
 */
function downloadResponse(
	status: number,
	contentType: string | null,
	body: ReadableStream<Uint8Array> | null,
): Response {
	return {
		ok: status >= 200 && status < 300,
		status,
		body,
		headers: {
			get(name: string) {
				return name.toLowerCase() === "content-type"
					? contentType
					: null;
			},
		},
	} as Response;
}

function fileParameter(max: number) {
	return {
		definition: {
			id: "file-1",
			name: "Upload",
			type: ResParameterType.FILE,
			max,
		},
		state: {uiValue: ""},
	};
}

describe("uploadParameterFile over ToolsApi", () => {
	const originalFetch = globalThis.fetch;

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	async function connect(args: {
		max: number;
		fetchImpl: typeof fetch;
		uploadFileStream: ISessionApi["uploadFileStream"];
		isExposed?: () => boolean;
	}) {
		const parameter = fileParameter(args.max);
		globalThis.fetch = args.fetchImpl;
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
			undefined,
			undefined,
			undefined,
			[],
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			(input) =>
				uploadParameterFile(input, {
					getControllerNamespace: () => "session-1",
					getParameters: () => [
						parameter as unknown as IShapeDiverParameter<unknown>,
					],
					getSession: () =>
						({
							uploadFileStream: args.uploadFileStream,
						}) as ISessionApi,
					isExposed: () => args.isExposed?.() ?? true,
				}),
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		return {client, connector, parameter};
	}

	it("returns the uploaded file id and does not write the parameter", async () => {
		const uploadFileStream = jest.fn<ISessionApi["uploadFileStream"]>(
			async () => UPLOADED_FILE_ID,
		);
		const {client, connector, parameter} = await connect({
			max: 1024,
			fetchImpl: jest.fn(async () =>
				downloadResponse(
					200,
					"model/gltf-binary",
					new ReadableStream<Uint8Array>({
						start(controller) {
							controller.enqueue(new Uint8Array([1, 2, 3, 4, 5]));
							controller.close();
						},
					}),
				),
			),
			uploadFileStream,
		});

		await expect(
			client.uploadParameterFile({
				name: "Upload",
				url: "https://files.example/model.bin",
				size: 5,
			}),
		).resolves.toEqual({fileId: UPLOADED_FILE_ID});
		expect(parameter.state.uiValue).toBe("");
		expect(uploadFileStream).toHaveBeenCalledWith(
			"file-1",
			expect.objectContaining({
				size: 5,
				format: "model/gltf-binary",
				stream: expect.any(ReadableStream),
			}),
		);
		const {tools} = await client.listTools();
		expect(tools.map((tool) => tool.name)).toEqual([
			...IN_SCOPE_GENERIC_TOOL_NAMES,
		]);
		expect(tools.map((tool) => tool.name)).not.toContain(
			"uploadParameterFile",
		);
		connector.cancel();
	});

	it("sends the media type when Content-Type has parameters", async () => {
		const uploadFileStream = jest.fn<ISessionApi["uploadFileStream"]>(
			async () => UPLOADED_FILE_ID,
		);
		const {client, connector} = await connect({
			max: 1024,
			fetchImpl: jest.fn(async () =>
				downloadResponse(
					200,
					"model/gltf-binary; charset=utf-8",
					new ReadableStream<Uint8Array>({
						start(controller) {
							controller.close();
						},
					}),
				),
			),
			uploadFileStream,
		});

		await expect(
			client.uploadParameterFile({
				name: "Upload",
				url: "https://files.example/model.bin",
				size: 0,
			}),
		).resolves.toEqual({fileId: UPLOADED_FILE_ID});
		expect(uploadFileStream).toHaveBeenCalledWith(
			"file-1",
			expect.objectContaining({format: "model/gltf-binary"}),
		);
		connector.cancel();
	});

	it("rejects a Content-Type that has no media type", async () => {
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array([9]));
				controller.close();
			},
		});
		const uploadFileStream = jest.fn<ISessionApi["uploadFileStream"]>(
			async () => {
				throw new Error("upload called");
			},
		);
		const {client, connector, parameter} = await connect({
			max: 1024,
			fetchImpl: jest.fn(async () =>
				downloadResponse(200, "; charset=utf-8", body),
			),
			uploadFileStream,
		});

		await expect(
			client.uploadParameterFile({
				name: "Upload",
				url: "https://files.example/model.bin",
				size: 1,
			}),
		).rejects.toThrow("File download has no Content-Type.");
		expect(parameter.state.uiValue).toBe("");
		expect(uploadFileStream).not.toHaveBeenCalled();
		await expect(body.getReader().read()).resolves.toEqual({
			value: undefined,
			done: true,
		});
		connector.cancel();
	});

	it("rejects a file parameter the list tool does not expose", async () => {
		const fetchImpl = jest.fn(async () => {
			throw new Error("fetch called");
		});
		const uploadFileStream = jest.fn<ISessionApi["uploadFileStream"]>(
			async () => {
				throw new Error("upload called");
			},
		);
		const {client, connector, parameter} = await connect({
			max: 1024,
			fetchImpl,
			uploadFileStream,
			isExposed: () => false,
		});

		await expect(
			client.uploadParameterFile({
				name: "Upload",
				url: "https://files.example/model.bin",
				size: 5,
			}),
		).rejects.toThrow(
			'Parameter "Upload" is not exposed by list_parameter_definitions.',
		);
		expect(parameter.state.uiValue).toBe("");
		expect(fetchImpl).not.toHaveBeenCalled();
		expect(uploadFileStream).not.toHaveBeenCalled();
		connector.cancel();
	});

	it("rejects a declared size above the maximum before download", async () => {
		const fetchImpl = jest.fn(async () => {
			throw new Error("fetch called");
		});
		const uploadFileStream = jest.fn<ISessionApi["uploadFileStream"]>(
			async () => {
				throw new Error("upload called");
			},
		);
		const {client, connector, parameter} = await connect({
			max: 4,
			fetchImpl,
			uploadFileStream,
		});

		await expect(
			client.uploadParameterFile({
				name: "Upload",
				url: "https://files.example/model.bin",
				size: 5,
			}),
		).rejects.toThrow("File size 5 exceeds the maximum of 4 bytes.");
		expect(parameter.state.uiValue).toBe("");
		expect(fetchImpl).not.toHaveBeenCalled();
		expect(uploadFileStream).not.toHaveBeenCalled();
		connector.cancel();
	});

	it("rejects a failed download and does not write the parameter", async () => {
		const uploadFileStream = jest.fn<ISessionApi["uploadFileStream"]>(
			async () => {
				throw new Error("upload called");
			},
		);
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array([9]));
			},
		});
		const {client, connector, parameter} = await connect({
			max: 1024,
			fetchImpl: jest.fn(async () => downloadResponse(500, null, body)),
			uploadFileStream,
		});

		await expect(
			client.uploadParameterFile({
				name: "Upload",
				url: "https://files.example/model.bin",
				size: 5,
			}),
		).rejects.toThrow("File download failed (500).");
		expect(parameter.state.uiValue).toBe("");
		expect(uploadFileStream).not.toHaveBeenCalled();
		await expect(body.getReader().read()).resolves.toEqual({
			value: undefined,
			done: true,
		});
		connector.cancel();
	});
});

describe("thread file URLs over ToolsApi", () => {
	function toolNamed(
		reply: {tools: {name: string; description: string; inputSchema: unknown}[]},
		name: string,
	) {
		const tool = reply.tools.find((item) => item.name === name);
		if (!tool) throw new Error(`missing ${name}`);
		return tool;
	}

	it("omits threadFile unless listTools opts in", async () => {
		const mock = createMockCrossWindowApi();
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers(),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);

		const plain = toolNamed(await client.listTools(), "set_parameter_values");
		const declined = toolNamed(
			await client.listTools({supportsThreadFileUrl: false}),
			"set_parameter_values",
		);
		const opted = toolNamed(
			await client.listTools({supportsThreadFileUrl: true}),
			"set_parameter_values",
		);

		expect(JSON.stringify(plain.inputSchema)).not.toContain("threadFile");
		expect(plain.description).not.toContain("threadFile");
		expect(JSON.stringify(declined.inputSchema)).not.toContain("threadFile");
		expect(JSON.stringify(opted.inputSchema)).toContain('"threadFile"');
		expect(opted.description).toContain("{threadFile:");
		expect(toolNamed(await client.listTools(), "get_screenshot")).toEqual(
			toolNamed(
				await client.listTools({supportsThreadFileUrl: true}),
				"get_screenshot",
			),
		);
		connector.cancel();
	});

	it("asks back for the URL during execute and drops the callId afterwards", async () => {
		const mock = createMockCrossWindowApi();
		const send = mock.send.bind(mock);
		const asked: {callId: string; path: string}[] = [];
		let executeBody: unknown;
		mock.send = async (type, data, timeout) => {
			if (
				type === MESSAGE_TYPE_RESOLVE_THREAD_FILE_URL &&
				data &&
				typeof data === "object" &&
				"callId" in data &&
				"path" in data &&
				typeof data.callId === "string" &&
				typeof data.path === "string"
			) {
				asked.push({callId: data.callId, path: data.path});
			}
			if (type === MESSAGE_TYPE_EXECUTE_TOOL) {
				executeBody = data;
			}
			return send(type, data, timeout);
		};
		const connector = new ToolsApiConnector(
			resolveToolset(undefined),
			stubHandlers({
				set_parameter_values: async (_input, context) => {
					const url = await context?.resolveThreadFileUrl?.(
						"/outputs/render.png",
					);
					if (url !== "https://files.example/outputs/render.png") {
						throw new Error(`unexpected url ${String(url)}`);
					}
					return {url};
				},
			}),
			mock,
		);
		const client = new ToolsApi(mock);
		await Promise.all([connector.peerIsReady, client.peerIsReady]);
		const input = {
			updates: [
				{
					name: "ImageUrl",
					value: {threadFile: "/outputs/render.png"},
				},
			],
		};

		const result = await client.execute(
			{name: "set_parameter_values", input},
			{
				resolveThreadFileUrl: async (path) =>
					`https://files.example${path}`,
			},
		);

		expect(result).toEqual({
			url: "https://files.example/outputs/render.png",
		});
		expect(asked).toEqual([
			{
				callId: expect.any(String),
				path: "/outputs/render.png",
			},
		]);
		const callId = asked[0]?.callId ?? "";
		expect(callId).not.toBe("");
		expect(executeBody).toEqual({
			name: "set_parameter_values",
			input,
			callId,
		});
		await expect(
			mock.send(MESSAGE_TYPE_RESOLVE_THREAD_FILE_URL, {
				callId,
				path: "/outputs/render.png",
			}),
		).rejects.toThrow(
			"Thread file URL resolution is not available for this tool call.",
		);
		connector.cancel();
	});
});
