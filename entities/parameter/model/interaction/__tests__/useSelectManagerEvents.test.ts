/**
 * @jest-environment jsdom
 */
import {
	InteractionData,
	MultiSelectManager,
	SelectManager,
} from "@shapediver/viewer.features.interaction";
import {act, renderHook} from "@testing-library/react";
import {restoreSelection} from "../restoreSelection";
import type {IUseCreateNameFilterPatternResult} from "../useCreateNameFilterPattern";
import {useSelectManagerEvents} from "../useSelectManagerEvents";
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
		InteractionData: class {
			restrictedManagers: string[] = [];
			interactionStates = {select: false};
			interactionTypes = {select: true};
		},
		// a pattern with `names` matches only those nodes, one without matches all
		matchNodesWithPatterns: (
			pattern: {names?: string[]},
			nodes: {name: string}[],
		) =>
			nodes
				.filter(
					(node) =>
						!pattern.names || pattern.names.includes(node.name),
				)
				.map((node) => node.name),
	}),
	{virtual: true},
);

const emit = (type: string, event: unknown) =>
	mockListeners.get(type)?.forEach((cb) => cb(event));

const patterns = {
	outputPatterns: {session: {}},
} as unknown as IUseCreateNameFilterPatternResult;
const manager = Object.assign(new SelectManager(), {
	id: "component",
	select: jest.fn(),
});
const nodeA = {name: "a"};
const nodeB = {name: "b"};
const pointerEvent = {};

const renderEvents = (keptMinimumSelection: number) =>
	renderHook(() =>
		useSelectManagerEvents(
			patterns,
			"component",
			["a"],
			true,
			true,
			manager as never,
			keptMinimumSelection,
		),
	);

/** A deselection by the user, as emitted by the select manager. */
const deselect = (node: {name: string}) =>
	emit("SELECT_OFF", {
		manager,
		node,
		event: pointerEvent,
		reselection: false,
	});
const select = (node: {name: string}) =>
	emit("SELECT_ON", {manager, node, event: pointerEvent});

describe("useSelectManagerEvents multi select order", () => {
	const multiPatterns = {
		outputPatterns: {
			sessionA: {names: ["outA1", "outA2"]},
			sessionB: {names: ["outB1"]},
		},
		instancePatterns: {names: ["inst1", "inst2"]},
	} as unknown as IUseCreateNameFilterPatternResult;
	const node = (name: string) => ({name});

	const multiSelectOn = async (nodes: {name: string}[]) => {
		const {result} = renderHook(() =>
			useSelectManagerEvents(
				multiPatterns,
				"component",
				[],
				true,
				true,
				manager as never,
			),
		);
		await act(async () =>
			emit("MULTI_SELECT_ON", {manager, nodes, event: pointerEvent}),
		);
		return result.current.selectedNodeNames;
	};

	beforeEach(() => mockListeners.clear());

	it("keeps the pick order across pattern groups", async () => {
		const names = await multiSelectOn([
			node("inst1"),
			node("outA1"),
			node("inst2"),
		]);

		expect(names).toEqual(["inst1", "outA1", "inst2"]);
	});

	it("keeps the pick order across sessions", async () => {
		const names = await multiSelectOn([
			node("outB1"),
			node("outA1"),
			node("outA2"),
		]);

		expect(names).toEqual(["outB1", "outA1", "outA2"]);
	});

	it("skips a node matching no pattern", async () => {
		const names = await multiSelectOn([
			node("inst1"),
			node("other"),
			node("outA1"),
		]);

		expect(names).toEqual(["inst1", "outA1"]);
	});

	it("keeps the node order after a deselection", async () => {
		const {result} = renderHook(() =>
			useSelectManagerEvents(
				multiPatterns,
				"component",
				[],
				true,
				true,
				manager as never,
			),
		);
		await act(async () =>
			emit("MULTI_SELECT_OFF", {
				manager,
				nodes: [node("inst2"), node("outA1"), node("inst1")],
				event: pointerEvent,
			}),
		);

		expect(result.current.selectedNodeNames).toEqual([
			"inst2",
			"outA1",
			"inst1",
		]);
	});

	it("gives names in the manager's node order, so restoreSelection skips", async () => {
		const multiManager = Object.assign(new MultiSelectManager(), {
			id: "component",
			deselectAll: jest.fn(),
			select: jest.fn(),
		});
		const makeNode = (name: string) => ({
			name,
			data: [
				Object.assign(new InteractionData(), {
					restrictedManagers: ["component"],
					interactionStates: {select: true},
				}),
			],
		});
		const nodes = [makeNode("inst1"), makeNode("outA1"), makeNode("inst2")];

		const {result} = renderHook(() => ({
			events: useSelectManagerEvents(
				multiPatterns,
				"component",
				[],
				true,
				true,
				multiManager as never,
			),
			tracked: useTrackedManagerSelection("component"),
		}));
		await act(async () =>
			emit("MULTI_SELECT_ON", {
				manager: multiManager,
				nodes,
				event: pointerEvent,
			}),
		);

		restoreSelection(
			{
				out: nodes.map((n) => ({name: n.name, node: n})),
			} as never,
			"component",
			multiManager as never,
			result.current.events.selectedNodeNames,
			result.current.tracked(multiManager as never),
		);

		expect(multiManager.deselectAll).not.toHaveBeenCalled();
		expect(multiManager.select).not.toHaveBeenCalled();
	});
});

describe("useSelectManagerEvents with a kept minimum selection", () => {
	beforeEach(() => {
		mockListeners.clear();
		manager.select.mockClear();
	});

	it("refuses a deselection below the minimum", async () => {
		const {result} = renderEvents(1);

		await act(async () => deselect(nodeA));

		expect(result.current.selectedNodeNames).toEqual(["a"]);
		expect(manager.select).toHaveBeenCalledWith(
			expect.objectContaining({node: nodeA}),
		);
	});

	it("reports the clicked selection before React renders it", () => {
		const {result} = renderEvents(0);

		select(nodeB);

		expect(result.current.getSelectedNodeNames()).toEqual(["b"]);
	});

	it("replaces the selection when another object is clicked", async () => {
		const {result} = renderEvents(1);

		await act(async () => {
			deselect(nodeA);
			select(nodeB);
		});

		expect(result.current.selectedNodeNames).toEqual(["b"]);
		expect(manager.select).not.toHaveBeenCalled();
	});

	it("clears the selection set by the component (e.g. a removed node)", async () => {
		const {result} = renderEvents(1);

		await act(async () => result.current.setSelectedNodeNames([]));

		expect(result.current.selectedNodeNames).toEqual([]);
	});

	it("deselects without a minimum", async () => {
		const {result} = renderEvents(0);

		await act(async () => deselect(nodeA));

		expect(result.current.selectedNodeNames).toEqual([]);
		expect(manager.select).not.toHaveBeenCalled();
	});
});
