/**
 * @jest-environment jsdom
 */
import {act, renderHook} from "@testing-library/react";

jest.mock("@shapediver/viewer.session", () => ({
	OutputApiData: class {
		constructor(public api: unknown) {}
	},
}));

/** Content the session reports for the AppBuilder output before any callback. */
let outputContentData: unknown;
const sessionApi: {id: string; getOutputByName: () => unknown[]} = {
	id: "s1",
	getOutputByName: () => [{id: "out1", content: [{data: outputContentData}]}],
};
jest.mock("@AppBuilderLib/entities/session/model/useSession", () => ({
	useSession: () => ({sessionApi, error: undefined}),
}));

type Cb = (node?: unknown) => Promise<void> | void;
let registeredCb: Cb | undefined;
/** Latest node of the output, like the session store keeps it. */
let initialNode: unknown;
// Mirrors the session store: registration calls the callback with the latest
// node, removal calls it once without node.
const addOutputUpdateCallback = jest.fn(
	(_sessionId: string, _outputId: string, cb: Cb) => {
		registeredCb = cb;
		if (initialNode) cb(initialNode);
		return () => {
			if (registeredCb === cb) registeredCb = undefined;
			if (initialNode) cb(undefined);
		};
	},
);
jest.mock(
	"@AppBuilderLib/entities/session/model/useShapeDiverStoreSession",
	() => ({
		useShapeDiverStoreSession: () => ({addOutputUpdateCallback}),
	}),
);

let pmCounter = 0;
const createProcessManager = jest.fn(() => `pm-${++pmCounter}`);
const removeProcessManager = jest.fn();
const addProcess = jest.fn();
const processManagers = {};
jest.mock(
	"@AppBuilderLib/shared/model/useShapeDiverStoreProcessManager",
	() => ({
		useShapeDiverStoreProcessManager: () => ({
			addProcess,
			createProcessManager,
			removeProcessManager,
			processManagers,
		}),
	}),
);

const fetchExportText = jest.fn();
jest.mock(
	"@AppBuilderLib/entities/parameter/lib/filterableDatabase/exportEngine",
	() => ({
		fetchExportText: (...args: unknown[]) => fetchExportText(...args),
	}),
);

jest.mock(
	"@AppBuilderLib/entities/parameter/model/useShapeDiverStoreParameters",
	() => ({
		useShapeDiverStoreParameters: {
			getState: () => ({
				getExport: (_sessionId: string, name: string) => ({
					getState: () => ({definition: {id: `id-of-${name}`}}),
				}),
			}),
		},
	}),
);
jest.mock("../../config/readAppBuilderValidationEnv", () => ({
	readAppBuilderValidationEnv: () => ({}),
}));
jest.mock("../useAppBuilderCustomParameters", () => ({
	useAppBuilderCustomParameters: () => ({loaded: true}),
}));
jest.mock("../useAppBuilderResetValueOverrides", () => ({
	useAppBuilderResetValueOverrides: () => undefined,
}));
jest.mock("../useAppBuilderSessions", () => ({
	useAppBuilderSessions: () => undefined,
}));
jest.mock("../useAppBuilderInstances", () => ({
	useAppBuilderInstances: () => undefined,
}));
const warn = jest.fn();
jest.mock("@AppBuilderLib/shared/lib/logger", () => ({
	Logger: {
		debug: jest.fn(),
		info: jest.fn(),
		warn: (...args: unknown[]) => warn(...args),
		error: jest.fn(),
	},
}));

import {OutputApiData} from "@shapediver/viewer.session";
import type {IAppBuilder} from "../../config/appbuilder";
import type {IAppBuilderAgent} from "../../config/appbuilderagent";
import {useSessionWithAppBuilder} from "../useSessionWithAppBuilder";

const props = {id: "s1"} as Parameters<typeof useSessionWithAppBuilder>[0];

const node = (data: unknown) => ({
	data: [
		new (OutputApiData as unknown as new (api: unknown) => unknown)({
			content: [{data}],
		}),
	],
});

const agent = (id: string): IAppBuilderAgent => ({
	id,
	name: id,
	message: id,
});
const modelAgents = [agent("model")];
const settingsAgents = [agent("settings")];
const modelData = (agents?: IAppBuilderAgent[]) =>
	({version: "1.0", containers: [], title: "model", agents}) as IAppBuilder;
const override = {
	version: "1.0",
	containers: [],
	title: "override",
} as unknown as IAppBuilder;

/** Model output as the viewer reports it, `undefined` = no AppBuilder output. */
function setModelOutput(data: unknown) {
	if (data === undefined) {
		sessionApi.getOutputByName = () => [];
		initialNode = undefined;
	} else {
		sessionApi.getOutputByName = () => [{id: "out1", content: [{data}]}];
		initialNode = node(data);
	}
}

beforeEach(() => {
	jest.clearAllMocks();
	registeredCb = undefined;
	initialNode = undefined;
	outputContentData = undefined;
	pmCounter = 0;
});

describe("useSessionWithAppBuilder agents from settings", () => {
	it("allowed: agentOverride replaces the model agents, also without output", () => {
		setModelOutput(JSON.stringify(modelData(modelAgents)));
		const {result} = renderHook(() =>
			useSessionWithAppBuilder(props, undefined, settingsAgents, true),
		);
		expect(result.current.appBuilderData?.agents).toEqual(settingsAgents);

		setModelOutput(undefined);
		const {result: noOutput} = renderHook(() =>
			useSessionWithAppBuilder(props, undefined, settingsAgents, true),
		);
		expect(noOutput.current.appBuilderData).toEqual({
			version: "1.0",
			containers: [],
			agents: settingsAgents,
		});
		expect(warn).not.toHaveBeenCalled();
	});

	it("allowed: appBuilderOverride with agents (no agentOverride) keeps its agents", () => {
		setModelOutput(JSON.stringify(modelData(modelAgents)));
		const withAgents = {...override, agents: settingsAgents} as IAppBuilder;
		const {result} = renderHook(() =>
			useSessionWithAppBuilder(props, withAgents, undefined, true),
		);
		expect(result.current.appBuilderData).toMatchObject({
			title: "override",
			agents: settingsAgents,
		});
		expect(warn).not.toHaveBeenCalled();
	});

	it.each([
		["not allowed", false],
		["flag omitted", undefined],
	])("%s: agentOverride is ignored", (_n, allowed) => {
		setModelOutput(JSON.stringify(modelData(modelAgents)));
		const {result} = renderHook(() =>
			useSessionWithAppBuilder(props, undefined, settingsAgents, allowed),
		);
		expect(result.current.appBuilderData?.agents).toEqual(modelAgents);

		setModelOutput(undefined);
		const {result: noOutput} = renderHook(() =>
			useSessionWithAppBuilder(props, undefined, settingsAgents, allowed),
		);
		expect(noOutput.current.appBuilderData).toBeUndefined();
	});

	it("not allowed: override containers get the agents of the model", () => {
		setModelOutput(JSON.stringify(modelData(modelAgents)));
		const withAgents = {...override, agents: settingsAgents} as IAppBuilder;
		const {result} = renderHook(() =>
			useSessionWithAppBuilder(props, withAgents, undefined, false),
		);
		expect(result.current.appBuilderData).toMatchObject({
			title: "override",
			agents: modelAgents,
		});
	});

	it.each([
		["has no output", undefined],
		["has no agents", JSON.stringify(modelData())],
		["does not parse", "{not json"],
	])("not allowed: override has no agents when the model %s", (_n, out) => {
		setModelOutput(out);
		const withAgents = {...override, agents: settingsAgents} as IAppBuilder;
		const {result} = renderHook(() =>
			useSessionWithAppBuilder(props, withAgents, undefined, false),
		);
		expect(result.current.error).toBeUndefined();
		expect(result.current.appBuilderData).toMatchObject({
			title: "override",
		});
		expect(result.current.appBuilderData).not.toHaveProperty("agents");
	});

	it("warns once about ignored fields, also across re-resolves", async () => {
		setModelOutput(JSON.stringify(modelData(modelAgents)));
		const withAgents = {...override, agents: settingsAgents} as IAppBuilder;
		const {rerender} = renderHook(
			({o}) => useSessionWithAppBuilder(props, withAgents, o, false),
			{initialProps: {o: [...settingsAgents]}},
		);
		expect(warn).toHaveBeenCalledTimes(1);
		const message = String(warn.mock.calls[0][0]);
		expect(message).toContain("agentOverride");
		expect(message).toContain("appBuilderOverride.agents");
		expect(message).toContain("no ShapeDiver login");

		rerender({o: [...settingsAgents]});
		await act(async () => {
			await registeredCb?.(initialNode);
		});
		expect(warn).toHaveBeenCalledTimes(1);
	});

	it("does not warn without ignored fields", () => {
		setModelOutput(JSON.stringify(modelData(modelAgents)));
		renderHook(() =>
			useSessionWithAppBuilder(props, override, undefined, false),
		);
		renderHook(() => useSessionWithAppBuilder(props));
		expect(warn).not.toHaveBeenCalled();
	});
});
