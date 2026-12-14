import {
	InteractionData,
	MultiSelectManager,
	SelectManager,
} from "@shapediver/viewer.features.interaction";
import type {ITreeNode} from "@shapediver/viewer.session";
import {restoreSelection} from "../restoreSelection";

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
	}),
	{virtual: true},
);

const COMPONENT = "component";

const makeNode = (
	name: string,
	managers: string[] = [COMPONENT],
	select = true,
) => {
	const data = Object.assign(new InteractionData(), {
		restrictedManagers: managers,
		interactionStates: {select},
	});
	return {name, data: [data]} as unknown as ITreeNode;
};

const available = (nodes: ITreeNode[]) =>
	({
		out: nodes.map((node) => ({name: (node as {name: string}).name, node})),
	}) as unknown as Parameters<typeof restoreSelection>[0];

const makeSingle = () =>
	Object.assign(new SelectManager(), {
		deselect: jest.fn(),
		select: jest.fn(),
	});
const makeMulti = () =>
	Object.assign(new MultiSelectManager(), {
		deselectAll: jest.fn(),
		select: jest.fn(),
	});

const selectedNodes = (manager: {select: jest.Mock}) =>
	manager.select.mock.calls.map((call) => call[0].node);

describe("restoreSelection", () => {
	const a = makeNode("a");
	const b = makeNode("b");

	it("skips deselect and select when the current selection equals the target", () => {
		const manager = makeSingle();
		restoreSelection(available([a, b]), COMPONENT, manager, ["a"], [a]);
		expect(manager.deselect).not.toHaveBeenCalled();
		expect(manager.select).not.toHaveBeenCalled();
	});

	it("deselects and selects when another node is selected", () => {
		const manager = makeSingle();
		restoreSelection(available([a, b]), COMPONENT, manager, ["a"], [b]);
		expect(manager.deselect).toHaveBeenCalledTimes(1);
		expect(selectedNodes(manager)).toEqual([a]);
	});

	it("deselects and selects when the current selection is empty", () => {
		const manager = makeSingle();
		restoreSelection(available([a, b]), COMPONENT, manager, ["a"], []);
		expect(manager.deselect).toHaveBeenCalledTimes(1);
		expect(selectedNodes(manager)).toEqual([a]);
	});

	it("behaves as before when the current selection is unknown", () => {
		const manager = makeSingle();
		restoreSelection(available([a, b]), COMPONENT, manager, ["a"]);
		expect(manager.deselect).toHaveBeenCalledTimes(1);
		expect(selectedNodes(manager)).toEqual([a]);
	});

	it("restores a multi manager holding the same nodes in another order", () => {
		const manager = makeMulti();
		restoreSelection(
			available([a, b]),
			COMPONENT,
			manager,
			["a", "b"],
			[b, a],
		);
		expect(manager.deselectAll).toHaveBeenCalledTimes(1);
		expect(selectedNodes(manager)).toEqual([a, b]);
	});

	it("skips for a multi manager with the same nodes in the same order", () => {
		const manager = makeMulti();
		restoreSelection(
			available([a, b]),
			COMPONENT,
			manager,
			["a", "b"],
			[a, b],
		);
		expect(manager.deselectAll).not.toHaveBeenCalled();
		expect(manager.select).not.toHaveBeenCalled();
	});

	it("skips for interleaved picks when the names follow the pick order", () => {
		const c = makeNode("c");
		const manager = makeMulti();
		// e.g. instance node, output node, instance node
		restoreSelection(
			available([a, b, c]),
			COMPONENT,
			manager,
			["c", "a", "b"],
			[c, a, b],
		);
		expect(manager.deselectAll).not.toHaveBeenCalled();
		expect(manager.select).not.toHaveBeenCalled();
	});

	it("restores three nodes held in another order in target order", () => {
		const c = makeNode("c");
		const manager = makeMulti();
		restoreSelection(
			available([a, b, c]),
			COMPONENT,
			manager,
			["a", "b", "c"],
			[a, c, b],
		);
		expect(manager.deselectAll).toHaveBeenCalledTimes(1);
		expect(selectedNodes(manager)).toEqual([a, b, c]);
	});

	it("deselects all and selects again for a multi manager with a subset", () => {
		const manager = makeMulti();
		restoreSelection(
			available([a, b]),
			COMPONENT,
			manager,
			["a", "b"],
			[a],
		);
		expect(manager.deselectAll).toHaveBeenCalledTimes(1);
		expect(selectedNodes(manager)).toEqual([a, b]);
	});

	it("deselects all and selects only the target for a multi manager with a superset", () => {
		const manager = makeMulti();
		restoreSelection(available([a, b]), COMPONENT, manager, ["a"], [a, b]);
		expect(manager.deselectAll).toHaveBeenCalledTimes(1);
		expect(selectedNodes(manager)).toEqual([a]);
	});

	it("restores when the selection equals the target but the select state is not set", () => {
		const fresh = makeNode("f", [COMPONENT], false);
		const manager = makeSingle();
		restoreSelection(
			available([fresh]),
			COMPONENT,
			manager,
			["f"],
			[fresh],
		);
		expect(manager.deselect).toHaveBeenCalledTimes(1);
		expect(selectedNodes(manager)).toEqual([fresh]);
	});

	const makeData = (managers: string[], select: boolean) =>
		Object.assign(new InteractionData(), {
			restrictedManagers: managers,
			interactionStates: {select},
		});

	it("skips when the first select-capable data the viewer picks has select set", () => {
		const node = {
			name: "m",
			data: [makeData([], true), makeData([COMPONENT], false)],
		} as unknown as ITreeNode;
		const manager = makeSingle();
		restoreSelection(available([node]), COMPONENT, manager, ["m"], [node]);
		expect(manager.deselect).not.toHaveBeenCalled();
		expect(manager.select).not.toHaveBeenCalled();
	});

	it("restores when the first select-capable data the viewer picks has select not set", () => {
		const node = {
			name: "m",
			data: [makeData([], false), makeData([COMPONENT], true)],
		} as unknown as ITreeNode;
		const manager = makeSingle();
		restoreSelection(available([node]), COMPONENT, manager, ["m"], [node]);
		expect(manager.deselect).toHaveBeenCalledTimes(1);
		expect(selectedNodes(manager)).toEqual([node]);
	});

	it("skips data which is not select-capable when reading the select state", () => {
		const hoverOnly = Object.assign(makeData([], false), {
			interactionTypes: {hover: true},
		});
		const node = {
			name: "m",
			data: [hoverOnly, makeData([COMPONENT], true)],
		} as unknown as ITreeNode;
		const manager = makeSingle();
		restoreSelection(available([node]), COMPONENT, manager, ["m"], [node]);
		expect(manager.select).not.toHaveBeenCalled();
	});

	it("selects a duplicated name once for a multi manager", () => {
		const manager = makeMulti();
		restoreSelection(
			available([a, b]),
			COMPONENT,
			manager,
			["a", "a"],
			[a, b],
		);
		expect(manager.deselectAll).toHaveBeenCalledTimes(1);
		expect(selectedNodes(manager)).toEqual([a]);
	});

	it("skips when duplicate names match the current selection in first-occurrence order", () => {
		const manager = makeMulti();
		restoreSelection(
			available([a, b]),
			COMPONENT,
			manager,
			["a", "b", "a"],
			[a, b],
		);
		expect(manager.deselectAll).not.toHaveBeenCalled();
		expect(manager.select).not.toHaveBeenCalled();
	});

	it("restores when the manager holds a duplicate of the target node", () => {
		const manager = makeMulti();
		restoreSelection(available([a, b]), COMPONENT, manager, ["a"], [a, a]);
		expect(manager.deselectAll).toHaveBeenCalledTimes(1);
		expect(selectedNodes(manager)).toEqual([a]);
	});

	it("ignores candidates without matching interaction data", () => {
		const other = makeNode("c", ["another-manager"]);
		const manager = makeSingle();
		restoreSelection(available([other]), COMPONENT, manager, ["c"], []);
		expect(manager.deselect).not.toHaveBeenCalled();
		expect(manager.select).not.toHaveBeenCalled();

		restoreSelection(available([other]), COMPONENT, manager, ["c"], [a]);
		expect(manager.deselect).toHaveBeenCalledTimes(1);
		expect(manager.select).not.toHaveBeenCalled();
	});
});
