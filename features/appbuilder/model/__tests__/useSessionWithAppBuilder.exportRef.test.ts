/**
 * @jest-environment jsdom
 */
import {act, renderHook, waitFor} from "@testing-library/react";

jest.mock("@shapediver/viewer.session", () => ({
	OutputApiData: class {
		constructor(public api: unknown) {}
	},
}));

/** Content the session reports for the AppBuilder output before any callback. */
let outputContentData: unknown;
const sessionApi = {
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
/** An output update as the viewer sends it. */
function emit(node: unknown) {
	initialNode = node;
	return registeredCb!(node);
}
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

import {OutputApiData} from "@shapediver/viewer.session";
import type {IAppBuilder} from "../../config/appbuilder";
import {isAppBuilderDataExport} from "../appBuilderDataExports";
import {useSessionWithAppBuilder} from "../useSessionWithAppBuilder";

const props = {id: "s1"} as Parameters<typeof useSessionWithAppBuilder>[0];

const node = (data: unknown) => ({
	data: [
		new (OutputApiData as unknown as new (api: unknown) => unknown)({
			content: [{data}],
		}),
	],
});

const ref = (name: string) => ({
	type: "exportRef",
	export: {name},
	size: 123,
});

const appData = (title: string) =>
	({version: "1.0", containers: [], title}) as unknown as IAppBuilder;

function deferred<T>() {
	let resolve!: (v: T) => void;
	let reject!: (e: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return {promise, resolve, reject};
}

beforeEach(() => {
	jest.clearAllMocks();
	registeredCb = undefined;
	initialNode = undefined;
	outputContentData = undefined;
	pmCounter = 0;
});

describe("useSessionWithAppBuilder with an export reference", () => {
	it("keeps App Builder data from the output unchanged and requests no export", () => {
		initialNode = node(JSON.stringify(appData("direct")));
		const {result} = renderHook(() => useSessionWithAppBuilder(props));

		expect(result.current.appBuilderData).toEqual(appData("direct"));
		expect(fetchExportText).not.toHaveBeenCalled();
		// initial process manager removed right away
		expect(removeProcessManager).toHaveBeenCalledWith("pm-1");
	});

	it("follows the reference and sets the parsed data", async () => {
		fetchExportText.mockResolvedValue(JSON.stringify(appData("export")));
		initialNode = node(ref("abc"));
		const {result} = renderHook(() => useSessionWithAppBuilder(props));

		await waitFor(() =>
			expect(result.current.appBuilderData).toEqual(appData("export")),
		);
		expect(fetchExportText).toHaveBeenCalledWith({
			name: "abc",
			sessionId: "s1",
		});
		expect(result.current.error).toBeUndefined();
		// its request events don't run export action slots
		expect(isAppBuilderDataExport("s1", {id: "id-of-abc"})).toBe(true);
	});

	it("follows a reference delivered as a JSON string", async () => {
		fetchExportText.mockResolvedValue(JSON.stringify(appData("export")));
		initialNode = node(JSON.stringify(ref("abc")));
		const {result} = renderHook(() => useSessionWithAppBuilder(props));

		await waitFor(() =>
			expect(result.current.appBuilderData).toEqual(appData("export")),
		);
	});

	it("sets an error when the export request fails", async () => {
		fetchExportText.mockRejectedValue(new Error("not found"));
		initialNode = node(ref("abc"));
		const {result} = renderHook(() => useSessionWithAppBuilder(props));

		await waitFor(() =>
			expect(result.current.error?.message).toBe(
				"Loading AppBuilder data from export failed: not found",
			),
		);
		expect(result.current.appBuilderData).toBeUndefined();
		// loading ends on error too
		expect(removeProcessManager).toHaveBeenCalledWith("pm-1");
		expect(result.current.customParametersLoaded).toBe(true);

		// a later call for the same node requests the export again
		fetchExportText.mockResolvedValue(JSON.stringify(appData("export")));
		await act(async () => {
			await emit(initialNode);
		});
		expect(fetchExportText).toHaveBeenCalledTimes(2);
		expect(result.current.appBuilderData).toEqual(appData("export"));
	});

	it("sets an error when the export holds invalid JSON", async () => {
		fetchExportText.mockResolvedValue("{not json");
		initialNode = node(ref("abc"));
		const {result} = renderHook(() => useSessionWithAppBuilder(props));

		await waitFor(() =>
			expect(result.current.error?.message).toMatch(
				/^Parsing AppBuilder JSON data failed/,
			),
		);
	});

	it("requests no export when an override is set", () => {
		initialNode = node(ref("abc"));
		const override = appData("override");
		const {result} = renderHook(() =>
			useSessionWithAppBuilder(props, override),
		);

		expect(fetchExportText).not.toHaveBeenCalled();
		expect(result.current.appBuilderData).toEqual(override);
	});

	it("applies only the latest of two overlapping calls", async () => {
		const first = deferred<string>();
		const second = deferred<string>();
		fetchExportText
			.mockReturnValueOnce(first.promise)
			.mockReturnValueOnce(second.promise);
		const {result} = renderHook(() => useSessionWithAppBuilder(props));

		let p1: Promise<void> | void;
		let p2: Promise<void> | void;
		act(() => {
			p1 = emit(node(ref("first")));
			p2 = emit(node(ref("second")));
		});

		await act(async () => {
			second.resolve(JSON.stringify(appData("second")));
			await p2;
		});
		expect(result.current.appBuilderData).toEqual(appData("second"));

		await act(async () => {
			first.resolve(JSON.stringify(appData("first")));
			await p1;
		});
		expect(result.current.appBuilderData).toEqual(appData("second"));
	});

	it("lets a superseded call resolve only after the latest call", async () => {
		const first = deferred<string>();
		const second = deferred<string>();
		fetchExportText
			.mockReturnValueOnce(first.promise)
			.mockReturnValueOnce(second.promise);
		renderHook(() => useSessionWithAppBuilder(props));

		let p1Done = false;
		let p2: Promise<void> | void;
		act(() => {
			Promise.resolve(emit(node(ref("first")))).then(
				() => (p1Done = true),
			);
			p2 = emit(node(ref("second")));
		});

		await act(async () => {
			first.resolve(JSON.stringify(appData("first")));
			await first.promise;
			await new Promise((r) => setTimeout(r, 0));
		});
		expect(p1Done).toBe(false);

		await act(async () => {
			second.resolve(JSON.stringify(appData("second")));
			await p2;
			await new Promise((r) => setTimeout(r, 0));
		});
		expect(p1Done).toBe(true);
	});

	it("keeps the old data until the export of an update is loaded", async () => {
		initialNode = node(JSON.stringify(appData("old")));
		const pending = deferred<string>();
		fetchExportText.mockReturnValueOnce(pending.promise);
		const {result} = renderHook(() => useSessionWithAppBuilder(props));
		expect(result.current.appBuilderData).toEqual(appData("old"));

		let p: Promise<void> | void;
		let settled = false;
		act(() => {
			p = emit(node(ref("new")));
			Promise.resolve(p).then(() => (settled = true));
		});
		expect(result.current.appBuilderData).toEqual(appData("old"));
		// the viewer keeps waiting; only the first load holds back custom parameters
		await act(async () => {
			await new Promise((r) => setTimeout(r, 0));
		});
		expect(settled).toBe(false);
		expect(result.current.customParametersLoaded).toBe(true);

		await act(async () => {
			pending.resolve(JSON.stringify(appData("new")));
			await p;
		});
		expect(result.current.appBuilderData).toEqual(appData("new"));
	});

	it("removes the initial process manager only after the export is loaded", async () => {
		const pending = deferred<string>();
		fetchExportText.mockReturnValueOnce(pending.promise);
		initialNode = node(ref("abc"));
		renderHook(() => useSessionWithAppBuilder(props));

		expect(createProcessManager).toHaveBeenCalledWith("s1");
		expect(removeProcessManager).not.toHaveBeenCalledWith("pm-1");

		await act(async () => {
			pending.resolve(JSON.stringify(appData("export")));
		});
		await waitFor(() =>
			expect(removeProcessManager).toHaveBeenCalledWith("pm-1"),
		);
	});

	it("drops a pending result after unmount", async () => {
		const pending = deferred<string>();
		fetchExportText.mockReturnValueOnce(pending.promise);
		initialNode = node(ref("abc"));
		const {unmount} = renderHook(() => useSessionWithAppBuilder(props));
		unmount();
		removeProcessManager.mockClear();

		await act(async () => {
			pending.resolve(
				JSON.stringify({...appData("export"), instances: []}),
			);
		});
		expect(createProcessManager).toHaveBeenCalledTimes(1);
		expect(removeProcessManager).not.toHaveBeenCalled();
	});

	it("drops a pending export when plain App Builder data arrives meanwhile", async () => {
		const pending = deferred<string>();
		fetchExportText.mockReturnValueOnce(pending.promise);
		const {result} = renderHook(() => useSessionWithAppBuilder(props));

		let p1: Promise<void> | void;
		act(() => {
			p1 = emit(node(ref("abc")));
			emit(node(JSON.stringify(appData("direct"))));
		});
		expect(result.current.appBuilderData).toEqual(appData("direct"));

		await act(async () => {
			pending.resolve(JSON.stringify(appData("export")));
			await p1;
		});
		expect(result.current.appBuilderData).toEqual(appData("direct"));
	});

	it("sets an error when the export is empty", async () => {
		fetchExportText.mockResolvedValue("  ");
		initialNode = node(ref("abc"));
		const {result} = renderHook(() => useSessionWithAppBuilder(props));

		await waitFor(() =>
			expect(result.current.error?.message).toBe(
				"Loading AppBuilder data from export failed: the export is empty",
			),
		);
	});

	it("ends the initial loading when the output is removed during the first export load", async () => {
		const pending = deferred<string>();
		fetchExportText.mockReturnValueOnce(pending.promise);
		initialNode = node(ref("abc"));
		const {result} = renderHook(() => useSessionWithAppBuilder(props));
		expect(removeProcessManager).not.toHaveBeenCalledWith("pm-1");

		// the viewer reports the output as removed
		await act(async () => {
			await emit(undefined);
		});
		expect(removeProcessManager).toHaveBeenCalledWith("pm-1");
		expect(result.current.customParametersLoaded).toBe(true);

		await act(async () => {
			pending.resolve(JSON.stringify(appData("export")));
		});
		expect(result.current.appBuilderData).toBeUndefined();
	});

	it("never reports custom parameters as loaded before the first export is there", async () => {
		const pending = deferred<string>();
		fetchExportText.mockReturnValueOnce(pending.promise);
		outputContentData = ref("abc");
		initialNode = node(ref("abc"));
		const seen: boolean[] = [];
		renderHook(() => {
			const r = useSessionWithAppBuilder(props);
			seen.push(r.customParametersLoaded);
			return r;
		});
		expect(seen).not.toContain(true);

		await act(async () => {
			pending.resolve(JSON.stringify(appData("export")));
		});
		await waitFor(() => expect(seen[seen.length - 1]).toBe(true));
	});

	it("reports the output as present but custom parameters as not loaded while the first export loads", async () => {
		const pending = deferred<string>();
		fetchExportText.mockReturnValueOnce(pending.promise);
		initialNode = node(ref("abc"));
		const {result} = renderHook(() => useSessionWithAppBuilder(props));

		// no fallback UI, no parameter history yet
		expect(result.current.hasAppBuilderOutput).toBe(true);
		expect(result.current.customParametersLoaded).toBe(false);
		expect(result.current.appBuilderParseSettled).toBe(false);

		await act(async () => {
			pending.resolve(JSON.stringify(appData("export")));
		});
		await waitFor(() =>
			expect(result.current.customParametersLoaded).toBe(true),
		);
		expect(result.current.appBuilderParseSettled).toBe(true);
	});

	it("keeps the data and requests nothing again when the callback is registered again", async () => {
		fetchExportText.mockResolvedValue(JSON.stringify(appData("export")));
		initialNode = node(ref("abc"));
		const {result, rerender} = renderHook(
			({agents}) => useSessionWithAppBuilder(props, undefined, agents),
			{initialProps: {agents: [] as never[]}},
		);
		await waitFor(() =>
			expect(result.current.appBuilderData).toBeDefined(),
		);
		expect(addOutputUpdateCallback).toHaveBeenCalledTimes(1);

		// a new agentOverride identity changes the callback, which is registered again
		rerender({agents: [] as never[]});

		expect(addOutputUpdateCallback).toHaveBeenCalledTimes(2);
		expect(result.current.appBuilderData).toMatchObject({title: "export"});
		expect(fetchExportText).toHaveBeenCalledTimes(1);
	});

	it("keeps the old data when the callback is registered again while an update loads", async () => {
		initialNode = node(JSON.stringify(appData("old")));
		const pending = deferred<string>();
		fetchExportText.mockReturnValueOnce(pending.promise);
		const {result, rerender} = renderHook(
			({agents}) => useSessionWithAppBuilder(props, undefined, agents),
			{initialProps: {agents: [] as never[]}},
		);
		act(() => {
			emit(node(ref("new")));
		});

		rerender({agents: [] as never[]});
		expect(addOutputUpdateCallback).toHaveBeenCalledTimes(2);
		expect(result.current.appBuilderData).toMatchObject({title: "old"});
		expect(result.current.hasAppBuilderOutput).toBe(true);
		expect(fetchExportText).toHaveBeenCalledTimes(1);

		await act(async () => {
			pending.resolve(JSON.stringify(appData("new")));
		});
		await waitFor(() =>
			expect(result.current.appBuilderData).toMatchObject({
				title: "new",
			}),
		);
	});

	it("keeps the initial process manager when the callback is registered again during the first load", async () => {
		const pending = deferred<string>();
		fetchExportText.mockReturnValueOnce(pending.promise);
		initialNode = node(ref("abc"));
		const {rerender} = renderHook(
			({agents}) => useSessionWithAppBuilder(props, undefined, agents),
			{initialProps: {agents: [] as never[]}},
		);

		rerender({agents: [] as never[]});
		expect(addOutputUpdateCallback).toHaveBeenCalledTimes(2);
		expect(removeProcessManager).not.toHaveBeenCalledWith("pm-1");
		expect(fetchExportText).toHaveBeenCalledTimes(1);

		await act(async () => {
			pending.resolve(JSON.stringify(appData("export")));
		});
		await waitFor(() =>
			expect(removeProcessManager).toHaveBeenCalledWith("pm-1"),
		);
	});
});
