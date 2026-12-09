import {mat4} from "gl-matrix";

export type TransformedNode = {
	name: string;
	transformation: number[];
	localTransformations?: number[];
};

const IDENTITY = mat4.create();

/**
 * Entries of a local transformation closer to the identity than this
 * (relative to the entry) are rounding errors, not a move: a tool created on a
 * slanted plane reports up to 4e-5 (SS-10334).
 */
const IDENTITY_TOLERANCE = 1e-4;

const isIdentity = (matrix: readonly number[]): boolean =>
	matrix.every(
		(value, i) =>
			Math.abs(value - IDENTITY[i]) <=
			IDENTITY_TOLERANCE * Math.max(1, Math.abs(value)),
	);

/** Indices of the translation in a column-major 4x4 matrix. */
const TRANSLATION = [12, 13, 14];

/**
 * Whether two transformations are equal up to rounding errors. The rounding
 * error of the translation grows with the distance from the origin, on every
 * axis, so its tolerance is relative to the length of the translation.
 */
const isClose = (
	matrix: readonly number[],
	other: readonly number[],
): boolean => {
	const distance = Math.max(
		1,
		Math.hypot(...TRANSLATION.map((i) => matrix[i])),
		Math.hypot(...TRANSLATION.map((i) => other[i])),
	);
	return matrix.every(
		(value, i) =>
			Math.abs(value - other[i]) <=
			IDENTITY_TOLERANCE *
				(TRANSLATION.includes(i)
					? distance
					: Math.max(1, Math.abs(value))),
	);
};

const isMatrix = (matrix: readonly number[] | undefined): matrix is number[] =>
	matrix !== undefined && matrix.length === 16;

/**
 * Whether a handle of the transformation tool was moved.
 *
 * The transformation tools emit a matrix change when they are created, with
 * identity local transformations (up to rounding errors). Only a non-identity
 * local transformation is a change made by the user.
 *
 * The transformation sent to the model must differ from what the model
 * already has too: the local matrix of a tool created on a slanted plane can
 * be further off than the tolerance (about 6e-4, SS-10747), while the tool at
 * rest reports the transformation already committed for the node (`committed`),
 * or the identity for a node without one. Sending that again would recompute
 * the model, which creates the tool again with the same error, endlessly.
 */
export const hasLocalTransformationDelta = (
	nodes: readonly Partial<
		Pick<
			TransformedNode,
			"name" | "localTransformations" | "transformation"
		>
	>[],
	committed: readonly Pick<TransformedNode, "name" | "transformation">[] = [],
): boolean =>
	nodes.some((node) => {
		if (
			!isMatrix(node.localTransformations) ||
			isIdentity(node.localTransformations)
		)
			return false;
		if (!isMatrix(node.transformation)) return true;
		const atRest = committed.find((c) => c.name === node.name);
		return isMatrix(atRest?.transformation)
			? !isClose(node.transformation, atRest.transformation)
			: !isIdentity(node.transformation);
	});

/**
 * Whether the selected object was moved by a handle.
 *
 * A gizmo reports the selected object only. The local matrix of an object
 * that is no longer selected is a move already made: it stays in the value
 * of a later send. The identity matrix of a gizmo created again must not
 * schedule another update.
 */
export const hasSelectedLocalTransformationDelta = (
	nodes: readonly (Pick<TransformedNode, "name"> &
		Partial<
			Pick<TransformedNode, "localTransformations" | "transformation">
		>)[],
	selectedNames: readonly string[],
	committed: readonly Pick<TransformedNode, "name" | "transformation">[] = [],
): boolean =>
	hasLocalTransformationDelta(
		nodes.filter((node) => selectedNames.includes(node.name)),
		committed,
	);

/**
 * Merge a MATRIX_CHANGED event of a transformation tool into the transformed nodes.
 *
 * The event lists one matrix per scene node. Each node is mapped to its
 * interaction name through `nodeNames` (scene node id to name). A single node
 * with a single selected name falls back to that name.
 *
 * @returns A new array. Entries of `current` are not mutated.
 */
export const mergeTransformationEvent = (
	current: readonly TransformedNode[],
	event: {
		nodes: readonly {id: string}[];
		transformations: readonly ArrayLike<number>[];
		localTransformations: readonly ArrayLike<number>[];
	},
	nodeNames: ReadonlyMap<string, string>,
	selectedNodeNames: readonly string[],
): TransformedNode[] => {
	const result = [...current];
	event.nodes.forEach((node, i) => {
		const name =
			nodeNames.get(node.id) ??
			(event.nodes.length === 1 && selectedNodeNames.length === 1
				? selectedNodeNames[0]
				: undefined);
		if (name === undefined || !selectedNodeNames.includes(name)) return;
		const entry: TransformedNode = {
			name,
			transformation: Array.from(event.transformations[i]),
			localTransformations: Array.from(event.localTransformations[i]),
		};
		const index = result.findIndex((tn) => tn.name === name);
		if (index !== -1) result[index] = entry;
		else result.push(entry);
	});
	return result;
};

/**
 * Whether a merged matrix change moved a node: the local transformation of a
 * node differs from the one stored before (the identity when none is stored)
 * by more than rounding errors. A gesture which ends where it started
 * (a click) reports the stored matrix again.
 */
export const hasLocalTransformationChange = (
	before: readonly TransformedNode[],
	after: readonly TransformedNode[],
): boolean =>
	after.some((node) => {
		if (!isMatrix(node.localTransformations)) return false;
		const stored = before.find(
			(b) => b.name === node.name,
		)?.localTransformations;
		return !isClose(
			node.localTransformations,
			isMatrix(stored) ? stored : Array.from(IDENTITY),
		);
	});
