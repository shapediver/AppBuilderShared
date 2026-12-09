import {mergeTransformationEvent} from "@AppBuilderLib/entities/parameter/lib/transformedNodes";
import {EventResponseMapping} from "@shapediver/viewer.features.transformation-tools";
import {
	addListener,
	EVENTTYPE_TRANSFORMATION_TOOLS,
	removeListener,
} from "@shapediver/viewer.session";
import {type MutableRefObject, useEffect, useRef, useState} from "react";

// #region Functions (1)

/**
 * Hook allowing to create the rectangle transform events.
 * In this event handler, the transformed nodes are updated.
 *
 * @param selectedNodes The selected nodes.
 * @param componentId The ID of the component.
 * @param nodeNamesRef Scene node ids of the rectangle transform, mapped to their interaction names.
 * @param initialTransformedNodeNames The initial transformed node names (used to initialize the selection state).
 * 					Note that this initial state is not checked against the filter pattern.
 */
export function useRectangleTransformEvents(
	selectedNodeNames: string[],
	componentId: string,
	nodeNamesRef: MutableRefObject<Map<string, string>>,
	initialTransformedNodeNames?: {name: string; transformation: number[]}[],
): {
	/**
	 * The transformed nodes.
	 */
	transformedNodeNames: {
		name: string;
		transformation: number[];
		localTransformations?: number[];
	}[];
	/**
	 * Set the transformed nodes.
	 *
	 * @param nodes
	 * @returns
	 */
	setTransformedNodeNames: (
		nodes: {
			name: string;
			transformation: number[];
			localTransformations?: number[];
		}[],
	) => void;
	/**
	 * Whether a gesture started on the rectangle transform (a press on its
	 * handles or objects) since the flag was last reset. A matrix change
	 * without a gesture is not a move of the user: a rectangle transform
	 * created again on updated nodes may report a matrix off the identity by
	 * rounding errors (SS-10747). The owner resets the flag once it sent the
	 * move.
	 */
	gestureStartedRef: MutableRefObject<boolean>;
} {
	// state for the transformed node names
	const [transformedNodeNames, setTransformedNodeNames] = useState<
		{
			name: string;
			transformation: number[];
			localTransformations?: number[];
		}[]
	>(initialTransformedNodeNames ?? []);
	// create a reference to the transformed node names
	const transformedNodeNamesRef = useRef(transformedNodeNames);

	// update the reference when the state changes
	useEffect(() => {
		transformedNodeNamesRef.current = transformedNodeNames;
	}, [transformedNodeNames]);

	// register an event handler and listen for output updates
	useEffect(() => {
		const token = addListener(
			EVENTTYPE_TRANSFORMATION_TOOLS.MATRIX_CHANGED,
			(e) => {
				const rectangleTransformEvent =
					e as EventResponseMapping[EVENTTYPE_TRANSFORMATION_TOOLS.MATRIX_CHANGED];

				// We only want to listen to rectangle transform events, so we check the type of the event.
				if (rectangleTransformEvent.type !== "rectangleTransform")
					return;

				// We ignore the event if it's not based on the component ID.
				if (rectangleTransformEvent.id !== componentId) return;

				setTransformedNodeNames(
					mergeTransformationEvent(
						transformedNodeNamesRef.current,
						rectangleTransformEvent,
						nodeNamesRef.current,
						selectedNodeNames,
					),
				);
			},
		);

		/**
		 * Remove the event listeners when the component is unmounted.
		 */
		return () => {
			removeListener(token);
		};
	}, [selectedNodeNames, componentId, nodeNamesRef]);

	const gestureStartedRef = useRef(false);
	useEffect(() => {
		const token = addListener(
			EVENTTYPE_TRANSFORMATION_TOOLS.GESTURE_START,
			(e) => {
				const gestureEvent =
					e as EventResponseMapping[EVENTTYPE_TRANSFORMATION_TOOLS.GESTURE_START];
				// a gesture on the preview promotes it to this rectangle
				// transform (see useRectangleTransformPreview)
				if (
					gestureEvent.type === "rectangleTransform" &&
					(gestureEvent.id === componentId ||
						gestureEvent.id === `${componentId}-preview`)
				)
					gestureStartedRef.current = true;
			},
		);
		return () => {
			removeListener(token);
		};
	}, [componentId]);

	return {
		transformedNodeNames,
		setTransformedNodeNames,
		gestureStartedRef,
	};
}

// #endregion Functions (1)
