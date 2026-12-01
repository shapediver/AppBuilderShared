import {GenericToolName} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import {
	filterExportsForAgent,
	findExportByName,
	type AgentExportDefinition,
	type NamespacedExport,
} from "../lib/filterExportsForAgent";

function definition(
	id: string,
	name: string,
	displayname?: string,
): AgentExportDefinition {
	const item: AgentExportDefinition = {
		id,
		name,
		type: "download",
		hidden: false,
	};
	if (displayname !== undefined) {
		item.displayname = displayname;
	}
	return item;
}

describe("findExportByName", () => {
	it("prefers an id match that appears after a name match", () => {
		const nameMatch = definition("other", "shared");
		const idMatch = definition("shared", "Drawings");
		expect(findExportByName([nameMatch, idMatch], "shared")).toBe(idMatch);
	});

	it("prefers a name match over an earlier displayname match", () => {
		const displayMatch = definition("a", "b", "shared");
		const nameMatch = definition("c", "shared");
		expect(findExportByName([displayMatch, nameMatch], "shared")).toBe(
			nameMatch,
		);
	});
});

describe("filterExportsForAgent", () => {
	it("resolves an allow-list ref to the id match", () => {
		const nameMatch = definition("other", "shared");
		const idMatch = definition("shared", "Drawings");
		const exports: NamespacedExport[] = [
			{namespace: "session", definition: nameMatch},
			{namespace: "session", definition: idMatch},
		];
		const resolved = filterExportsForAgent({
			exports,
			controllerNamespace: "session",
			settings: {
				name: GenericToolName.ListExportDefinitions,
				exports: [{name: "shared"}],
			},
		});
		expect(resolved.map((item) => item.definition.id)).toEqual(["shared"]);
	});
});
