/**
 * @jest-environment jsdom
 */
import type {ITreeNode} from "@shapediver/viewer.session";
import {renderHook} from "@testing-library/react";
import {useTrackedManagerSelection} from "../useTrackedManagerSelection";

type Listener = (event: unknown) => void;
const mockListeners = new Map<string, Map<string, Listener>>();

jest.mock("@shapediver/viewer.session", () => {
	let token = 0;
	return {
		EVENTTYPE_INTERACTION: {
			SELECT_ON: "SELECT_ON",
			SELECT_OFF: "SELECT_OFF",
			MULTI_SELECT_ON: "MULTI_SELECT_ON",
			MULTI_SELECT_OFF: "MULTI_SELECT_OFF",
		},
		addListener: (type: string, cb: Listener) => {
			const id = `${++token}`;
			if (!mockListeners.has(type)) mockListeners.set(type, new Map());
			mockListeners.get(type)!.set(id, cb);
			return id;
		},
		removeListener: (id: string) =>
			mockListeners.forEach((listeners) => listeners.delete(id)),
	};
});

jest.mock(
	"@shapediver/viewer.features.interaction",
	() => ({
		SelectManager: class {},
		MultiSelectManager: class {},
	}),
	{virtual: true},
);

const emit = (type: string, event: unknown) =>
	mockListeners.get(type)?.forEach((cb) => cb(event));
const listenerCount = () =>
	[...mockListeners.values()].reduce((sum, l) => sum + l.size, 0);

const COMPONENT = "component";
const manager = {id: COMPONENT} as never;
const otherManager = {id: "other"} as never;
const nodeA = {name: "a"} as unknown as ITreeNode;
const nodeB = {name: "b"} as unknown as ITreeNode;

describe("useTrackedManagerSelection", () => {
	beforeEach(() => mockListeners.clear());

	it("returns undefined for an unknown manager", () => {
		const {result} = renderHook(() =>
			useTrackedManagerSelection(COMPONENT),
		);
		expect(result.current(manager)).toBeUndefined();
		expect(result.current(undefined)).toBeUndefined();
	});

	it("tracks SELECT_ON", () => {
		const {result} = renderHook(() =>
			useTrackedManagerSelection(COMPONENT),
		);
		emit("SELECT_ON", {manager, node: nodeA});
		expect(result.current(manager)).toEqual([nodeA]);
	});

	it("tracks SELECT_OFF as empty", () => {
		const {result} = renderHook(() =>
			useTrackedManagerSelection(COMPONENT),
		);
		emit("SELECT_ON", {manager, node: nodeA});
		emit("SELECT_OFF", {manager, node: nodeA});
		expect(result.current(manager)).toEqual([]);
	});

	it("tracks MULTI_SELECT_ON as a copy", () => {
		const {result} = renderHook(() =>
			useTrackedManagerSelection(COMPONENT),
		);
		const nodes = [nodeA, nodeB];
		emit("MULTI_SELECT_ON", {manager, node: nodeB, nodes});
		nodes.pop();
		expect(result.current(manager)).toEqual([nodeA, nodeB]);
	});

	it("tracks the remaining nodes on MULTI_SELECT_OFF", () => {
		const {result} = renderHook(() =>
			useTrackedManagerSelection(COMPONENT),
		);
		emit("MULTI_SELECT_ON", {manager, node: nodeB, nodes: [nodeA, nodeB]});
		const remaining = [nodeB];
		emit("MULTI_SELECT_OFF", {manager, node: nodeA, nodes: remaining});
		remaining.pop();
		expect(result.current(manager)).toEqual([nodeB]);
	});

	it("re-subscribes when the component id changes", () => {
		const {result, rerender} = renderHook(
			({id}) => useTrackedManagerSelection(id),
			{initialProps: {id: COMPONENT}},
		);
		rerender({id: "other"});
		emit("SELECT_ON", {manager, node: nodeA});
		emit("SELECT_ON", {manager: otherManager, node: nodeB});
		expect(result.current(manager)).toBeUndefined();
		expect(result.current(otherManager)).toEqual([nodeB]);
	});

	it("ignores events of a manager with another id", () => {
		const {result} = renderHook(() =>
			useTrackedManagerSelection(COMPONENT),
		);
		emit("SELECT_ON", {manager: otherManager, node: nodeA});
		expect(result.current(otherManager)).toBeUndefined();
	});

	it("removes the listeners on unmount", () => {
		const {unmount} = renderHook(() =>
			useTrackedManagerSelection(COMPONENT),
		);
		expect(listenerCount()).toBe(4);
		unmount();
		expect(listenerCount()).toBe(0);
	});
});
