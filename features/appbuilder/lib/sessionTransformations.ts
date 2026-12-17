import type {Mat4Array} from "@AppBuilderLib/entities/parameter/config/common";
import {
	ITreeNode,
	SessionOutputData,
	TreeNode,
} from "@shapediver/viewer.session";
import {mat4} from "gl-matrix";
import type {IAppBuilder} from "../config/appbuilder";

/** A session whose outputs are shown once per transformation. */
export interface ISessionTransformationSpec {
	sessionId: string;
	/** Effective name of the node that parents `transformations[i]`. */
	name: string;
	transformations: number[][];
}

export interface ISessionTransformationWarning {
	key: string;
	message: string;
}

/** What {@link applySessionTransformations} added to a session root. */
export interface IAppliedSessionTransformations {
	name: string;
	/** JSON of the transformations the node was built from. */
	key: string;
	/** The named node, a direct child of the session root. */
	node: ITreeNode;
	/** Source outputs hidden by this application, restored on removal. */
	hidden: ITreeNode[];
}

/**
 * Work out which sessions get a transformed copy of their outputs.
 * Only owned sessions with at least one transformation get a spec. A session
 * whose effective name contains a dot, or is already used by an instance or an
 * earlier session, is skipped with a warning and shown untransformed.
 */
export function resolveSessionTransformations(
	appBuilderData: IAppBuilder | undefined,
	ownedIds: Iterable<string>,
): {
	specs: ISessionTransformationSpec[];
	warnings: ISessionTransformationWarning[];
} {
	const specs: ISessionTransformationSpec[] = [];
	const warnings: ISessionTransformationWarning[] = [];
	const owned = new Set(ownedIds);
	const usedNames = new Set(
		(appBuilderData?.instances ?? []).map(
			(instance, index) => instance.name ?? `instances[${index}]`,
		),
	);
	const seenIds = new Set<string>();

	(appBuilderData?.sessions ?? []).forEach((definition, index) => {
		if (seenIds.has(definition.sessionId)) return;
		seenIds.add(definition.sessionId);
		if (!owned.has(definition.sessionId)) return;
		if (!definition.transformations?.length) return;
		// The App output is not always validated: check the shape here.
		if (
			!Array.isArray(definition.transformations) ||
			!definition.transformations.every(
				(matrix) =>
					Array.isArray(matrix) &&
					matrix.length === 16 &&
					matrix.every((value) => Number.isFinite(value)),
			)
		) {
			warnings.push({
				key: `transformationsMatrix:${definition.sessionId}`,
				message: `Session "${definition.sessionId}" has a transformation that is not 16 finite numbers. Showing the session without transformations.`,
			});
			return;
		}

		const name = definition.name ?? `sessions[${index}]`;
		if (name.includes(".")) {
			warnings.push({
				key: `transformationsName:${definition.sessionId}`,
				message: `Session "${definition.sessionId}" has the name "${name}" which contains a dot. Showing the session without transformations.`,
			});
			return;
		}
		if (usedNames.has(name)) {
			warnings.push({
				key: `transformationsName:${definition.sessionId}`,
				message: `Session "${definition.sessionId}" has the name "${name}" which is already used by an instance or another session. Showing the session without transformations.`,
			});
			return;
		}
		usedNames.add(name);
		specs.push({
			sessionId: definition.sessionId,
			name,
			transformations: definition.transformations,
		});
	});

	return {specs, warnings};
}

/**
 * Remove the named node from the session root it was added to and show the
 * source outputs this application hid.
 */
export function removeSessionTransformations(
	applied: IAppliedSessionTransformations,
): void {
	const parent = applied.node.parent;
	parent?.removeChild(applied.node);
	applied.hidden.forEach((source) => (source.visible = true));
	parent?.updateVersion();
}

const isOutputNode = (node: ITreeNode) =>
	node.data.some((d) => d instanceof SessionOutputData);

/**
 * Build `NAME > transformations[i] > copies of the outputs` on a session root.
 * Only the output nodes of the root are copied. They stay children of the root
 * (the viewer finds them by name when an output updates) and are hidden.
 * Calling it again with the same root and spec does nothing, unless `rebuild`
 * is set (the viewer updated the session, so the outputs may have changed).
 * A changed name or changed matrices rebuild the node.
 *
 * `previous` may belong to another session node. That node is left untouched:
 * it can still be displayed, and the viewer can still cancel the update.
 * On the same root the previous node is removed and its sources are shown
 * again before the rebuild.
 */
export function applySessionTransformations(
	root: ITreeNode,
	spec: Pick<ISessionTransformationSpec, "name" | "transformations">,
	previous?: IAppliedSessionTransformations,
	rebuild = false,
): IAppliedSessionTransformations {
	const key = JSON.stringify(spec.transformations);
	const sameRoot = previous?.node.parent === root;
	if (
		previous &&
		!rebuild &&
		previous.name === spec.name &&
		previous.key === key &&
		sameRoot
	)
		return previous;

	if (previous && sameRoot) removeSessionTransformations(previous);

	// The viewer reuses the node of an output that did not change when it builds
	// a new session root. We hid it in the previous application: it was visible
	// originally, so show it before copying.
	if (previous && !sameRoot)
		for (const source of previous.hidden)
			if (source.parent === root) source.visible = true;

	const node = new TreeNode(spec.name);
	node.originalName = spec.name;
	const sources = root.children.filter(
		(child) => child !== node && isOutputNode(child),
	);
	const hidden: ITreeNode[] = [];

	spec.transformations.forEach((transformation, index) => {
		const id = `transformations[${index}]`;
		const transformationNode = new TreeNode(id);
		transformationNode.originalName = id;
		transformationNode.addTransformation({
			id,
			matrix: mat4.fromValues(
				...(transformation as unknown as Mat4Array),
			),
		});
		for (const source of sources) {
			const copy = source.clone();
			transformationNode.addChild(copy);
		}
		node.addChild(transformationNode);
	});

	for (const source of sources) {
		if (!source.visible) continue;
		source.visible = false;
		hidden.push(source);
	}

	root.addChild(node);
	root.updateVersion();

	return {name: spec.name, key, node, hidden};
}
