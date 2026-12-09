import {
	hasLocalTransformationChange,
	hasLocalTransformationDelta,
	hasSelectedLocalTransformationDelta,
	mergeTransformationEvent,
} from "../transformedNodes";

const matrix = (translateX: number) => [
	1,
	0,
	0,
	0,
	0,
	1,
	0,
	0,
	0,
	0,
	1,
	0,
	translateX,
	0,
	0,
	1,
];

const event = (ids: string[], offsets: number[]) => ({
	nodes: ids.map((id) => ({id})),
	transformations: offsets.map((offset) => matrix(offset)),
	localTransformations: offsets.map((offset) => matrix(offset - 1)),
});

describe("mergeTransformationEvent", () => {
	const names = new Map([
		["node-a", "Boxes.box_a"],
		["node-b", "Boxes.box_b"],
	]);

	it("assigns each node its own matrix", () => {
		const result = mergeTransformationEvent(
			[],
			event(["node-a", "node-b"], [10, 20]),
			names,
			["Boxes.box_a", "Boxes.box_b"],
		);
		expect(result).toEqual([
			{
				name: "Boxes.box_a",
				transformation: matrix(10),
				localTransformations: matrix(9),
			},
			{
				name: "Boxes.box_b",
				transformation: matrix(20),
				localTransformations: matrix(19),
			},
		]);
	});

	it("keeps the order of the event independent of the selection order", () => {
		const result = mergeTransformationEvent(
			[],
			event(["node-b", "node-a"], [20, 10]),
			names,
			["Boxes.box_a", "Boxes.box_b"],
		);
		expect(
			Object.fromEntries(
				result.map((node) => [node.name, node.transformation[12]]),
			),
		).toEqual({"Boxes.box_a": 10, "Boxes.box_b": 20});
	});

	it("updates existing entries without mutating them", () => {
		const existing = {
			name: "Boxes.box_a",
			transformation: matrix(1),
			localTransformations: matrix(0),
		};
		const current = [existing];
		const result = mergeTransformationEvent(
			current,
			event(["node-a"], [5]),
			names,
			["Boxes.box_a"],
		);
		expect(result).not.toBe(current);
		expect(existing.transformation).toEqual(matrix(1));
		expect(result).toEqual([
			{
				name: "Boxes.box_a",
				transformation: matrix(5),
				localTransformations: matrix(4),
			},
		]);
	});

	it("keeps previously transformed nodes that are not part of the event", () => {
		const other = {name: "Boxes.box_c", transformation: matrix(3)};
		const result = mergeTransformationEvent(
			[other],
			event(["node-a"], [5]),
			names,
			["Boxes.box_a"],
		);
		expect(result.map((node) => node.name)).toEqual([
			"Boxes.box_c",
			"Boxes.box_a",
		]);
	});

	it("falls back to the single selected name for a single unknown node", () => {
		const result = mergeTransformationEvent(
			[],
			event(["unknown"], [7]),
			new Map(),
			["Boxes.box_a"],
		);
		expect(result.map((node) => node.name)).toEqual(["Boxes.box_a"]);
	});

	it("skips unknown nodes when several are transformed", () => {
		const result = mergeTransformationEvent(
			[],
			event(["unknown", "node-b"], [7, 8]),
			names,
			["Boxes.box_a", "Boxes.box_b"],
		);
		expect(result.map((node) => node.name)).toEqual(["Boxes.box_b"]);
	});

	it("skips nodes that are no longer selected", () => {
		const result = mergeTransformationEvent(
			[],
			event(["node-a", "node-b"], [1, 2]),
			names,
			["Boxes.box_b"],
		);
		expect(result.map((node) => node.name)).toEqual(["Boxes.box_b"]);
	});
});

describe("hasLocalTransformationDelta", () => {
	const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
	const translated = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0, 0, 1];

	it("ignores nodes without local transformations (committed values)", () => {
		expect(hasLocalTransformationDelta([{}])).toBe(false);
	});

	it("ignores identity gizmos after a selection (within epsilon)", () => {
		expect(
			hasLocalTransformationDelta([
				{localTransformations: identity},
				{localTransformations: identity.map((v) => v + 1e-7)},
			]),
		).toBe(false);
	});

	it("ignores the rounding errors of a gizmo created on a slanted plane", () => {
		// reported by a rectangle transform at rest (SS-10334)
		const slanted = [
			1, 0.0000198, 0.0000419, 0, -0.0000253, 1, 1.11e-8, 0, 0.0000388, 0,
			1, 0, 0, 0, 0, 1,
		];
		expect(
			hasLocalTransformationDelta([{localTransformations: slanted}]),
		).toBe(false);
	});

	it("detects a moved handle", () => {
		expect(
			hasLocalTransformationDelta([
				{localTransformations: identity},
				{localTransformations: translated},
			]),
		).toBe(true);
	});

	it("detects a small move and a small rotation", () => {
		const nudged = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.01, 0, 0, 1];
		// about 0.06 degrees around z
		const c = Math.cos(0.001);
		const s = Math.sin(0.001);
		const rotated = [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
		expect(
			hasLocalTransformationDelta([{localTransformations: nudged}]),
		).toBe(true);
		expect(
			hasLocalTransformationDelta([{localTransformations: rotated}]),
		).toBe(true);
	});

	it("ignores a tool at rest whose sent transformation is the identity", () => {
		// a rectangle transform created on the slanted face of a Salem
		// slant marker (SS-10747): the local matrix is about 6e-4 off the
		// identity, the viewer reports the identity to send to the model
		const slantedRest = [
			1.0000003576278687, -0.000023868686184869148, 0.0005721750785596669,
			0, -0.0005001197569072247, 1.0000001192092896,
			-2.1962134155728563e-7, 0, 0.00027955055702477694,
			-2.1294883367772854e-7, 1.000000238418579, 0,
			-2.5224267119483557e-13, 0, -1.5543122344752192e-15, 1,
		];
		expect(
			hasLocalTransformationDelta([
				{transformation: identity, localTransformations: slantedRest},
			]),
		).toBe(false);
		// without the sent transformation only the local matrix decides
		expect(
			hasLocalTransformationDelta([{localTransformations: slantedRest}]),
		).toBe(true);
	});

	it("detects a move when the sent transformation is off the identity", () => {
		expect(
			hasLocalTransformationDelta([
				{transformation: translated, localTransformations: translated},
			]),
		).toBe(true);
	});

	it("compares the sent transformation with the committed one", () => {
		// a tool at rest on a node that was moved before reports the
		// committed transformation, with the same rounding in its local matrix
		const noise = [
			1, 0, 0.0005721750785596669, 0, -0.0005001197569072247, 1, 0, 0, 0,
			0, 1, 0, 0, 0, 0, 1,
		];
		const committed = [{name: "a", transformation: translated}];
		expect(
			hasLocalTransformationDelta(
				[
					{
						name: "a",
						transformation: translated.map((v) => v + 1e-6),
						localTransformations: noise,
					},
				],
				committed,
			),
		).toBe(false);
		// a further move of the same node is detected
		expect(
			hasLocalTransformationDelta(
				[
					{
						name: "a",
						transformation: identity,
						localTransformations: translated,
					},
				],
				committed,
			),
		).toBe(true);
		// the committed value of another node does not count
		expect(
			hasLocalTransformationDelta(
				[
					{
						name: "b",
						transformation: translated,
						localTransformations: noise,
					},
				],
				committed,
			),
		).toBe(true);
	});

	it("scales the translation tolerance with the distance from the origin", () => {
		const noise = [
			1, 0, 0.0005721750785596669, 0, -0.0005001197569072247, 1, 0, 0, 0,
			0, 1, 0, 0, 0, 0, 1,
		];
		const far = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5000, 0, 0, 1];
		const committed = [{name: "a", transformation: far}];
		const at = (dx: number, dy: number) =>
			hasLocalTransformationDelta(
				[
					{
						name: "a",
						transformation: far.map((v, i) =>
							i === 12 ? v + dx : i === 13 ? v + dy : v,
						),
						localTransformations: noise,
					},
				],
				committed,
			);
		// rounding at 5000 units from the origin, on another axis too
		expect(at(0.02, 0.05)).toBe(false);
		// a real move of 2 units is still detected
		expect(at(2, 0)).toBe(true);
		expect(at(0, 2)).toBe(true);
	});

	it("treats a malformed matrix as no delta", () => {
		expect(
			hasLocalTransformationDelta([{localTransformations: [1, 0, 0, 1]}]),
		).toBe(false);
	});
});

describe("hasSelectedLocalTransformationDelta", () => {
	const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
	const translated = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0, 0, 1];

	it("ignores a move of an object that is no longer selected", () => {
		expect(
			hasSelectedLocalTransformationDelta(
				[
					{name: "a", localTransformations: translated},
					{name: "b", localTransformations: identity},
				],
				["b"],
			),
		).toBe(false);
	});

	it("ignores the selected object at rest after a recomputation", () => {
		// the identity is sent for a tool at rest: no automatic update
		const offIdentity = identity.map((v, i) => (i === 2 ? 0.0006 : v));
		expect(
			hasSelectedLocalTransformationDelta(
				[
					{
						name: "b",
						transformation: identity,
						localTransformations: offIdentity,
					},
				],
				["b"],
			),
		).toBe(false);
	});

	it("detects a move of the selected object", () => {
		expect(
			hasSelectedLocalTransformationDelta(
				[
					{name: "a", localTransformations: translated},
					{name: "b", localTransformations: translated},
				],
				["b"],
			),
		).toBe(true);
	});
});

describe("hasLocalTransformationChange", () => {
	const identityMatrix = matrix(0);
	const node = (localTransformations?: number[], name = "a") => ({
		name,
		transformation: identityMatrix,
		localTransformations,
	});
	const off = (value: number, index = 1) =>
		identityMatrix.map((v, i) => (i === index ? v + value : v));

	it("is false within the tolerance of the stored matrix", () => {
		expect(
			hasLocalTransformationChange(
				[node(off(2.8e-4))],
				[node(off(2.8e-4 + 1e-6))],
			),
		).toBe(false);
	});

	it("is true beyond the tolerance of the stored matrix", () => {
		expect(
			hasLocalTransformationChange(
				[node(off(2.8e-4))],
				[node(off(2.8e-4 + 1e-3))],
			),
		).toBe(true);
	});

	it("compares with the identity when no matrix is stored", () => {
		expect(hasLocalTransformationChange([], [node(off(1e-6))])).toBe(false);
		expect(hasLocalTransformationChange([], [node(matrix(5))])).toBe(true);
	});

	it("skips a node without a local transformation", () => {
		expect(hasLocalTransformationChange([], [node(undefined)])).toBe(false);
	});

	it("compares by name", () => {
		expect(
			hasLocalTransformationChange(
				[node(matrix(5), "b")],
				[node(matrix(5), "a")],
			),
		).toBe(true);
	});
});
