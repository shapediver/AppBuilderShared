import {
	IAppBuilderContainer,
	isAnchor2dContainer,
	isAnchor3dContainer,
} from "@AppBuilderLib/features/appbuilder/config/appbuilder";

/**
 * Collect the ids of all 2D and 3D anchor containers of an App Builder definition.
 *
 * @param containers
 * @returns
 */
export function collectDefinitionAnchorIds(
	containers: IAppBuilderContainer[],
): Set<string> {
	const ids = new Set<string>();
	for (const container of containers) {
		if (isAnchor2dContainer(container) || isAnchor3dContainer(container)) {
			ids.add(container.props.id);
		}
	}
	return ids;
}
