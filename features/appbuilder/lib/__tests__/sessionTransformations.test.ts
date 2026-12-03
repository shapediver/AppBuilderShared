import type {ResOutput} from "@shapediver/sdk.geometry-api-sdk-v2";
import {
	ITreeNode,
	SessionOutputData,
	TreeNode,
} from "@shapediver/viewer.session";
import type {IAppBuilder} from "../../config/appbuilder";
import {
	applySessionTransformations,
	removeSessionTransformations,
	resolveSessionTransformations,
} from "../sessionTransformations";

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const moved = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];

const data = (value: unknown) => value as IAppBuilder;

describe("resolveSessionTransformations", () => {
	it("names a session sessions[i] by default and uses a custom name", () => {
		const {specs, warnings} = resolveSessionTransformations(
			data({
				sessions: [
					{sessionId: "a", transformations: [identity]},
					{sessionId: "b", name: "dining", transformations: [moved]},
				],
			}),
			["a", "b"],
		);
		expect(warnings).toEqual([]);
		expect(specs.map((s) => [s.sessionId, s.name])).toEqual([
			["a", "sessions[0]"],
			["b", "dining"],
		]);
	});

	it("numbers sessions[i] by the index in the full sessions array", () => {
		const {specs} = resolveSessionTransformations(
			data({
				sessions: [
					{sessionId: "a"},
					{sessionId: "x"},
					{sessionId: "b", transformations: [identity]},
				],
			}),
			["a", "b"],
		);
		expect(specs.map((s) => [s.sessionId, s.name])).toEqual([
			["b", "sessions[2]"],
		]);
	});

	it("gives no spec without transformations, regardless of name", () => {
		const {specs} = resolveSessionTransformations(
			data({
				sessions: [
					{sessionId: "a", name: "x"},
					{sessionId: "b", transformations: []},
				],
			}),
			["a", "b"],
		);
		expect(specs).toEqual([]);
	});

	it("skips sessions this hook does not own", () => {
		const {specs} = resolveSessionTransformations(
			data({sessions: [{sessionId: "a", transformations: [identity]}]}),
			[],
		);
		expect(specs).toEqual([]);
	});

	it("rejects a matrix that is not 16 finite numbers", () => {
		const {specs, warnings} = resolveSessionTransformations(
			data({
				sessions: [
					{sessionId: "a", transformations: [identity, [1, 0, 0]]},
					{
						sessionId: "b",
						transformations: [[...moved.slice(0, 15), NaN]],
					},
					{sessionId: "c", transformations: [moved]},
					{sessionId: "d", transformations: [null]},
					{sessionId: "e", transformations: "x"},
				],
			}),
			["a", "b", "c", "d", "e"],
		);
		expect(specs.map((s) => s.sessionId)).toEqual(["c"]);
		expect(warnings.map((w) => w.key)).toEqual([
			"transformationsMatrix:a",
			"transformationsMatrix:b",
			"transformationsMatrix:d",
			"transformationsMatrix:e",
		]);
	});

	it("rejects a name with a dot", () => {
		const {specs, warnings} = resolveSessionTransformations(
			data({
				sessions: [
					{sessionId: "a", name: "a.b", transformations: [identity]},
				],
			}),
			["a"],
		);
		expect(specs).toEqual([]);
		expect(warnings).toHaveLength(1);
	});

	it("rejects a name used by an instance, also the default one", () => {
		const {specs, warnings} = resolveSessionTransformations(
			data({
				instances: [{sessionId: "i", name: "chairs"}, {sessionId: "j"}],
				sessions: [
					{
						sessionId: "a",
						name: "chairs",
						transformations: [identity],
					},
					{
						sessionId: "b",
						name: "instances[1]",
						transformations: [identity],
					},
				],
			}),
			["a", "b"],
		);
		expect(specs).toEqual([]);
		expect(warnings).toHaveLength(2);
	});

	it("rejects a name used by an earlier session", () => {
		const {specs, warnings} = resolveSessionTransformations(
			data({
				sessions: [
					{sessionId: "a", name: "same", transformations: [identity]},
					{sessionId: "b", name: "same", transformations: [identity]},
				],
			}),
			["a", "b"],
		);
		expect(specs.map((s) => s.sessionId)).toEqual(["a"]);
		expect(warnings).toHaveLength(1);
	});
});

function makeOutput(name: string) {
	const node = new TreeNode(name);
	node.data.push(new SessionOutputData({} as ResOutput));
	return node;
}

function makeRoot() {
	const root = new TreeNode("root");
	const geometry = makeOutput("geometry");
	geometry.addChild(new TreeNode("seat"));
	const other = makeOutput("other");
	root.addChild(geometry);
	root.addChild(other);
	return {root, geometry, other};
}

const namedNodes = (root: ITreeNode, name: string) =>
	root.children.filter((c) => c.name === name);

describe("applySessionTransformations", () => {
	const spec = {name: "sessions[0]", transformations: [identity, moved]};

	it("builds NAME > transformations[i] > copies and hides the sources", () => {
		const {root, geometry, other} = makeRoot();
		const applied = applySessionTransformations(root, spec);

		expect(applied.node.parent).toBe(root);
		expect(applied.node.originalName).toBe("sessions[0]");
		expect(applied.node.children.map((c) => c.originalName)).toEqual([
			"transformations[0]",
			"transformations[1]",
		]);
		expect(applied.node.children.map((c) => c.name)).toEqual([
			"transformations[0]",
			"transformations[1]",
		]);
		applied.node.children.forEach((t, i) => {
			expect(t.children.map((c) => c.name)).toEqual([
				"geometry",
				"other",
			]);
			expect(t.children.every((c) => c.visible)).toBe(true);
			expect(t.children[0].children[0].name).toBe("seat");
			expect(Array.from(t.transformations[0].matrix)).toEqual(
				i === 0 ? identity : moved,
			);
		});
		expect(geometry.visible).toBe(false);
		expect(other.visible).toBe(false);
		// the sources stay direct children of the root
		expect(root.children).toContain(geometry);
	});

	it("copies only output nodes", () => {
		const {root} = makeRoot();
		const extra = new TreeNode("extra");
		root.addChild(extra);
		const applied = applySessionTransformations(root, spec);
		expect(applied.node.children[0].children.map((c) => c.name)).toEqual([
			"geometry",
			"other",
		]);
		expect(extra.visible).toBe(true);
	});

	it("keeps a source that was already hidden hidden on removal", () => {
		const {root, geometry, other} = makeRoot();
		geometry.visible = false;
		const applied = applySessionTransformations(root, spec);

		removeSessionTransformations(applied);
		expect(geometry.visible).toBe(false);
		expect(other.visible).toBe(true);
	});

	it("does nothing when applied again with the same spec", () => {
		const {root} = makeRoot();
		const first = applySessionTransformations(root, spec);
		const second = applySessionTransformations(root, spec, first);
		expect(second).toBe(first);
		expect(namedNodes(root, "sessions[0]")).toHaveLength(1);
		expect(root.children).toHaveLength(3);
	});

	it("rebuilds with one named node when the matrices change", () => {
		const {root, geometry} = makeRoot();
		const first = applySessionTransformations(root, spec);
		const second = applySessionTransformations(
			root,
			{name: "sessions[0]", transformations: [moved]},
			first,
		);
		expect(second.node).not.toBe(first.node);
		expect(namedNodes(root, "sessions[0]")).toEqual([second.node]);
		expect(second.node.children).toHaveLength(1);
		expect(second.node.children[0].children.every((c) => c.visible)).toBe(
			true,
		);
		expect(geometry.visible).toBe(false);
	});

	it("renames the node when the name changes", () => {
		const {root} = makeRoot();
		const first = applySessionTransformations(root, spec);
		const second = applySessionTransformations(
			root,
			{name: "dining", transformations: spec.transformations},
			first,
		);
		expect(namedNodes(root, "sessions[0]")).toHaveLength(0);
		expect(namedNodes(root, "dining")).toEqual([second.node]);
	});

	it("rebuilds on a new session node and leaves the old one untouched", () => {
		const old = makeRoot();
		const first = applySessionTransformations(old.root, spec);
		const next = makeRoot();
		const second = applySessionTransformations(next.root, spec, first);
		expect(second.node.parent).toBe(next.root);
		expect(next.geometry.visible).toBe(false);
		expect(first.node.parent).toBe(old.root);
		expect(old.root.children).toContain(first.node);
		expect(old.geometry.visible).toBe(false);
	});

	it("shows a reused output again before copying it on a new root", () => {
		const a = makeRoot();
		const first = applySessionTransformations(a.root, spec);
		expect(a.other.visible).toBe(false);

		// the viewer builds a new root, reuses the node of the unchanged
		// output "other" (moved from the old root) and makes a fresh geometry
		const rootB = new TreeNode("rootB");
		const freshGeometry = makeOutput("geometry");
		rootB.addChild(freshGeometry);
		rootB.addChild(a.other);
		expect(a.other.visible).toBe(false);

		const second = applySessionTransformations(rootB, spec, first);
		second.node.children.forEach((t) => {
			expect(t.children.map((c) => [c.name, c.visible])).toEqual([
				["geometry", true],
				["other", true],
			]);
		});
		expect(a.other.visible).toBe(false);
		expect(freshGeometry.visible).toBe(false);
		expect(second.hidden).toEqual(
			expect.arrayContaining([a.other, freshGeometry]),
		);

		removeSessionTransformations(second);
		expect(a.other.visible).toBe(true);
		expect(freshGeometry.visible).toBe(true);
	});

	it("rebuilds on the same root when asked to", () => {
		const {root} = makeRoot();
		const first = applySessionTransformations(root, spec);
		const second = applySessionTransformations(root, spec, first, true);
		expect(second).not.toBe(first);
		expect(namedNodes(root, "sessions[0]")).toEqual([second.node]);
	});
});

describe("removeSessionTransformations", () => {
	it("removes the named node and restores the sources", () => {
		const {root, geometry, other} = makeRoot();
		const applied = applySessionTransformations(root, {
			name: "sessions[0]",
			transformations: [identity],
		});
		removeSessionTransformations(applied);
		expect(root.children).toEqual([geometry, other]);
		expect(geometry.visible).toBe(true);
		expect(other.visible).toBe(true);
	});
});
