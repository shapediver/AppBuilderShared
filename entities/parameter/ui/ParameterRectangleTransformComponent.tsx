import {
	defaultPropsParameterWrapper,
	PropsParameter,
	PropsParameterWrapper,
} from "@AppBuilderLib/entities/parameter/config/propsParameter";
import {resolveAutomaticSceneUpdate} from "@AppBuilderLib/entities/parameter/lib/automaticSceneUpdate";
import {combinedSelectionNameFilter} from "@AppBuilderLib/entities/parameter/lib/combinedSelectionNameFilter";
import {SentValues} from "@AppBuilderLib/entities/parameter/lib/sentValues";
import {
	hasLocalTransformationDelta,
	hasSelectedLocalTransformationDelta,
} from "@AppBuilderLib/entities/parameter/lib/transformedNodes";
import {useInteractionOwnership} from "@AppBuilderLib/entities/parameter/model/interaction/useInteractionOwnership";
import {useAutomaticSceneUpdatePointerHold} from "@AppBuilderLib/entities/parameter/model/useAutomaticSceneUpdatePointerHold";
import {useParameterComponentCommons} from "@AppBuilderLib/entities/parameter/model/useParameterComponentCommons";
import ParameterLabelComponent from "@AppBuilderLib/entities/parameter/ui/ParameterLabelComponent";
import ParameterWrapperComponent from "@AppBuilderLib/entities/parameter/ui/ParameterWrapperComponent";
import {useViewportId} from "@AppBuilderLib/entities/viewport/model/useViewportId";
import {
	createToolbarCheckboxItem,
	createToolbarCommand,
} from "@AppBuilderLib/features/appbuilder/model/createToolbarItems";
import {AppBuilderLabeledActionIcon} from "@AppBuilderLib/features/appbuilder/ui/AppBuilderToolbarIconButton";
import {useNotificationStore} from "@AppBuilderLib/features/notifications/model/useNotificationStore";
import {Logger} from "@AppBuilderLib/shared/lib/logger";
import Icon from "@AppBuilderLib/shared/ui/icon/Icon";
import TextWeighted from "@AppBuilderLib/shared/ui/text/TextWeighted";
import {
	Box,
	Button,
	Flex,
	Group,
	Loader,
	Stack,
	Text,
	useProps,
} from "@mantine/core";
import {IInteractionEffect} from "@shapediver/viewer.features.interaction";
import {
	IRectangleTransformParameterProps,
	RectangleTransformParameterValue,
	validateRectangleTransformParameterSettings,
} from "@shapediver/viewer.session";
import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {resolveParameterInteractionButtonTheme} from "../config/theme/parameterInteractionButtonTheme";
import type {ParameterRectangleTransformComponentStyleProps as StyleProps} from "../config/theme/parameterRectangleTransformComponentTheme";
import {resolveInteractionPresentation} from "../model/interaction/resolveInteractionPresentation";
import {useInteractionEnginePause} from "../model/interaction/useInteractionEngine";
import {useInteractionRequestLifecycle} from "../model/interaction/useInteractionRequestLifecycle";
import {useInteractionToolbarContribution} from "../model/interaction/useInteractionToolbarContribution";
import {useRectangleTransform} from "../model/interaction/useRectangleTransform";
import {useSelectionActionTarget} from "../model/interaction/useSelectionActionTarget";
import classes from "./ParameterInteractionComponent.module.css";
import ParameterResetRow from "./ParameterResetRow";

type TransformedNode = {
	name: string;
	transformation: number[];
	localTransformations?: number[];
};

/**
 * Parse the value of a rectangle transform parameter and extract the transformed node names.
 * @param value
 * @returns
 */
const parseTransformation = (value?: string): TransformedNode[] => {
	if (!value) return [];
	try {
		const parsed: {
			names: string[];
			transformations: number[][];
		} = JSON.parse(value);

		return parsed.names.map((name, i) => ({
			name,
			transformation: parsed.transformations[i],
		}));
		// eslint-disable-next-line @typescript-eslint/no-unused-vars
	} catch (e) {
		return [];
	}
};

const defaultStyleProps: StyleProps = {
	selectionColor: {
		type: "pulse",
		color: "#0d44f0",
		intensity: 1,
		pulseSpeed: 0.75,
	} as IInteractionEffect,
	availableColor: {
		type: "pulse",
		color: "#ffffff",
		intensity: 0.25,
		pulseSpeed: 0.75,
	} as IInteractionEffect,
	hoverColor: {
		type: "pulse",
		color: "#ffffff",
		intensity: 0.75,
		pulseSpeed: 1.75,
	} as IInteractionEffect,
};

/**
 * Functional component that creates a rectangle transform component for a rectangle transform parameter.
 *
 * @returns
 */
export default function ParameterRectangleTransformComponent(
	props: PropsParameter &
		Partial<PropsParameterWrapper> &
		Partial<IRectangleTransformParameterProps> &
		Partial<StyleProps>,
) {
	const {
		actions,
		definition,
		handleChange,
		setOnCancelCallback,
		onCancel,
		disabled,
		showReset,
		resetToDefault,
		value,
		state,
		sessionDependencies,
		executing,
		busy,
		cancelPendingChange,
	} = useParameterComponentCommons<string>(props);

	const {namespace} = props;

	const {
		selectionColor,
		availableColor,
		hoverColor,
		confirmButton: confirmButtonTheme,
		cancelButton: cancelButtonTheme,
		clearButton: clearButtonTheme,
	} = useProps(
		"ParameterRectangleTransformComponent",
		defaultStyleProps,
		props,
	);

	const {wrapperComponent, wrapperProps} = useProps(
		"ParameterRectangleTransformComponent",
		defaultPropsParameterWrapper,
		props,
	);

	// get the notification store
	const notifications = useNotificationStore();

	// settings validation
	const rectangleTransformProps = useMemo(() => {
		const result = validateRectangleTransformParameterSettings(
			definition.settings,
		);
		if (result.success) {
			const props = result.data
				.props as IRectangleTransformParameterProps;
			// null means "no effect" and must not be replaced by the default
			if (props.selectionColor === undefined)
				props.selectionColor = selectionColor;
			if (props.availableColor === undefined)
				props.availableColor = availableColor;
			if (props.hoverColor === undefined) props.hoverColor = hoverColor;
			return props;
		} else {
			notifications.error({
				title: "Invalid Parameter Settings",
				message: `Invalid settings for Rectangle Transform parameter "${definition.name}", see console for details.`,
			});
			Logger.warn(
				`Invalid settings for Rectangle Transform parameter (id: "${definition.id}", name: "${definition.name}"): ${result.error}`,
			);
			return {
				selectionColor,
				availableColor,
				hoverColor,
			} as IRectangleTransformParameterProps;
		}
	}, [definition.settings, selectionColor, availableColor, hoverColor]);

	// state for the rectangle transform application
	const alwaysActive = rectangleTransformProps.activeMode === "alwaysActive";
	const {
		enabled: automaticSceneUpdate,
		timeout: automaticSceneUpdateTimeout,
	} = resolveAutomaticSceneUpdate(rectangleTransformProps, alwaysActive);
	const rectanglePresentation = resolveInteractionPresentation(
		rectangleTransformProps.presentation,
		alwaysActive,
	);
	const [rectangleTransformActive, setRectangleTransformActive] =
		useState(false);
	// suspended while another interaction runs in the viewport: no hover, no
	// preview, no selection and no gizmo until it ends (the selection is kept)
	const [rectangleTransformSuspended, setRectangleTransformSuspended] =
		useState(false);
	// store the last confirmed value in a state to reset the transformation
	const [lastConfirmedValue, setLastConfirmedValue] = useState<
		TransformedNode[]
	>([]);
	// store the parsed commit value in a state to react to changes
	const [parsedCommitValue, setParsedCommitValue] = useState<
		TransformedNode[]
	>([]);
	const {viewportId} = useViewportId();
	// a new move pauses the countdown of earlier automatic updates
	useAutomaticSceneUpdatePointerHold(viewportId, automaticSceneUpdate);
	// editing is paused during a computation, like the other parameters: the
	// selection of the nodes to transform too (the gizmo pauses itself)
	useInteractionEnginePause(viewportId, busy);
	const interactionOwnerKey = `${namespace}-${definition.id}-${viewportId}`;

	// get the transformed nodes and the selected nodes
	const {
		candidateNodes,
		transformedNodeNames,
		setTransformedNodeNames,
		selectedNodeNames,
		setSelectedNodeNames,
		restoreTransformedNodeNames,
		closeTransform,
		keptMinimumSelection,
		userMoveRef,
	} = useRectangleTransform(
		sessionDependencies,
		viewportId,
		rectangleTransformProps,
		rectangleTransformActive && !rectangleTransformSuspended,
		parseTransformation(value),
		true,
		executing,
		// editing is paused during a computation, like the other parameters
		busy,
	);

	const rtLabel =
		rectangleTransformProps.prompt?.inactiveTitle ??
		"Start rectangle transform";
	const confirmButton = resolveParameterInteractionButtonTheme(
		confirmButtonTheme,
		{label: "Confirm", icon: "tabler:check"},
	);
	const cancelButton = resolveParameterInteractionButtonTheme(
		cancelButtonTheme,
		{label: "Cancel", icon: "tabler:x"},
	);
	const clearButton = resolveParameterInteractionButtonTheme(
		clearButtonTheme,
		{label: "Clear", icon: "tabler:circle-off"},
	);

	const automaticallyActivated =
		alwaysActive || rectangleTransformProps.activeMode === "activeOnStart";
	const {ownershipBlocked, tryAcquireClaim} = useInteractionOwnership({
		viewportId,
		ownerKey: interactionOwnerKey,
		ownerLabel: rtLabel,
		type: "rectangleTransform",
		// Persistent transforms can be suspended by a user-requested interaction,
		// just like persistent selection parameters.
		alwaysActive: false,
		automaticallyActivated,
		candidateNodes,
		active: rectangleTransformActive,
	});
	// Used only when a selection action names this parameter.
	useSelectionActionTarget({
		ownerKey: interactionOwnerKey,
		candidateNodes,
		selectedNodeNames,
		// the same default as the selection of the rectangle transform
		maximumSelection: rectangleTransformProps.maximumSelection ?? 1,
		// a click refuses a deselect below this (0 unless the parameter is exclusive)
		minimumSelection: keptMinimumSelection,
		nameFilter: combinedSelectionNameFilter(
			rectangleTransformProps.nameFilter,
			rectangleTransformProps.objects,
		),
		setSelectedNames: setSelectedNodeNames,
		parameter: {
			namespace,
			id: definition.id,
			name: definition.name,
		},
		// a user cannot select either: an exclusive selection would clear the
		// rectangle of the owner without showing one
		enabled: !ownershipBlocked,
	});
	const rectangleTransformRegistered =
		rectangleTransformActive && !ownershipBlocked;
	const effectiveRectangleActive =
		rectangleTransformRegistered && !rectangleTransformSuspended;
	useEffect(() => {
		if (ownershipBlocked) {
			setRectangleTransformSuspended(false);
			setRectangleTransformActive(false);
		} else if (automaticallyActivated) setRectangleTransformActive(true);
	}, [automaticallyActivated, ownershipBlocked]);

	const transformedNodeNamesRef = useRef(transformedNodeNames);
	useEffect(() => {
		transformedNodeNamesRef.current = transformedNodeNames;
	}, [transformedNodeNames]);
	const restartPersistentTransform = useCallback(() => {
		setRectangleTransformActive(false);
		window.requestAnimationFrame(() => {
			if (tryAcquireClaim(true)) setRectangleTransformActive(true);
		});
	}, [tryAcquireClaim]);

	// The values sent by this component (Confirm or an automatic scene update):
	// a commit of one of them confirms the transformation shown in the scene.
	const sentValuesRef = useRef(new SentValues());
	// The restore of an own confirmation, deferred to the end of its execution.
	const pendingRestoreRef = useRef<
		{parsed: TransformedNode[]; previous: TransformedNode[]} | undefined
	>(undefined);

	// Apply a committed transformation to the scene: the transformations the
	// tool applied to the nodes are replaced by the committed ones. Nothing
	// changes when the nodes were replaced by an output update meanwhile (the
	// executed transformation is part of the model output then). Otherwise the
	// gizmo is stale, it is closed and restarted if always active.
	const applyCommittedTransformation = useCallback(
		(parsed: TransformedNode[], previous: TransformedNode[]) => {
			const changed = restoreTransformedNodeNames(
				structuredClone(parsed),
				structuredClone(previous),
			);
			if (!changed) return;
			closeTransform();
			if (alwaysActive) restartPersistentTransform();
		},
		[
			alwaysActive,
			closeTransform,
			restartPersistentTransform,
			restoreTransformedNodeNames,
		],
	);

	// React to commits of the parameter and reset the last confirmed value.
	// An own confirmation is shown in the scene already: the transformations
	// applied by the tool are kept until the execution replaced the nodes, which
	// avoids a jump back to the previous placement while the request runs. Any
	// other commit (a reset value after the execution, a cleared value, undo, a
	// model state) is applied to the scene right away.
	const commitEffectMountedRef = useRef(false);
	useEffect(() => {
		const parsed = parseTransformation(state.commitValue);
		// an own commit of an older value may arrive while a newer value is
		// sent or scheduled (the user kept moving during the request)
		const {own: ownCommit, newerPending} = sentValuesRef.current.takeCommit(
			state.commitValue,
		);
		// A transformation still waiting for its automatic scene update was
		// made on the scene before a foreign commit (reset value, Clear, undo,
		// model state), it is dropped. The commit of an own update keeps a
		// newer scheduled value, and the mount keeps a value scheduled before
		// the component was unmounted.
		if (
			automaticSceneUpdate &&
			!ownCommit &&
			commitEffectMountedRef.current
		) {
			cancelPendingChange();
			userMoveRef.current = false;
		}
		commitEffectMountedRef.current = true;
		setParsedCommitValue(structuredClone(parsed));
		// the scene shows the newer transformation: the local state is kept
		// until that value commits
		if (newerPending) {
			pendingRestoreRef.current = undefined;
			return;
		}
		setLastConfirmedValue(structuredClone(parsed));
		setTransformedNodeNames(structuredClone(parsed));
		const previous = structuredClone(transformedNodeNamesRef.current);
		if (ownCommit) {
			// a custom parameter commits once its execution ended, a session
			// parameter before: the restore waits for a running execution
			if (executing) {
				pendingRestoreRef.current = {parsed, previous};
				return;
			}
		}
		pendingRestoreRef.current = undefined;
		applyCommittedTransformation(parsed, previous);
	}, [state.commitValue, state.commitRevision]);

	useEffect(() => {
		if (executing || !pendingRestoreRef.current) return;
		const {parsed, previous} = pendingRestoreRef.current;
		pendingRestoreRef.current = undefined;
		applyCommittedTransformation(parsed, previous);
	}, [executing]);

	// reset the transformed nodes when the definition changes
	useEffect(() => {
		const parsed = parseTransformation(definition.defval);
		if (
			JSON.stringify(parsed) !==
			JSON.stringify(transformedNodeNamesRef.current)
		) {
			setParsedCommitValue(structuredClone(parsed));
			setLastConfirmedValue(structuredClone(parsed));
			setTransformedNodeNames(structuredClone(parsed));
		}
	}, [JSON.stringify(definition)]);

	/**
	 * Callback function to change the value of the parameter.
	 * This function is called when the rectangle transform interaction is confirmed.
	 * It also ends the rectangle transform interaction process and resets the selected nodes.
	 */
	const changeValue = useCallback(
		(transformedNodeNames: TransformedNode[], timeout = 0) => {
			if (!alwaysActive) setRectangleTransformActive(false);
			const parameterValue: RectangleTransformParameterValue = {
				names: transformedNodeNames.map((node) => node.name),
				transformations: transformedNodeNames.map(
					(node) => node.transformation,
				),
			};

			// create a deep copy of the transformed node names
			setLastConfirmedValue(structuredClone(transformedNodeNames));
			// if the value is already the same, do not change it
			const serializedValue = JSON.stringify(parameterValue);
			// compare with the store: the local value keeps a cancelled pending change
			if (state.uiValue === serializedValue) {
				if (!alwaysActive) setSelectedNodeNames([]);
				return;
			}
			sentValuesRef.current.record(serializedValue);
			// sent together with the pending changes of the other parameters
			handleChange(serializedValue, timeout);
			if (!alwaysActive) setSelectedNodeNames([]);
		},
		[alwaysActive, automaticSceneUpdate, state.uiValue],
	);

	const restartAfterCancel = useCallback(() => {
		if (!alwaysActive) {
			setRectangleTransformActive(false);
			setSelectedNodeNames([]);
			return;
		}

		restartPersistentTransform();
	}, [alwaysActive, restartPersistentTransform]);

	/**
	 * Callback function to reset the transformed nodes.
	 * This function is called when the rectangle transform interaction is aborted by the user.
	 * The transformed nodes are reset to the last confirmed value.
	 * It also ends the rectangle transform.
	 */
	const resetTransformation = useCallback(() => {
		closeTransform();
		restoreTransformedNodeNames(
			structuredClone(lastConfirmedValue),
			structuredClone(transformedNodeNames),
		);
		restartAfterCancel();
	}, [
		closeTransform,
		lastConfirmedValue,
		restartAfterCancel,
		transformedNodeNames,
	]);

	// extend the onCancel callback to reset the transformed nodes.
	const _onCancelCallback = useCallback(() => {
		closeTransform();
		restoreTransformedNodeNames(
			structuredClone(parsedCommitValue),
			structuredClone(transformedNodeNames),
		);
		restartAfterCancel();
		setLastConfirmedValue(structuredClone(parsedCommitValue));
	}, [
		closeTransform,
		parsedCommitValue,
		restartAfterCancel,
		transformedNodeNames,
	]);

	useEffect(() => {
		setOnCancelCallback(() => _onCancelCallback);
	}, [_onCancelCallback]);

	// Automatic scene update (always active tools only): a moved handle of the
	// selected object sends the transformation like Confirm would, debounced
	// by the timeout. The identity matrix emitted when its gizmo is created
	// is not sent. A local matrix left on an object that is no longer
	// selected is a move already made, and must not be sent again when the
	// selected gizmo is created on the updated nodes.
	const hasLocalTransformation = hasLocalTransformationDelta(
		transformedNodeNames,
		parsedCommitValue,
	);
	const hasSelectedLocalTransformation = hasSelectedLocalTransformationDelta(
		transformedNodeNames,
		selectedNodeNames,
		parsedCommitValue,
	);
	// A move while a request is in flight is not sent: after our own request
	// the gizmo is recreated on the new nodes and the move is dropped; after
	// another parameter's execution the move is sent once it ends.
	const seenTransformedNodeNamesRef = useRef(transformedNodeNames);
	const movedWhileExecutingRef = useRef(false);
	useEffect(() => {
		const moved =
			seenTransformedNodeNamesRef.current !== transformedNodeNames;
		seenTransformedNodeNamesRef.current = transformedNodeNames;
		if (!automaticSceneUpdate || !effectiveRectangleActive) return;
		if (!hasSelectedLocalTransformation) {
			movedWhileExecutingRef.current = false;
			userMoveRef.current = false;
			return;
		}
		if (executing) {
			if (moved) movedWhileExecutingRef.current = true;
			return;
		}
		// the execution ended: only a move made during it is sent, a stale
		// local transformation of a gizmo about to be recreated is not
		if (!moved && !movedWhileExecutingRef.current) return;
		movedWhileExecutingRef.current = false;
		// Only a move of the user is sent: a gizmo created again on the updated
		// nodes may report a local matrix off the identity by more than the
		// tolerance (e.g. on text clipped at the edge of a face), and sending it
		// would recompute the model and create the gizmo again, endlessly. The
		// hook sets the flag when the matrix change ending a gesture moved a node; it is consumed here.
		if (!userMoveRef.current) return;
		userMoveRef.current = false;
		changeValue(transformedNodeNames, automaticSceneUpdateTimeout);
	}, [transformedNodeNames, selectedNodeNames, executing]);

	// Clear: the committed transformations are undone (the parameter is reset
	// to its default value and executed), a pending transformation is dropped.
	const clearTransformation = useCallback(() => {
		if (automaticSceneUpdate) cancelPendingChange();
		userMoveRef.current = false;
		sentValuesRef.current.clear();
		if (parsedCommitValue.length === 0) {
			// nothing is committed: only the pending transformation is undone
			_onCancelCallback();
			return;
		}
		if (!alwaysActive) {
			setRectangleTransformActive(false);
			setSelectedNodeNames([]);
		}
		resetToDefault();
	}, [
		alwaysActive,
		automaticSceneUpdate,
		cancelPendingChange,
		parsedCommitValue,
		resetToDefault,
		_onCancelCallback,
	]);
	// Clear can be turned off by the "buttons.clear" setting (default true)
	const showClearButton =
		(rectangleTransformProps.buttons?.clear ?? true) &&
		(parsedCommitValue.length > 0 || hasLocalTransformation);

	const {takeOverInteraction} = useInteractionRequestLifecycle({
		viewportId,
		active: rectangleTransformRegistered,
		persistent: alwaysActive,
		allowToolbarPopoverDismissal: rectanglePresentation === "toolbar",
		onDisable: resetTransformation,
		onSuspend: () => {
			// another interaction cancels an unconfirmed move, like Cancel (a
			// scheduled automatic update is still sent); the gizmo created on
			// resume would not offer Confirm / Cancel for it
			if (!automaticSceneUpdate && hasLocalTransformation) {
				closeTransform();
				restoreTransformedNodeNames(
					structuredClone(lastConfirmedValue),
					structuredClone(transformedNodeNames),
				);
			}
			setRectangleTransformSuspended(true);
		},
		onResume: () => setRectangleTransformSuspended(false),
		setDisableOtherParameters: actions.setDisableOtherParameters,
	});

	/**
	 * The content of the parameter when it is active.
	 *
	 * It contains a button to confirm the rectangle transform interaction and a button to cancel the interaction.
	 *
	 * The confirm button sets the current parameter value to the transformed nodes.
	 * The cancel button resets the transformed nodes to the last value.
	 *
	 */
	const contentActive = (
		<Stack>
			<Group justify="space-between" className={classes.interactionMain}>
				<Flex align="center" justify="flex-start" w={"100%"}>
					<Box style={{flex: 1}}>
						<TextWeighted
							size="sm"
							fontWeight="medium"
							ta="left"
							className={classes.interactionText}
						>
							{rectangleTransformProps.prompt?.activeTitle ??
								`Currently transformed: ${transformedNodeNames.length}`}
						</TextWeighted>
					</Box>
					{showClearButton && (
						<Box style={{width: "auto"}}>
							<AppBuilderLabeledActionIcon
								label={clearButton.label}
								tooltipLabel={clearButton.tooltip}
								icon={<Icon iconType={clearButton.icon} />}
								onClick={clearTransformation}
								variant="light"
							/>
						</Box>
					)}
				</Flex>
				<Flex align="center" justify="flex-start" w={"100%"}>
					<Box style={{flex: 1}}>
						<Text
							size="sm"
							fs="italic"
							ta="left"
							className={classes.interactionText}
						>
							{rectangleTransformProps.prompt?.activeText ??
								"Select objects to transform"}
						</Text>
					</Box>
					<Box style={{width: "auto"}}>
						<Loader size={28} type="dots" />
					</Box>
				</Flex>
			</Group>

			{!automaticSceneUpdate && (
				<Group justify="space-between" w="100%" wrap="nowrap">
					<Button
						disabled={!hasLocalTransformation}
						fullWidth={true}
						variant="filled"
						onClick={() => changeValue(transformedNodeNames)}
					>
						<Text>{confirmButton.label}</Text>
					</Button>
					<Button
						disabled={!hasLocalTransformation}
						fullWidth={true}
						variant={"light"}
						onClick={resetTransformation}
					>
						<Text>{cancelButton.label}</Text>
					</Button>
				</Group>
			)}
		</Stack>
	);

	/**
	 * The content of the parameter when it is inactive.
	 *
	 * It contains a button to start the rectangle transform.
	 * Within the button, the number of transformed nodes is displayed.
	 */
	const contentInactive = (
		<Button
			justify="space-between"
			fullWidth={true}
			disabled={disabled}
			className={classes.interactionButton}
			rightSection={<Icon iconType={"tabler:hand-finger"} />}
			variant={transformedNodeNames.length === 0 ? "light" : "filled"}
			onClick={() => {
				takeOverInteraction();
				if (tryAcquireClaim(true)) setRectangleTransformActive(true);
			}}
		>
			<Text size="sm" className={classes.interactionText}>
				{rectangleTransformProps.prompt?.inactiveTitle ??
					"Start rectangle transform"}
			</Text>
		</Button>
	);
	// Register with interaction toolbar if presentation is "toolbar"

	useInteractionToolbarContribution({
		id: `${namespace}-${definition.id}-${viewportId}`,
		namespace,
		viewportId,
		presentation: rectanglePresentation,
		sectionId: "rectangle-transform",
		order: definition.order,
		menuVisibility: "multipleToggleable",
		menu: {
			id: "runtime-interaction-rectangle-transform-menu",
			label: "Rectangle transform",
			icon: "tabler:vector",
		},
		items: [
			createToolbarCheckboxItem({
				id: `${namespace}-${definition.id}-${viewportId}-toggle`,
				label: rtLabel,
				checked: effectiveRectangleActive,
				readOnly: alwaysActive && effectiveRectangleActive,
				setChecked: (checked) => {
					if (checked) {
						takeOverInteraction();
						if (tryAcquireClaim(true))
							setRectangleTransformActive(true);
					} else if (!alwaysActive)
						setRectangleTransformActive(false);
				},
			}),
		],
		// with automatic scene updates a moved handle is sent after the idle
		// timeout: there is nothing to confirm or cancel, only Clear remains
		commands: [
			...(hasLocalTransformation && !automaticSceneUpdate
				? [
						createToolbarCommand({
							id: `${namespace}-${definition.id}-${viewportId}-confirm`,
							aggregationId: "rectangle-transform-confirm",
							label: confirmButton.label,
							tooltip: confirmButton.tooltip,
							icon: confirmButton.icon,
							order: 10,
							disabled: !hasLocalTransformation,
							execute: () => changeValue(transformedNodeNames),
						}),
						createToolbarCommand({
							id: `${namespace}-${definition.id}-${viewportId}-cancel`,
							aggregationId: "rectangle-transform-cancel",
							label: cancelButton.label,
							tooltip: cancelButton.tooltip,
							icon: cancelButton.icon,
							order: 20,
							disabled: !hasLocalTransformation,
							execute: resetTransformation,
						}),
					]
				: []),
			...(showClearButton
				? [
						createToolbarCommand({
							id: `${namespace}-${definition.id}-${viewportId}-clear`,
							aggregationId: "rectangle-transform-clear",
							label: clearButton.label,
							tooltip: clearButton.tooltip,
							icon: clearButton.icon,
							order: 30,
							execute: clearTransformation,
						}),
					]
				: []),
		],
	});

	if (rectanglePresentation === "toolbar") return <></>;

	return (
		<ParameterWrapperComponent
			onCancel={onCancel}
			component={wrapperComponent}
			{...wrapperProps}
		>
			<ParameterLabelComponent {...props} cancel={onCancel} />
			{definition && (
				<ParameterResetRow
					show={showReset}
					onClick={() => {
						userMoveRef.current = false;
						resetToDefault();
					}}
					disabled={disabled}
				>
					{effectiveRectangleActive ? contentActive : contentInactive}
				</ParameterResetRow>
			)}
		</ParameterWrapperComponent>
	);
}
