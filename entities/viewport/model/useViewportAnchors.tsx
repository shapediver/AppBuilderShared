import {useShapeDiverStoreParameters} from "@AppBuilderLib/entities/parameter/model/useShapeDiverStoreParameters";
import {useShapeDiverStoreViewportAnchors} from "@AppBuilderLib/entities/viewport-anchor/model/useShapeDiverStoreViewportAnchors";
import type {IAppBuilderWidget} from "@AppBuilderLib/features/appbuilder/config/appbuilder";
import {
	AppBuilderContainerNameType,
	IAppBuilder,
	IAppBuilderContainer,
	isAnchor2dContainer,
	isAnchor3dContainer,
} from "@AppBuilderLib/features/appbuilder/config/appbuilder";
import {ComponentContext} from "@AppBuilderLib/features/appbuilder/config/ComponentContext";
import {collectActionTargetedAnchorIdsFromContainers} from "@AppBuilderLib/features/appbuilder/lib/collectActionTargetedAnchorIds";
import {
	isContainerEmpty,
	type ParameterDefinitionLookup,
} from "@AppBuilderLib/features/appbuilder/lib/isContainerEmpty";
import {Logger} from "@AppBuilderLib/shared/lib/logger";
import type {JSX} from "react";
import {useContext, useEffect, useRef, useState} from "react";
import {collectDefinitionAnchorIds} from "../lib/collectDefinitionAnchorIds";

interface Props {
	namespace: string;
	containers: IAppBuilderContainer[] | undefined;
	actionSlots?: IAppBuilder["actionSlots"];
}

function actionTargetedAnchorProps(
	props: {
		previewIcon?: unknown;
		closingStrategy?: "button" | "emptyClick";
		useCloseButton?: boolean;
		hideable?: boolean;
		exclusive?: boolean;
		defaultOpen?: boolean;
	},
	isActionTargeted: boolean,
) {
	return {
		closingStrategy:
			props.closingStrategy ??
			(props.previewIcon ? "emptyClick" : "button"),
		useCloseButton:
			props.useCloseButton ??
			(isActionTargeted && !props.previewIcon ? true : undefined),
		// Author-only: for 3D this is geometry occlusion, never inferred.
		hideable: props.hideable,
		exclusive: props.exclusive ?? (isActionTargeted ? false : undefined),
		defaultOpen: props.defaultOpen,
	};
}

/**
 * Custom hook to generate viewport anchors from app builder containers.
 *
 * @param props - The properties containing namespace and containers.
 * @returns An array of JSX elements representing the viewport anchors.
 */
export function useViewportAnchors(props: Props): JSX.Element[] {
	const {namespace, containers, actionSlots} = props;

	const [anchors, setAnchors] = useState<JSX.Element[]>([]);
	const previousAnchorIds = useRef<Set<string> | undefined>(undefined);

	// forget the remembered open state of anchors that left the definition
	// (e.g. their object was removed), so they start closed when they return
	useEffect(() => {
		if (!containers) return;
		const current = collectDefinitionAnchorIds(containers);
		if (previousAnchorIds.current) {
			const removed = [...previousAnchorIds.current].filter(
				(id) => !current.has(id),
			);
			if (removed.length > 0) {
				useShapeDiverStoreViewportAnchors
					.getState()
					.forgetShowContent(removed);
			}
		}
		previousAnchorIds.current = current;
	}, [containers]);

	const componentContext = useContext(ComponentContext);
	// the parameter definitions decide whether an anchor renders anything
	const parameterStores = useShapeDiverStoreParameters(
		(state) => state.parameterStores,
	);

	useEffect(() => {
		const ContainerComponent = componentContext.containerComponent;
		const anchors: JSX.Element[] = [];
		// a parameter referenced by a controls widget, like the widget renders it
		const getParameterDefinition: ParameterDefinitionLookup = (
			parameterNamespace,
			parameterId,
		) =>
			useShapeDiverStoreParameters
				.getState()
				.getParameter(parameterNamespace, parameterId)
				?.getState().definition;

		// an anchor which renders nothing (e.g. only an interaction parameter
		// presented in the toolbar) is not shown; its content is still
		// rendered when it opens, so its components keep working
		const isEmpty = (container: {
			tabs?: unknown[];
			widgets?: IAppBuilderWidget[];
		}) => isContainerEmpty(container, namespace, getParameterDefinition);

		const existingIds = new Set<string>();
		const actionTargetedAnchorIds =
			collectActionTargetedAnchorIdsFromContainers(
				containers,
				actionSlots,
			).all;

		containers?.forEach((container) => {
			if (isAnchor3dContainer(container)) {
				// check if there are anchors with the same id
				if (existingIds.has(container.props.id)) {
					Logger.warn(
						`Duplicate anchor id found: ${container.props.id}. Anchor ids must be unique, skipping anchor.`,
					);
					return;
				} else {
					existingIds.add(container.props.id);
				}

				const ViewportAnchor3d =
					componentContext.viewportAnchors?.[
						AppBuilderContainerNameType.Anchor3d
					];

				if (!ViewportAnchor3d) {
					Logger.warn(
						`No ViewportAnchor3d component registered in ComponentContext, cannot render 3D anchor with id: ${container.props.id}.`,
					);
					return;
				}

				if (!ContainerComponent) {
					Logger.warn(
						`No containerComponent registered in ComponentContext, cannot render 3D anchor with id: ${container.props.id}.`,
					);
					return;
				}

				const isActionTargeted = actionTargetedAnchorIds.includes(
					container.props.id,
				);

				anchors.push(
					<ViewportAnchor3d.component
						key={container.props.id}
						id={container.props.id}
						location={container.props.location}
						justification={container.props.justification}
						allowPointerEvents={
							container.props.allowPointerEvents ?? true
						}
						element={
							<ContainerComponent
								namespace={namespace}
								{...container}
							/>
						}
						previewIcon={container.props.previewIcon}
						width={container.props.width}
						height={container.props.height}
						maxWidth={container.props.maxWidth}
						maxHeight={container.props.maxHeight}
						mobileFallback={container.props.mobileFallback}
						useContainer={container.props.useContainer ?? true}
						{...actionTargetedAnchorProps(
							container.props,
							isActionTargeted,
						)}
						selectionProperties={
							container.props.selectionProperties
						}
						empty={isEmpty(container)}
					/>,
				);
			} else if (isAnchor2dContainer(container)) {
				// check if there are anchors with the same id
				if (existingIds.has(container.props.id)) {
					Logger.warn(
						`Duplicate anchor id found: ${container.props.id}. Anchor ids must be unique, skipping anchor.`,
					);
					return;
				} else {
					existingIds.add(container.props.id);
				}

				const ViewportAnchor2d =
					componentContext.viewportAnchors?.[
						AppBuilderContainerNameType.Anchor2d
					];

				if (!ViewportAnchor2d) {
					Logger.warn(
						`No ViewportAnchor2d component registered in ComponentContext, cannot render 2D anchor with id: ${container.props.id}.`,
					);
					return;
				}

				if (!ContainerComponent) {
					Logger.warn(
						`No containerComponent registered in ComponentContext, cannot render 2D anchor with id: ${container.props.id}.`,
					);
					return;
				}

				const isActionTargeted = actionTargetedAnchorIds.includes(
					container.props.id,
				);

				anchors.push(
					<ViewportAnchor2d.component
						key={container.props.id}
						id={container.props.id}
						location={container.props.location}
						justification={container.props.justification}
						allowPointerEvents={
							container.props.allowPointerEvents ?? true
						}
						element={
							<ContainerComponent
								namespace={namespace}
								{...container}
							/>
						}
						previewIcon={container.props.previewIcon}
						draggable={container.props.draggable}
						width={container.props.width}
						height={container.props.height}
						maxWidth={container.props.maxWidth}
						maxHeight={container.props.maxHeight}
						mobileFallback={container.props.mobileFallback}
						useContainer={container.props.useContainer ?? true}
						{...actionTargetedAnchorProps(
							container.props,
							isActionTargeted,
						)}
						selectionProperties={
							container.props.selectionProperties
						}
						empty={isEmpty(container)}
					/>,
				);
			}
		});
		setAnchors(anchors);
	}, [componentContext, containers, actionSlots, namespace, parameterStores]);

	return anchors;
}
