import {GenericToolName} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import {
	filterExportsForAgent,
	findExportByName,
	type AgentExportDefinition,
	type NamespacedExport,
} from "../lib/filterExportsForAgent";

function definition(fields: {
	id: string;
	name: string;
	uid?: string;
	displayname?: string;
	type?: string;
	hidden?: boolean;
}): AgentExportDefinition {
	const item: AgentExportDefinition = {
		id: fields.id,
		name: fields.name,
		type: fields.type ?? "download",
		hidden: fields.hidden ?? false,
	};
	if (fields.uid !== undefined) item.uid = fields.uid;
	if (fields.displayname !== undefined) item.displayname = fields.displayname;
	return item;
}

function namespaced(
	item: AgentExportDefinition,
	namespace = "session",
): NamespacedExport {
	return {namespace, definition: item};
}

const listName = GenericToolName.ListExportDefinitions;

describe("findExportByName", () => {
	const uidHit = definition({
		id: "id-uid",
		uid: "shared",
		name: "ByUid",
		displayname: "UidLabel",
	});
	const displayHit = definition({
		id: "id-display",
		uid: "display-uid",
		name: "ByName",
		displayname: "shared",
	});
	const nameHit = definition({
		id: "shared",
		uid: "name-uid",
		name: "shared",
		displayname: "NameLabel",
	});

	it("selects the uid export when that uid equals another export's displayname", () => {
		expect(findExportByName([displayHit, uidHit], "shared")).toBe(uidHit);
	});

	it("selects the displayname match and does not consult name when uid misses", () => {
		expect(findExportByName([nameHit, displayHit], "shared")).toBe(
			displayHit,
		);
	});

	it("selects the name match when uid and displayname miss", () => {
		const other = definition({
			id: "other",
			uid: "u",
			name: "Other",
			displayname: "Label",
		});
		expect(findExportByName([other, nameHit], "shared")).toBe(nameHit);
	});

	it("selects nothing when the argument equals only id", () => {
		const idOnly = definition({
			id: "only-id",
			uid: "uid",
			name: "Drawings",
			displayname: "Sheets",
		});
		expect(findExportByName([idOnly], "only-id")).toBeUndefined();
	});

	it("lets an earlier item win only inside one field", () => {
		const first = definition({id: "first", uid: "shared", name: "First"});
		const second = definition({
			id: "second",
			uid: "shared",
			name: "Second",
		});
		expect(findExportByName([first, second], "shared")).toBe(first);
	});

	it("does not trim or change case", () => {
		const exact = definition({
			id: "exact",
			uid: "Shared",
			name: "Drawings",
		});
		expect(findExportByName([exact], "shared")).toBeUndefined();
		expect(findExportByName([exact], " Shared")).toBeUndefined();
		expect(findExportByName([exact], "Shared")).toBe(exact);
	});
});

describe("filterExportsForAgent", () => {
	const hidden = definition({
		id: "hidden-id",
		name: "Drawings",
		hidden: true,
	});
	const email = definition({
		id: "mail-id",
		uid: "shared",
		name: "Mail",
		type: "email",
	});
	const download = definition({
		id: "download-id",
		name: "Visible",
		displayname: "shared",
	});

	it("omits a hidden download under the default filter and keeps it when the explicit list names it", () => {
		const exports = [namespaced(hidden)];
		expect(
			filterExportsForAgent({
				exports,
				controllerNamespace: "session",
				settings: {name: listName},
			}),
		).toEqual([]);
		expect(
			filterExportsForAgent({
				exports,
				controllerNamespace: "session",
				settings: {
					name: listName,
					exports: [{name: "Drawings"}],
					filter: {hidden: "exclude"},
				},
			}).map((item) => item.definition.id),
		).toEqual(["hidden-id"]);
	});

	it("returns nothing for an explicit empty exports array and ignores the filter", () => {
		expect(
			filterExportsForAgent({
				exports: [namespaced(download)],
				controllerNamespace: "session",
				settings: {
					name: listName,
					exports: [],
					filter: {hidden: "include", type: "download"},
				},
			}),
		).toEqual([]);
	});

	it("omits an explicit email ref and does not fall through to a later displayname", () => {
		expect(
			filterExportsForAgent({
				exports: [namespaced(email), namespaced(download)],
				controllerNamespace: "session",
				settings: {name: listName, exports: [{name: "shared"}]},
			}),
		).toEqual([]);
	});

	it("returns nothing when filter.type is not exactly download", () => {
		expect(
			filterExportsForAgent({
				exports: [namespaced(download)],
				controllerNamespace: "session",
				settings: {name: listName, filter: {type: "email"}},
			}),
		).toEqual([]);
	});

	it("uses the controller session when sessionId is omitted and keeps an empty sessionId", () => {
		const exports = [namespaced(download, "session")];
		expect(
			filterExportsForAgent({
				exports,
				controllerNamespace: "session",
				settings: {name: listName, exports: [{name: "Visible"}]},
			}).map((item) => item.definition.id),
		).toEqual(["download-id"]);
		expect(
			filterExportsForAgent({
				exports,
				controllerNamespace: "session",
				settings: {
					name: listName,
					exports: [{name: "Visible", sessionId: ""}],
				},
			}),
		).toEqual([]);
	});
});
