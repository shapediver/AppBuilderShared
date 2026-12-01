import type {
	IAgentExportRef,
	ListExportDefinitionsToolSettings,
} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";

/** One export definition as the agent tools read it from the session store. */
export type AgentExportDefinition = {
	id: string;
	name: string;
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
 * An empty allow-list exposes nothing. Each ref is matched by id, then name, then
 * displayname, in `sessionId` or the controller namespace. Matching does not trim
 * or change case. The first id match wins, then the first name, then the first
 * displayname. A ref may appear twice.
 * A non-download match is omitted.
 *
 * With no allow-list, `hidden` defaults to exclude, `sessionIds` defaults to the
 * controller namespace, and only `type === "download"` is exposed. Email, shapeways,
 * and unknown types are never exposed.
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
 * Id, then name, then displayname.
 * An earlier item wins only inside one of those fields.
 */
export function findExportByName<
	T extends {id: string; name: string; displayname?: string},
>(items: readonly T[], name: string): T | undefined {
	return (
		items.find((item) => item.id === name) ??
		items.find((item) => item.name === name) ??
		items.find((item) => item.displayname === name)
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
