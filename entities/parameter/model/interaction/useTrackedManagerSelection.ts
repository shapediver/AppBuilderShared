import {
	InteractionEventResponseMapping,
	MultiSelectManager,
	SelectManager,
} from "@shapediver/viewer.features.interaction";
import {
	addListener,
	EVENTTYPE_INTERACTION,
	IEvent,
	ITreeNode,
	removeListener,
} from "@shapediver/viewer.session";
import {useCallback, useEffect, useRef} from "react";

/**
 * Track the nodes each select manager instance currently has selected, based on
 * the SELECT_ON / SELECT_OFF / MULTI_SELECT_ON / MULTI_SELECT_OFF events of the
 * managers with the id `componentId`.
 *
 * @param componentId The id of the managers to track.
 * @returns A stable getter returning the nodes the given manager has selected,
 * or undefined if nothing is known about it.
 */
export function useTrackedManagerSelection(componentId: string) {
	const trackedRef = useRef(new WeakMap<object, ITreeNode[]>());

	useEffect(() => {
		const tracked = trackedRef.current;
		const track = (manager: {id: string}, nodes: ITreeNode[]) => {
			if (manager.id === componentId) tracked.set(manager, nodes);
		};
		const tokens = [
			addListener(EVENTTYPE_INTERACTION.SELECT_ON, (event: IEvent) => {
				const e =
					event as InteractionEventResponseMapping[EVENTTYPE_INTERACTION.SELECT_ON];
				track(e.manager, [e.node]);
			}),
			addListener(EVENTTYPE_INTERACTION.SELECT_OFF, (event: IEvent) => {
				const e =
					event as InteractionEventResponseMapping[EVENTTYPE_INTERACTION.SELECT_OFF];
				track(e.manager, []);
			}),
			addListener(
				EVENTTYPE_INTERACTION.MULTI_SELECT_ON,
				(event: IEvent) => {
					const e =
						event as InteractionEventResponseMapping[EVENTTYPE_INTERACTION.MULTI_SELECT_ON];
					track(e.manager, [...e.nodes]);
				},
			),
			addListener(
				EVENTTYPE_INTERACTION.MULTI_SELECT_OFF,
				(event: IEvent) => {
					const e =
						event as InteractionEventResponseMapping[EVENTTYPE_INTERACTION.MULTI_SELECT_OFF];
					track(e.manager, [...e.nodes]);
				},
			),
		];
		return () => tokens.forEach((token) => removeListener(token));
	}, [componentId]);

	return useCallback(
		(manager?: SelectManager | MultiSelectManager) =>
			manager ? trackedRef.current.get(manager) : undefined,
		[],
	);
}
