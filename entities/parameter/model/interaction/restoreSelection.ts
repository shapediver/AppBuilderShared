import {
	InteractionData,
	MultiSelectManager,
	SelectManager,
} from "@shapediver/viewer.features.interaction";
import {ITreeNode} from "@shapediver/viewer.session";
import {vec3} from "gl-matrix";
import type {IUseNodeInteractionDataResult} from "./useNodeInteractionData";

/**
 * Restore the selection status: the candidate nodes (the nodes the interaction
 * data was added to, see useNodesInteractionData) whose names are selected are
 * selected, all others are deselected.
 *
 * The candidates are used instead of traversing the output nodes of the session
 * API: output.node lags behind the output update callback which adds the
 * interaction data, traversing it would miss the new nodes after an update.
 *
 * If the nodes currently selected by the manager are known and are exactly the
 * nodes to select, in the same order (duplicate names count once), and the
 * select state is set on the interaction data the viewer would use for
 * componentId (the first select-capable one that is unrestricted or restricted
 * to componentId; none found counts as not set), nothing is done: deselecting and
 * selecting again would emit SELECT_OFF / SELECT_ON events to listeners for an
 * unchanged selection. A node whose interaction data was re-created (select
 * state false, e.g. after an instance pattern re-registration) is restored.
 *
 * @param availableNodeNames The candidate nodes per output/instance.
 * @param componentId
 * @param selectManager
 * @param selectedNodeNames
 * @param currentSelection The nodes the manager currently has selected, if known.
 */
export const restoreSelection = (
	availableNodeNames: {[key: string]: IUseNodeInteractionDataResult},
	componentId: string,
	selectManager?: SelectManager | MultiSelectManager,
	selectedNodeNames: string[] = [],
	currentSelection?: ITreeNode[],
) => {
	if (!selectManager) return;

	const candidates = Object.values(availableNodeNames).flat();
	const targetNodes: ITreeNode[] = [];
	let allFlagsSet = true;
	for (const name of selectedNodeNames) {
		const candidate = candidates.find((c) => c.name === name);
		if (!candidate) continue;
		const interactionData = candidate.node.data.find(
			(data): data is InteractionData =>
				data instanceof InteractionData &&
				data.restrictedManagers.includes(componentId),
		);
		if (!interactionData) continue;
		if (targetNodes.includes(candidate.node)) continue;
		targetNodes.push(candidate.node);
		// the viewer sets the select state on the first select-capable
		// interaction data that is unrestricted or restricted to this manager
		const stateData = candidate.node.data.find(
			(data): data is InteractionData =>
				data instanceof InteractionData &&
				data.interactionTypes?.select === true &&
				(data.restrictedManagers.length === 0 ||
					data.restrictedManagers.includes(componentId)),
		);
		if (!stateData?.interactionStates.select) allFlagsSet = false;
	}

	// the manager already has exactly this selection in this order: the order
	// is the pick order of a multi selection, which the next click builds on.
	if (
		allFlagsSet &&
		currentSelection &&
		currentSelection.length === targetNodes.length &&
		targetNodes.every((node, index) => currentSelection[index] === node)
	)
		return;

	// deselect the nodes selected by this manager
	if (selectManager instanceof SelectManager) selectManager.deselect();
	else selectManager.deselectAll();

	for (const node of targetNodes)
		selectManager.select({distance: 1, point: vec3.create(), node});
};
