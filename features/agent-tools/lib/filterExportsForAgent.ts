import type {
	IAgentExportRef,
	ListExportDefinitionsToolSettings,
} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";

/** One export definition as the agent tools read it from the session store. */
export type AgentExportDefinition = {
	id: string;
	name: string;
	uid?: string;
	displayname?: string;
	type: string;
	hidden: boolean;
};

/** An export definition plus the session it was loaded from. */
export type NamespacedExport = {
	namespace: string;
	definition: AgentExportDefinition;
	/** From `IAgentExportRef.description`, when this item came from an explicit ref. */
	description?: string;
};

/**
 * Exports exposed to `list_export_definitions` and `request_export`.
 *
 * `settings.exports` present, including `[]`, is the allow-list and `filter` is ignored.
 * An empty allow-list exposes nothing. Each ref is resolved by {@link findExportByName}
 * in `sessionId`, or the controller namespace when `sessionId` is omitted. An empty
 * `sessionId` stays empty. A ref with no match, or whose match is not `download`, is
 * omitted. The search does not continue to the next identity field. A ref may appear twice.
 *
 * With no allow-list, `hidden` defaults to exclude and `sessionIds` defaults to the
 * controller namespace. `filter.type` omitted or `"download"` exposes download exports.
 * Any other `filter.type` exposes nothing.
 */
export function filterExportsForAgent(args: {
	exports: NamespacedExport[];
	controllerNamespace: string;
	settings: ListExportDefinitionsToolSettings;
}): NamespacedExport[] {
	const {exports, controllerNamespace, settings} = args;

	if (settings.exports !== undefined) {
		const resolved: NamespacedExport[] = [];
		for (const ref of settings.exports) {
			const match = findExportForRef(exports, ref, controllerNamespace);
			if (!match || match.definition.type !== "download") continue;
			resolved.push(
				ref.description !== undefined
					? {...match, description: ref.description}
					: match,
			);
		}
		return resolved;
	}

	if (
		settings.filter?.type !== undefined &&
		settings.filter.type !== "download"
	) {
		return [];
	}

	const allowedNamespaces = settings.filter?.sessionIds ?? [
		controllerNamespace,
	];
	const hiddenMode = settings.filter?.hidden ?? "exclude";

	return exports.filter((item) => {
		if (item.definition.type !== "download") return false;
		if (!allowedNamespaces.includes(item.namespace)) return false;
		if (hiddenMode === "exclude" && item.definition.hidden) return false;
		return true;
	});
}

/**
 * Three passes over `items` in the order given. First `uid`, then `displayname`,
 * then `name`. A hit ends the search. An earlier item wins only inside one field.
 * Does not search `id`. Does not trim. Does not change case.
 */
export function findExportByName<
	T extends {uid?: string; name: string; displayname?: string},
>(items: readonly T[], name: string): T | undefined {
	return (
		items.find((item) => item.uid === name) ??
		items.find((item) => item.displayname === name) ??
		items.find((item) => item.name === name)
	);
}

function findExportForRef(
	exports: NamespacedExport[],
	ref: IAgentExportRef,
	controllerNamespace: string,
): NamespacedExport | undefined {
	const namespace = ref.sessionId ?? controllerNamespace;
	const inNamespace = exports.filter((item) => item.namespace === namespace);
	const definition = findExportByName(
		inNamespace.map((item) => item.definition),
		ref.name,
	);
	if (!definition) return undefined;
	return inNamespace.find((item) => item.definition === definition);
}
