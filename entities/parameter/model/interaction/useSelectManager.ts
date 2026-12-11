import {
	isSameInteractionEffect,
	parseInteractionEffect,
} from "@AppBuilderLib/shared/lib/interactionEffects";
import {
	IInteractionEffect,
	InteractionEngine,
	MultiSelectManager,
	SelectManager,
} from "@shapediver/viewer.features.interaction";
import {
	GeometryData,
	ITreeNode,
	MaterialStandardData,
} from "@shapediver/viewer.session";
import type {ISelectionParameterProps} from "@shapediver/viewer.shared.types";
import {IPulseEffectDefinition} from "@shapediver/viewer.viewport";
import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {selectionAllowsSelect} from "./selectionAllowsSelect";
import {useInteractionEngine} from "./useInteractionEngine";

// #region Functions (1)

// create an object to store the hover managers for each component that is assigned to a viewport
const selectManagers: {
	[key: string]: {
		[key: string]: {
			selectManager: SelectManager | MultiSelectManager;
			selectMultiple: boolean;
			token: string;
		};
	};
} = {};

type AppliedAvailableEffect = {
	token: string;
	geometries: GeometryData[];
};

const gatherGeometryData = (node: ITreeNode): GeometryData[] => {
	const geometries: GeometryData[] = [];
	node.traverseData((data) => {
		if (data instanceof GeometryData) geometries.push(data);
	});
	return geometries;
};

const geometriesChanged = (
	previous: GeometryData[],
	current: GeometryData[],
): boolean =>
	previous.length !== current.length ||
	previous.some((geometry, index) => geometry !== current[index]);

/**
 * Clean up the select manager for the given viewportId and componentId.
 * We also deselect all selected nodes.
 *
 * @param viewportId - The ID of the viewport.
 * @param componentId - The ID of the component.
 * @param interactionEngine - The interaction engine instance.
 */
const cleanUpSelectManager = (
	viewportId: string,
	componentId: string,
	appliedEffects?: Map<ITreeNode, AppliedAvailableEffect>,
	interactionEngine?: InteractionEngine,
) => {
	if (selectManagers[viewportId][componentId]) {
		if (interactionEngine && interactionEngine.closed === false) {
			if (
				selectManagers[viewportId][componentId].selectManager instanceof
				SelectManager
			) {
				(
					selectManagers[viewportId][componentId]
						.selectManager as SelectManager
				).deselect();
			} else if (
				selectManagers[viewportId][componentId].selectManager instanceof
				MultiSelectManager
			) {
				(
					selectManagers[viewportId][componentId]
						.selectManager as MultiSelectManager
				).deselectAll();
			}

			if (appliedEffects) {
				appliedEffects.forEach(({token}, node) => {
					selectManagers[viewportId][
						componentId
					].selectManager!.interactionEffectUtils.removeInteractionEffect(
						node,
						token,
					);
				});
			}
			interactionEngine.removeInteractionManager(
				selectManagers[viewportId][componentId].token,
			);
		}
		delete selectManagers[viewportId][componentId];
	}
};

/**
 * Hook providing select managers for viewports.
 * Use the useNodeInteractionData hook to add interaction data to nodes of the
 * scene tree and make them selectable.
 *
 * @param viewportId The ID of the viewport.
 * @param componentId The ID of the component.
 * @param settings The settings for the select manager. If the settings are not provided, the select manager will not be created.
 */
export function useSelectManager(
	viewportId: string,
	componentId: string,
	settings?: Pick<
		ISelectionParameterProps,
		| "minimumSelection"
		| "maximumSelection"
		| "selectionColor"
		| "availableColor"
		| "deselectOnEmpty"
		| "occludeBySceneGeometry"
	>,
): {
	/**
	 * The select manager that was created for the viewport.
	 * Depending on the settings, this can be a select manager or a multi select manager.
	 */
	selectManager?: SelectManager | MultiSelectManager;
	/**
	 * Set the available nodes for the select manager.
	 * These nodes will be highlighted with the available color.
	 *
	 * @param nodes - The nodes to be set as available.
	 */
	setAvailableNodes(nodes: ITreeNode[] | undefined): void;
	/**
	 * Synchronously remove the available interaction effect from the given nodes.
	 * Call this while the nodes are still live (before they are replaced after a
	 * computation update) so that the post-processing reference count is properly
	 * decremented.
	 */
	removeAvailableEffectsForNodes(nodes: ITreeNode[]): void;
	/**
	 * Synchronously apply the available interaction effect to the given nodes
	 * (idempotent). Call this for the new candidate nodes of an output update
	 * before the scene shows them; the state-driven sync keeps them.
	 */
	applyAvailableEffectsForNodes(nodes: ITreeNode[]): void;
	/** Current candidates supplied to the manager. */
	availableNodes: ITreeNode[] | undefined;
} {
	// call the interaction engine hook
	const {interactionEngine} = useInteractionEngine(viewportId, componentId);

	// create an empty object for the select managers of the viewport
	if (!selectManagers[viewportId]) {
		selectManagers[viewportId] = {};
	}

	// define a state for the select manager
	const [selectManager, setSelectManager] = useState<
		SelectManager | MultiSelectManager | undefined
	>(undefined);

	const [availableNodes, setAvailableNodes] = useState<
		ITreeNode[] | undefined
	>(undefined);

	const [selectionEffect, setSelectionEffect] = useState<
		IInteractionEffect | undefined
	>();

	const [availableEffect, setAvailableEffect] = useState<
		IInteractionEffect | undefined
	>();
	// Tracks the currently applied available effects so we can diff incrementally
	// instead of removing all effects and re-adding them whenever availableNodes changes.
	// This prevents the brief flash where all outlines disappear then reappear.
	const appliedAvailableEffectsRef = useRef<
		Map<ITreeNode, AppliedAvailableEffect>
	>(new Map());
	const prevAvailableManagerRef = useRef<
		SelectManager | MultiSelectManager | undefined
	>(undefined);
	const prevAvailableEffectRef = useRef<IInteractionEffect | undefined>(
		undefined,
	);

	useEffect(() => {
		let cancelled = false;
		const effect = parseInteractionEffect(settings?.selectionColor);

		effect.then((e) => {
			if (cancelled) return;
			if (e) {
				if (e instanceof Promise) {
					e.then((resolved) => {
						if (cancelled) return;
						const newEffect = resolved as MaterialStandardData;
						setSelectionEffect((prev) =>
							JSON.stringify(prev) === JSON.stringify(newEffect)
								? prev
								: newEffect,
						);
					});
				} else {
					const newEffect = e as IInteractionEffect;
					setSelectionEffect((prev) =>
						isSameInteractionEffect(prev, newEffect)
							? prev
							: newEffect,
					);
				}
			} else if (
				settings !== undefined &&
				settings.selectionColor !== null
			) {
				const defaultBlue: IInteractionEffect = {
					type: "pulse",
					color: "#0d44f0",
					intensity: 1,
					pulseSpeed: 0.75,
				} as IPulseEffectDefinition;

				setSelectionEffect((prev) =>
					JSON.stringify(prev) === JSON.stringify(defaultBlue)
						? prev
						: defaultBlue,
				);
			} else {
				setSelectionEffect(undefined);
			}
		});

		return () => {
			cancelled = true;
		};
	}, [settings?.selectionColor, settings !== undefined]);

	useEffect(() => {
		let cancelled = false;
		const effect = parseInteractionEffect(settings?.availableColor);

		effect.then((e) => {
			if (cancelled) return;
			if (e) {
				if (e instanceof MaterialStandardData) {
					setAvailableEffect((prev) => (prev === e ? prev : e));
				} else {
					const newEffect = e as IInteractionEffect;
					setAvailableEffect((prev) =>
						isSameInteractionEffect(prev, newEffect)
							? prev
							: newEffect,
					);
				}
			} else if (
				settings !== undefined &&
				settings.availableColor !== null
			) {
				const defaultWhite: IInteractionEffect = {
					type: "pulse",
					color: "#ffffff",
					intensity: 0.25,
					pulseSpeed: 0.75,
				} as IPulseEffectDefinition;
				setAvailableEffect((prev) =>
					JSON.stringify(prev) === JSON.stringify(defaultWhite)
						? prev
						: defaultWhite,
				);
			} else {
				setAvailableEffect(undefined);
			}
		});

		return () => {
			cancelled = true;
		};
	}, [settings?.availableColor, settings !== undefined]);

	// Whenever available nodes, the available effect, or the select manager change,
	// incrementally update which nodes have the available effect applied.
	// Using a diff (add/remove only what changed) prevents the brief flash that
	// would occur if we removed all effects and re-applied them on every update.
	useEffect(() => {
		const prevManager = prevAvailableManagerRef.current;
		const prevEffect = prevAvailableEffectRef.current;
		const appliedMap = appliedAvailableEffectsRef.current;

		const managerChanged = prevManager !== selectManager;
		const effectChanged = prevEffect !== availableEffect;

		// When the manager or effect instance changes, clear all previously applied
		// effects using the old manager/effect before proceeding.
		if ((prevManager && managerChanged) || (prevEffect && effectChanged)) {
			if (prevManager) {
				appliedMap.forEach(({token}, node) => {
					prevManager.interactionEffectUtils.removeInteractionEffect(
						node,
						token,
					);
				});
			}
			appliedMap.clear();
		}

		prevAvailableManagerRef.current = selectManager;
		prevAvailableEffectRef.current = availableEffect;

		if (!availableEffect || !selectManager) return;

		const newNodeSet = new Set(availableNodes ?? []);

		// Remove effect from nodes that are no longer available
		Array.from(appliedMap.entries()).forEach(([node, appliedEffect]) => {
			if (!newNodeSet.has(node)) {
				selectManager.interactionEffectUtils.removeInteractionEffect(
					node,
					appliedEffect.token,
				);
				appliedMap.delete(node);
			}
		});

		// Apply the effect to new candidates. Output updates can retain the
		// ITreeNode while replacing its GeometryData, so refresh the effect when
		// those underlying data objects change as well.
		Array.from(newNodeSet).forEach((node) => {
			const geometries = gatherGeometryData(node);
			const previous = appliedMap.get(node);
			if (previous && !geometriesChanged(previous.geometries, geometries))
				return;
			if (previous) {
				selectManager.interactionEffectUtils.removeInteractionEffect(
					node,
					previous.token,
				);
			}
			const token =
				selectManager.interactionEffectUtils.applyInteractionEffect(
					node,
					availableEffect,
				);
			appliedMap.set(node, {token, geometries});
		});
	}, [availableEffect, availableNodes, selectManager]);

	// A ref to the current select manager so the removeAvailableEffectsForNodes
	// callback stays stable (no React deps) while always using the latest manager.
	const selectManagerCurrentRef = useRef<
		SelectManager | MultiSelectManager | undefined
	>(undefined);
	useEffect(() => {
		selectManagerCurrentRef.current = selectManager;
	}, [selectManager]);

	// Stable callback (no deps — uses only refs) that removes the available interaction
	// effect from specific nodes synchronously. This must be called while the nodes
	// are still live in the viewer scene, before they are replaced after computation.
	const removeAvailableEffectsForNodes = useCallback((nodes: ITreeNode[]) => {
		const mgr = selectManagerCurrentRef.current;
		const appliedMap = appliedAvailableEffectsRef.current;
		if (!mgr) return;
		nodes.forEach((node) => {
			const appliedEffect = appliedMap.get(node);
			if (appliedEffect !== undefined) {
				mgr.interactionEffectUtils.removeInteractionEffect(
					node,
					appliedEffect.token,
				);
				appliedMap.delete(node);
			}
		});
	}, []);

	// Stable callback (refs only) that applies the available interaction effect
	// to nodes synchronously, e.g. to the new candidates of an output update
	// before the scene shows them. The sync effect above finds them applied.
	const applyAvailableEffectsForNodes = useCallback((nodes: ITreeNode[]) => {
		const mgr = selectManagerCurrentRef.current;
		const effect = prevAvailableEffectRef.current;
		const appliedMap = appliedAvailableEffectsRef.current;
		if (!mgr || !effect) return;
		nodes.forEach((node) => {
			if (appliedMap.has(node)) return;
			const token = mgr.interactionEffectUtils.applyInteractionEffect(
				node,
				effect,
			);
			appliedMap.set(node, {token, geometries: gatherGeometryData(node)});
		});
	}, []);

	// Hoist selectMultiple so it can be used as a stable dep instead of the full settings object.
	const selectMultiple = useMemo(() => {
		if (!settings) return false;
		return (
			settings.minimumSelection !== undefined &&
			settings.maximumSelection !== undefined &&
			settings.minimumSelection <= settings.maximumSelection &&
			settings.maximumSelection > 1
		);
	}, [settings?.minimumSelection, settings?.maximumSelection]);

	// A maximum below 1 is hover-only: no select manager. Omitted means 1.
	const allowsSelect = selectionAllowsSelect(settings?.maximumSelection);

	const settingsDefined = settings !== undefined;
	const deselectOnEmpty = settings?.deselectOnEmpty ?? false;
	const occludeBySceneGeometry = settings?.occludeBySceneGeometry;

	useEffect(() => {
		if (settings) {
			if (!allowsSelect) {
				if (selectManagers[viewportId][componentId]) {
					cleanUpSelectManager(
						viewportId,
						componentId,
						appliedAvailableEffectsRef.current,
						interactionEngine,
					);
				}
				setSelectManager(undefined);
			} else {
				if (
					selectManagers[viewportId][componentId] &&
					selectManagers[viewportId][componentId].selectMultiple !==
						selectMultiple
				) {
					cleanUpSelectManager(
						viewportId,
						componentId,
						appliedAvailableEffectsRef.current,
						interactionEngine,
					);
				}

				if (
					!selectManagers[viewportId][componentId] &&
					interactionEngine &&
					interactionEngine.closed === false
				) {
					if (selectMultiple) {
						const selectManager = new MultiSelectManager(
							componentId,
							selectionEffect,
							settings.minimumSelection!,
							settings.maximumSelection!,
						);
						selectManager.deselectOnEmpty = deselectOnEmpty;
						if (occludeBySceneGeometry !== undefined)
							selectManager.occludeBySceneGeometry =
								occludeBySceneGeometry;

						const token =
							interactionEngine.addInteractionManager(
								selectManager,
							);
						selectManagers[viewportId][componentId] = {
							selectManager,
							token,
							selectMultiple,
						};
						setSelectManager(selectManager);
					} else {
						const selectManager = new SelectManager(
							componentId,
							selectionEffect,
						);
						selectManager.deselectOnEmpty = deselectOnEmpty;
						if (occludeBySceneGeometry !== undefined)
							selectManager.occludeBySceneGeometry =
								occludeBySceneGeometry;

						const token =
							interactionEngine.addInteractionManager(
								selectManager,
							);
						selectManagers[viewportId][componentId] = {
							selectManager,
							token,
							selectMultiple,
						};
						setSelectManager(selectManager);
					}
				}

				if (!selectManagers[viewportId][componentId]) {
					setSelectManager(undefined);
				}
			}
		}

		return () => {
			if (selectManagers[viewportId][componentId]) {
				cleanUpSelectManager(
					viewportId,
					componentId,
					appliedAvailableEffectsRef.current,
					interactionEngine,
				);
				appliedAvailableEffectsRef.current.clear();
				prevAvailableManagerRef.current = undefined;
				prevAvailableEffectRef.current = undefined;
				setSelectManager(undefined);
			}
		};
	}, [
		interactionEngine,
		settingsDefined,
		allowsSelect,
		selectMultiple,
		deselectOnEmpty,
		selectionEffect,
		occludeBySceneGeometry,
	]);

	return {
		selectManager,
		setAvailableNodes,
		removeAvailableEffectsForNodes,
		applyAvailableEffectsForNodes,
		availableNodes,
	};
}

// #endregion Functions (1)
