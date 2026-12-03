/**
 * @jest-environment jsdom
 */
import type {ResOutput} from "@shapediver/sdk.geometry-api-sdk-v2";
import {SessionOutputData, TreeNode} from "@shapediver/viewer.session";
import {renderHook} from "@testing-library/react";

const resolveMock = jest.fn();
jest.mock("../useResolveAppBuilderSessions", () => ({
	__esModule: true,
	default: (...args: unknown[]) => resolveMock(...args),
}));

jest.mock("../useLocalComputeSaveReload", () => ({
	useLocalComputeSaveReload: jest.fn(),
}));

jest.mock("@AppBuilderLib/shared/lib/useEventTracking", () => ({
	useEventTracking: () => ({}),
}));

type Callback = (node?: TreeNode, oldNode?: TreeNode) => void;
// all callbacks registered per session id, the last one is the live one
const callbacks: Record<string, Callback[]> = {};
const removed: string[] = [];
// sessions the mocked store reports as open
let storeSessions: Record<string, {node?: TreeNode}> = {};
// like the real store: a new callback is called once with the first node
const addSessionUpdateCallback = jest.fn((id: string, cb: Callback) => {
	(callbacks[id] ??= []).push(cb);
	const node = storeSessions[id]?.node;
	if (node) cb(node, undefined);
	return () => {
		// like the real store: an open session's callback is called once with
		// the node as the old node while it is removed
		const current = storeSessions[id]?.node;
		if (current) cb(undefined, current);
		removed.push(id);
	};
});

jest.mock(
	"@AppBuilderLib/entities/session/model/useShapeDiverStoreSession",
	() => ({
		useShapeDiverStoreSession: {
			getState: () => ({
				sessions: storeSessions,
				pendingSessions: {},
				createSession: jest.fn(async () => undefined),
				closeSession: jest.fn(),
				addSessionUpdateCallback,
			}),
		},
	}),
);

jest.mock(
	"@AppBuilderLib/entities/parameter/model/useShapeDiverStoreParameters",
	() => ({
		useShapeDiverStoreParameters: {
			getState: () => ({addSession: jest.fn(), removeSession: jest.fn()}),
		},
	}),
);

import {IAppBuilder} from "../../config/appbuilder";
import {useAppBuilderSessions} from "../useAppBuilderSessions";
import {useShapeDiverStoreInstances} from "../useShapeDiverStoreInstances";

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const moved = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];

const output = (transformations: number[][], ids = ["chair"]) =>
	({
		version: "1.0",
		sessions: ids.map((sessionId) => ({sessionId, transformations})),
	}) as unknown as IAppBuilder;

const makeOutput = (name: string) => {
	const node = new TreeNode(name);
	node.data.push(new SessionOutputData({} as ResOutput));
	return node;
};

const makeRoot = (...outputs: string[]) => {
	const root = new TreeNode("root");
	outputs.forEach((name) => root.addChild(makeOutput(name)));
	return root;
};

const named = (root: TreeNode, name: string) =>
	root.children.filter((c) => c.name === name);

const live = (id: string) => callbacks[id].at(-1)!;
// the store creates the session, then calls its update callback once
const openSession = (id: string, node: TreeNode) => {
	storeSessions = {...storeSessions, [id]: {node}};
	live(id)(node, undefined);
};
const instance = (name: string) =>
	useShapeDiverStoreInstances.getState().instances[name];

describe("useAppBuilderSessions with transformations", () => {
	beforeEach(() => {
		resolveMock.mockReturnValue({
			sessions: [],
			error: undefined,
			resolveErrors: [],
		});
		Object.keys(callbacks).forEach((id) => delete callbacks[id]);
		removed.length = 0;
		addSessionUpdateCallback.mockClear();
		storeSessions = {};
	});

	it("does not resolve the session again when only transformations change, and rebuilds the copies", () => {
		const {rerender, unmount} = renderHook(
			({appBuilderData}) =>
				useAppBuilderSessions({namespace: "table", appBuilderData}),
			{initialProps: {appBuilderData: output([identity])}},
		);
		const firstSessions = resolveMock.mock.calls.at(-1)?.[0];
		const root = makeRoot("geometry");
		const source = root.children[0];
		openSession("chair", root);
		const first = named(root, "sessions[0]");
		expect(first[0]?.children).toHaveLength(1);
		expect(instance("sessions[0]")).toBe(first[0]);
		expect(source.visible).toBe(false);

		rerender({appBuilderData: output([identity, moved])});
		expect(resolveMock.mock.calls.at(-1)?.[0]).toBe(firstSessions);
		expect(removed).toEqual(["chair"]);
		expect(addSessionUpdateCallback).toHaveBeenCalledTimes(2);
		// the removal restored the root, the new callback rebuilt on the node
		const rebuilt = named(root, "sessions[0]");
		expect(rebuilt).toHaveLength(1);
		expect(rebuilt[0].children).toHaveLength(2);
		rebuilt[0].children.forEach((t) =>
			expect(t.children.map((c) => c.visible)).toEqual([true]),
		);
		expect(source.visible).toBe(false);
		expect(instance("sessions[0]")).toBe(rebuilt[0]);

		unmount();
		expect(root.children.map((c) => c.name)).toEqual(["geometry"]);
		expect(source.visible).toBe(true);
		expect(instance("sessions[0]")).toBeUndefined();
	});

	it("builds once on the first node, rebuilds after a close and reopen", () => {
		const rootA = makeRoot("geometry");
		const {unmount} = renderHook(() =>
			useAppBuilderSessions({
				namespace: "table",
				appBuilderData: output([identity]),
			}),
		);
		expect(addSessionUpdateCallback).toHaveBeenCalledTimes(1);
		const cb = live("chair");
		openSession("chair", rootA);
		expect(named(rootA, "sessions[0]")).toHaveLength(1);
		const namedA = named(rootA, "sessions[0]")[0];
		expect(instance("sessions[0]")).toBe(namedA);

		// the session closes
		storeSessions = {};
		cb(undefined, rootA);
		expect(instance("sessions[0]")).toBeUndefined();
		expect(named(rootA, "sessions[0]")).toEqual([namedA]);

		// the session opens again with a new root
		const rootB = makeRoot("geometry");
		cb(rootB);
		const namedB = named(rootB, "sessions[0]");
		expect(namedB).toHaveLength(1);
		expect(instance("sessions[0]")).toBe(namedB[0]);
		expect(addSessionUpdateCallback).toHaveBeenCalledTimes(1);

		unmount();
		expect(instance("sessions[0]")).toBeUndefined();
		expect(rootB.children.map((c) => c.name)).toEqual(["geometry"]);
	});

	it("renames the store entry when the name changes", () => {
		const root = makeRoot("geometry");
		const {rerender} = renderHook(
			({appBuilderData}) =>
				useAppBuilderSessions({namespace: "table", appBuilderData}),
			{initialProps: {appBuilderData: output([identity])}},
		);
		openSession("chair", root);
		expect(instance("sessions[0]")).toBeDefined();

		rerender({
			appBuilderData: {
				version: "1.0",
				sessions: [
					{
						sessionId: "chair",
						name: "dining",
						transformations: [identity],
					},
				],
			} as unknown as IAppBuilder,
		});
		expect(instance("sessions[0]")).toBeUndefined();
		const renamed = named(root, "dining");
		expect(renamed).toHaveLength(1);
		expect(named(root, "sessions[0]")).toHaveLength(0);
		expect(instance("dining")).toBe(renamed[0]);
	});

	it("keeps one named node when a close fails and the session updates again", () => {
		const root = makeRoot("geometry");
		renderHook(() =>
			useAppBuilderSessions({
				namespace: "table",
				appBuilderData: output([identity]),
			}),
		);
		openSession("chair", root);
		const cb = live("chair");

		// the close is announced, but fails: the session stays on this root
		cb(undefined, root);
		expect(instance("sessions[0]")).toBeUndefined();

		// the viewer keeps the node and replaces its output
		const detached = root.children[0];
		root.removeChild(detached);
		root.addChild(makeOutput("fresh"));
		cb(root, detached as TreeNode);

		const rebuilt = named(root, "sessions[0]");
		expect(rebuilt).toHaveLength(1);
		expect(instance("sessions[0]")).toBe(rebuilt[0]);
	});

	it("ignores a removed callback that the store still calls", () => {
		const root = makeRoot("geometry");
		const {rerender} = renderHook(
			({appBuilderData}) =>
				useAppBuilderSessions({namespace: "table", appBuilderData}),
			{initialProps: {appBuilderData: output([identity])}},
		);
		openSession("chair", root);
		const stale = live("chair");

		// the output drops `transformations` for the session
		rerender({appBuilderData: output([])});
		expect(named(root, "sessions[0]")).toHaveLength(0);

		// the next customization still reaches the removed callback
		const newRoot = makeRoot("geometry");
		stale(newRoot, root);
		expect(named(newRoot, "sessions[0]")).toHaveLength(0);
		expect(newRoot.children[0].visible).toBe(true);
		expect(instance("sessions[0]")).toBeUndefined();
	});

	it("shows a reused output node again on a new root", () => {
		const rootA = makeRoot("geometry", "other");
		renderHook(() =>
			useAppBuilderSessions({
				namespace: "table",
				appBuilderData: output([identity, moved]),
			}),
		);
		openSession("chair", rootA);
		const reused = rootA.children[1];
		expect(reused.visible).toBe(false);

		const rootB = new TreeNode("rootB");
		rootB.addChild(makeOutput("geometry"));
		rootB.addChild(reused);
		live("chair")(rootB, rootA);

		const namedB = named(rootB, "sessions[0]")[0];
		namedB.children.forEach((t) =>
			expect(t.children.map((c) => [c.name, c.visible])).toEqual([
				["geometry", true],
				["other", true],
			]),
		);
		expect(reused.visible).toBe(false);
	});

	it("rebuilds on a new session node and leaves the old one untouched", () => {
		const {unmount} = renderHook(() =>
			useAppBuilderSessions({
				namespace: "table",
				appBuilderData: output([identity, moved]),
			}),
		);
		const cb = callbacks["chair"][0];
		const rootA = makeRoot("geometry");
		cb(rootA);
		const namedA = named(rootA, "sessions[0]")[0];

		const rootB = makeRoot("geometry");
		cb(rootB, rootA);
		const namedB = named(rootB, "sessions[0]");
		expect(namedB).toHaveLength(1);
		expect(namedB[0].children).toHaveLength(2);
		expect(namedB[0].children[0].children.map((c) => c.name)).toEqual([
			"geometry",
		]);
		expect(instance("sessions[0]")).toBe(namedB[0]);
		// the old node is still displayed until the viewer commits the new one
		expect(named(rootA, "sessions[0]")).toEqual([namedA]);
		expect(rootA.children[0].visible).toBe(false);

		unmount();
		expect(rootB.children.map((c) => c.name)).toEqual(["geometry"]);
	});

	it("rebuilds the copies when the viewer keeps the session node", () => {
		const {unmount} = renderHook(() =>
			useAppBuilderSessions({
				namespace: "table",
				appBuilderData: output([identity, moved]),
			}),
		);
		const cb = callbacks["chair"][0];
		const root = makeRoot("geometry");
		cb(root);
		const first = named(root, "sessions[0]")[0];

		// a repeated call without an old node does nothing
		cb(root);
		expect(named(root, "sessions[0]")).toEqual([first]);

		// the viewer replaced the output in the same root
		const detached = root.children[0];
		root.removeChild(detached);
		root.addChild(makeOutput("fresh"));
		cb(root, detached as TreeNode);

		const rebuilt = named(root, "sessions[0]");
		expect(rebuilt).toHaveLength(1);
		expect(rebuilt[0]).not.toBe(first);
		expect(root.children.find((c) => c.name === "fresh")?.visible).toBe(
			false,
		);
		rebuilt[0].children.forEach((t) =>
			expect(t.children.map((c) => c.name)).toEqual(["fresh"]),
		);
		expect(instance("sessions[0]")).toBe(rebuilt[0]);

		unmount();
		expect(root.children.map((c) => c.name)).toEqual(["fresh"]);
		expect(root.children[0].visible).toBe(true);
	});

	it("leaves the other sessions alone when one session changes", () => {
		const {rerender} = renderHook(
			({appBuilderData}) =>
				useAppBuilderSessions({namespace: "table", appBuilderData}),
			{
				initialProps: {
					appBuilderData: output([identity], ["chair", "table"]),
				},
			},
		);
		expect(addSessionUpdateCallback).toHaveBeenCalledTimes(2);
		const tableRoot = makeRoot("geometry");
		callbacks["table"][0](tableRoot);
		const tableNamed = named(tableRoot, "sessions[1]")[0];
		expect(tableNamed).toBeDefined();

		// change only the first session
		rerender({
			appBuilderData: {
				version: "1.0",
				sessions: [
					{sessionId: "chair", transformations: [identity, moved]},
					{sessionId: "table", transformations: [identity]},
				],
			} as unknown as IAppBuilder,
		});
		expect(removed).toEqual(["chair"]);
		expect(addSessionUpdateCallback).toHaveBeenCalledTimes(3);
		expect(callbacks["table"]).toHaveLength(1);
		expect(named(tableRoot, "sessions[1]")).toEqual([tableNamed]);
		expect(instance("sessions[1]")).toBe(tableNamed);
	});
});
