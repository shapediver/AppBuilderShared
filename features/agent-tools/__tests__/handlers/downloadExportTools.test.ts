/**
 * @jest-environment jsdom
 */
import type {ListExportDefinitionsToolSettings} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import {GenericToolName} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import {
	findExportByName,
	type AgentExportDefinition,
} from "../../lib/filterExportsForAgent";
import type {
	DownloadExportDelivery,
	DownloadExportDeps,
	DownloadExportHandle,
	DownloadExportPart,
	ExportBodyStream,
	ListedExportDefinition,
} from "../../model/downloadExportTools";
import {
	handleGetDownloadExportFile,
	handleListExportDefinitions,
	handleRequestExport,
} from "../../model/downloadExportTools";

const listSettings: ListExportDefinitionsToolSettings = {
	name: GenericToolName.ListExportDefinitions,
};

type Fixture = {
	definition: AgentExportDefinition;
	request: jest.Mock<Promise<DownloadExportDelivery>, []>;
	fetchBody: jest.Mock<Promise<ExportBodyStream>, [string]>;
};

function exportFixture(fields: {
	id: string;
	name: string;
	uid?: string;
	displayname?: string;
	type?: string;
	hidden?: boolean;
}): Fixture {
	const definition: AgentExportDefinition = {
		id: fields.id,
		name: fields.name,
		type: fields.type ?? "download",
		hidden: fields.hidden ?? false,
	};
	if (fields.uid !== undefined) definition.uid = fields.uid;
	if (fields.displayname !== undefined) {
		definition.displayname = fields.displayname;
	}
	return {
		definition,
		request: jest.fn(),
		fetchBody: jest.fn(),
	};
}

function depsFor(fixtures: Fixture[]) {
	const byNamespace: Record<string, Fixture[]> = {"session-1": fixtures};
	const listExports = jest.fn((namespace: string) =>
		(byNamespace[namespace] ?? []).map((item) => item.definition),
	);
	const getExportByName = jest.fn((namespace: string, name: string) => {
		const pool = byNamespace[namespace] ?? [];
		const match = findExportByName(
			pool.map((item) => item.definition),
			name,
		);
		const fixture = pool.find((item) => item.definition === match);
		if (!fixture) return undefined;
		const handle: DownloadExportHandle = {
			id: fixture.definition.id,
			name: fixture.definition.name,
			type: fixture.definition.type,
			request: () => fixture.request(),
			fetch: (href) => fixture.fetchBody(href),
		};
		return handle;
	});
	const deps: DownloadExportDeps = {
		controllerNamespace: "session-1",
		getExportByName,
		listExports,
	};
	return {deps, getExportByName, listExports};
}

function drawingsFixture(fields?: {
	uid?: string;
	displayname?: string;
	hidden?: boolean;
	type?: string;
	id?: string;
	name?: string;
}) {
	return exportFixture({
		id: fields?.id ?? "exp-1",
		name: fields?.name ?? "Drawings",
		uid: fields?.uid,
		displayname: fields?.displayname,
		hidden: fields?.hidden,
		type: fields?.type,
	});
}

function part(
	format: string,
	href: string,
	size: number | undefined,
	contentType?: string,
): DownloadExportPart {
	return {format, href, size, contentType};
}

function delivery(
	parts: DownloadExportPart[],
	extra?: Partial<DownloadExportDelivery>,
): DownloadExportDelivery {
	return {
		version: "v1",
		uid: undefined,
		name: "Drawings",
		displayname: undefined,
		filename: "Drawings",
		msg: undefined,
		parts,
		...extra,
	};
}

function listedDownload(
	extra?: Partial<ListedExportDefinition>,
): ListedExportDefinition {
	return {
		id: "exp-1",
		name: "Drawings",
		type: "download",
		hidden: false,
		namespace: "session-1",
		...extra,
	};
}

function bodyStream(chunks: readonly Uint8Array[]) {
	const read = jest.fn<Promise<Uint8Array | null>, []>();
	for (const chunk of chunks) {
		read.mockResolvedValueOnce(chunk);
	}
	read.mockResolvedValueOnce(null);
	const cancel = jest.fn(async () => undefined);
	const stream: Extract<ExportBodyStream, {ok: true}> = {
		ok: true,
		status: 200,
		read,
		cancel,
	};
	return {read, cancel, stream};
}

function fileInput(extra?: Record<string, unknown>) {
	return {name: "Drawings", index: 0, version: "v1", ...extra};
}

describe("handleListExportDefinitions", () => {
	it("lists the controller session's visible download exports and does not request", async () => {
		const drawings = drawingsFixture({uid: "uid-1", displayname: "Sheets"});
		const hidden = drawingsFixture({
			id: "hidden-id",
			name: "Hidden",
			hidden: true,
		});
		const email = drawingsFixture({
			id: "mail-id",
			name: "Mail",
			type: "email",
		});
		const {deps} = depsFor([drawings, hidden, email]);

		await expect(
			handleListExportDefinitions({}, listSettings, deps),
		).resolves.toEqual({
			exports: [listedDownload({uid: "uid-1", displayname: "Sheets"})],
		});
		expect(drawings.request).not.toHaveBeenCalled();
		expect(hidden.request).not.toHaveBeenCalled();
		expect(email.request).not.toHaveBeenCalled();
	});

	it("omits a hidden download under the default filter and includes it when the explicit list names it", async () => {
		const drawings = drawingsFixture({hidden: true, displayname: "Sheets"});
		const {deps} = depsFor([drawings]);

		await expect(
			handleListExportDefinitions({}, listSettings, deps),
		).resolves.toEqual({exports: []});
		await expect(
			handleListExportDefinitions(
				{},
				{
					name: GenericToolName.ListExportDefinitions,
					exports: [{name: "Drawings", description: "shop drawings"}],
					filter: {hidden: "exclude"},
				},
				deps,
			),
		).resolves.toEqual({
			exports: [
				listedDownload({
					hidden: true,
					displayname: "Sheets",
					description: "shop drawings",
				}),
			],
		});
		expect(drawings.request).not.toHaveBeenCalled();
	});

	it("returns an empty list for an explicit empty exports array and ignores the filter", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);

		await expect(
			handleListExportDefinitions(
				{},
				{
					name: GenericToolName.ListExportDefinitions,
					exports: [],
					filter: {hidden: "include", type: "download"},
				},
				deps,
			),
		).resolves.toEqual({exports: []});
		expect(drawings.request).not.toHaveBeenCalled();
	});

	it("omits an explicit email export and does not request it", async () => {
		const email = exportFixture({
			id: "mail-id",
			uid: "shared",
			name: "Mail",
			type: "email",
		});
		const download = exportFixture({
			id: "download-id",
			name: "Visible",
			displayname: "shared",
		});
		const {deps} = depsFor([email, download]);
		const settings: ListExportDefinitionsToolSettings = {
			name: GenericToolName.ListExportDefinitions,
			exports: [{name: "shared"}],
		};

		await expect(
			handleListExportDefinitions({}, settings, deps),
		).resolves.toEqual({exports: []});
		await expect(
			handleRequestExport({name: "shared"}, settings, deps),
		).resolves.toEqual({
			success: false,
			message: 'Export "shared" is not a download export.',
		});
		expect(email.request).not.toHaveBeenCalled();
		expect(download.request).not.toHaveBeenCalled();
	});

	it("returns an empty list when filter.type is not exactly download", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);

		await expect(
			handleListExportDefinitions(
				{},
				{
					name: GenericToolName.ListExportDefinitions,
					filter: {type: "email"},
				},
				deps,
			),
		).resolves.toEqual({exports: []});
		expect(drawings.request).not.toHaveBeenCalled();
	});

	it("uses the controller session when sessionId is omitted and does not when it is empty", async () => {
		const drawings = drawingsFixture();
		const {deps, getExportByName} = depsFor([drawings]);
		drawings.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/a", 1)]),
		);

		await expect(
			handleListExportDefinitions(
				{},
				{
					name: GenericToolName.ListExportDefinitions,
					exports: [{name: "Drawings"}],
				},
				deps,
			),
		).resolves.toEqual({exports: [listedDownload()]});
		await expect(
			handleRequestExport({name: "Drawings"}, listSettings, deps),
		).resolves.toMatchObject({success: true, name: "Drawings"});
		expect(getExportByName).toHaveBeenCalledWith("session-1", "Drawings");

		await expect(
			handleListExportDefinitions(
				{},
				{
					name: GenericToolName.ListExportDefinitions,
					exports: [{name: "Drawings", sessionId: ""}],
				},
				deps,
			),
		).resolves.toEqual({exports: []});
		await expect(
			handleRequestExport(
				{name: "Drawings", sessionId: ""},
				listSettings,
				deps,
			),
		).resolves.toEqual({
			success: false,
			message: 'Export "Drawings" was not found.',
		});
		expect(getExportByName).toHaveBeenCalledWith("", "Drawings");
		expect(drawings.request).toHaveBeenCalledTimes(1);
	});

	it("includes uid when the definition has one, always includes name, and includes displayname when the definition has one", async () => {
		const withBoth = drawingsFixture({uid: "uid-1", displayname: "Sheets"});
		const nameOnly = exportFixture({id: "plain", name: "Plain"});
		const {deps} = depsFor([withBoth, nameOnly]);

		await expect(
			handleListExportDefinitions({}, listSettings, deps),
		).resolves.toEqual({
			exports: [
				listedDownload({uid: "uid-1", displayname: "Sheets"}),
				{
					id: "plain",
					name: "Plain",
					type: "download",
					hidden: false,
					namespace: "session-1",
				},
			],
		});
	});
});

describe("handleRequestExport", () => {
	it("selects a uid match ahead of another export's displayname", async () => {
		const uidHit = exportFixture({
			id: "uid-hit",
			uid: "shared",
			name: "ByUid",
			displayname: "UidLabel",
		});
		const displayHit = exportFixture({
			id: "display-hit",
			uid: "other",
			name: "ByName",
			displayname: "shared",
		});
		const {deps} = depsFor([displayHit, uidHit]);
		uidHit.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/a", 1)], {
				version: "9",
				uid: "shared",
				name: "FromUid",
				displayname: "Shown",
				filename: "FromUid",
			}),
		);

		await expect(
			handleRequestExport({name: "shared"}, listSettings, deps),
		).resolves.toEqual({
			success: true,
			version: "9",
			uid: "shared",
			name: "FromUid",
			displayname: "Shown",
			count: 1,
			files: [{filename: "FromUid.stl", size: 1}],
		});
		expect(uidHit.request).toHaveBeenCalledTimes(1);
		expect(displayHit.request).not.toHaveBeenCalled();
	});

	it("selects the displayname match and does not consult name when uid misses", async () => {
		const nameHit = exportFixture({
			id: "name-hit",
			uid: "name-uid",
			name: "shared",
		});
		const displayHit = exportFixture({
			id: "display-hit",
			uid: "display-uid",
			name: "ByName",
			displayname: "shared",
		});
		const {deps} = depsFor([nameHit, displayHit]);
		displayHit.request.mockResolvedValue(
			delivery([], {name: "ByName", msg: "picked"}),
		);

		await expect(
			handleRequestExport({name: "shared"}, listSettings, deps),
		).resolves.toMatchObject({success: true, name: "ByName"});
		expect(displayHit.request).toHaveBeenCalledTimes(1);
		expect(nameHit.request).not.toHaveBeenCalled();
	});

	it("selects the name match when uid and displayname miss", async () => {
		const other = exportFixture({
			id: "other",
			uid: "u",
			name: "Other",
			displayname: "Label",
		});
		const nameHit = exportFixture({
			id: "name-hit",
			uid: "name-uid",
			name: "shared",
			displayname: "NameLabel",
		});
		const {deps} = depsFor([other, nameHit]);
		nameHit.request.mockResolvedValue(
			delivery([], {name: "shared", msg: "picked"}),
		);

		await expect(
			handleRequestExport({name: "shared"}, listSettings, deps),
		).resolves.toMatchObject({success: true, name: "shared"});
		expect(nameHit.request).toHaveBeenCalledTimes(1);
		expect(other.request).not.toHaveBeenCalled();
	});

	it("selects nothing when the argument equals only id", async () => {
		const drawings = drawingsFixture({uid: "uid-1", displayname: "Sheets"});
		const {deps} = depsFor([drawings]);

		await expect(
			handleRequestExport({name: "exp-1"}, listSettings, deps),
		).resolves.toEqual({
			success: false,
			message: 'Export "exp-1" was not found.',
		});
		expect(drawings.request).not.toHaveBeenCalled();
	});

	it("fails a uid match the settings do not expose and does not select a later displayname", async () => {
		const hidden = exportFixture({
			id: "hidden-id",
			uid: "shared",
			name: "Hidden",
			hidden: true,
		});
		const visible = exportFixture({
			id: "visible-id",
			name: "Visible",
			displayname: "shared",
		});
		const {deps} = depsFor([hidden, visible]);
		hidden.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/a", 1)]),
		);
		visible.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/b", 1)], {
				name: "Visible",
			}),
		);

		await expect(
			handleRequestExport({name: "shared"}, listSettings, deps),
		).resolves.toEqual({
			success: false,
			message: 'Export "shared" was not found.',
		});
		expect(hidden.request).not.toHaveBeenCalled();
		expect(visible.request).not.toHaveBeenCalled();
	});

	it("includes version and name, and includes uid and displayname only when the result has them", async () => {
		const drawings = drawingsFixture({
			uid: "definition-uid",
			displayname: "DefinitionLabel",
		});
		const {deps} = depsFor([drawings]);
		drawings.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/a", 1)], {
				version: "42",
				uid: undefined,
				name: "ResultName",
				displayname: undefined,
			}),
		);

		await expect(
			handleRequestExport({name: "Drawings"}, listSettings, deps),
		).resolves.toEqual({
			success: true,
			version: "42",
			name: "ResultName",
			count: 1,
			files: [{filename: "Drawings.stl", size: 1}],
		});
	});

	it("returns success with count 0, an empty file list, and the message when no part is kept", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);
		drawings.request.mockResolvedValue(
			delivery([part("stl", "", 4)], {
				msg: "nothing to download",
			}),
		);

		await expect(
			handleRequestExport({name: "Drawings"}, listSettings, deps),
		).resolves.toEqual({
			success: true,
			version: "v1",
			name: "Drawings",
			count: 0,
			files: [],
			message: "nothing to download",
		});
		expect(drawings.fetchBody).not.toHaveBeenCalled();
	});

	it("fails when no part is kept and msg is missing or empty", async () => {
		for (const msg of [undefined, ""] as const) {
			const drawings = drawingsFixture();
			const {deps} = depsFor([drawings]);
			drawings.request.mockResolvedValue(delivery([], {msg}));

			await expect(
				handleRequestExport({name: "Drawings"}, listSettings, deps),
			).resolves.toEqual({
				success: false,
				message: 'Export "Drawings" returned no files.',
			});
			expect(drawings.request).toHaveBeenCalledTimes(1);
			expect(drawings.fetchBody).not.toHaveBeenCalled();
		}
	});

	it("returns two kept parts in content order and drops an empty href", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);
		drawings.request.mockResolvedValue(
			delivery(
				[
					part("stl", "https://files.example/a", 0),
					part("step", "", 12),
					part(
						"3dm",
						"https://files.example/b",
						undefined,
						"model/3dm",
					),
				],
				{name: "ResultName", msg: "two sheets"},
			),
		);

		await expect(
			handleRequestExport({name: "Drawings"}, listSettings, deps),
		).resolves.toEqual({
			success: true,
			version: "v1",
			name: "ResultName",
			count: 2,
			files: [
				{filename: "Drawings.stl", size: 0},
				{filename: "Drawings.3dm", contentType: "model/3dm"},
			],
			message: "two sheets",
		});
		expect(drawings.fetchBody).not.toHaveBeenCalled();
	});

	it("keeps a duplicate filename and a case-sensitive suffix", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);
		drawings.request.mockResolvedValue(
			delivery(
				[
					part("", "https://files.example/a", 1),
					part("stl", "https://files.example/b", 2),
					part("STL", "https://files.example/c", 3),
				],
				{filename: "filestl"},
			),
		);

		await expect(
			handleRequestExport({name: "Drawings"}, listSettings, deps),
		).resolves.toEqual({
			success: true,
			version: "v1",
			name: "Drawings",
			count: 3,
			files: [
				{filename: "filestl", size: 1},
				{filename: "filestl", size: 2},
				{filename: "filestl.STL", size: 3},
			],
		});
	});

	it("uses the export id when filename and the result name are empty", async () => {
		const drawings = drawingsFixture({id: "exp-9"});
		const {deps} = depsFor([drawings]);
		drawings.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/a", 1)], {
				filename: "",
				name: "",
			}),
		);

		await expect(
			handleRequestExport({name: "Drawings"}, listSettings, deps),
		).resolves.toEqual({
			success: true,
			version: "v1",
			name: "",
			count: 1,
			files: [{filename: "exp-9.stl", size: 1}],
		});
	});

	it("fails when the list would not expose the export and does not request", async () => {
		const drawings = drawingsFixture({hidden: true});
		const {deps} = depsFor([drawings]);

		await expect(
			handleRequestExport({name: "Drawings"}, listSettings, deps),
		).resolves.toEqual({
			success: false,
			message: 'Export "Drawings" was not found.',
		});
		expect(drawings.request).not.toHaveBeenCalled();
	});

	it("fails when list_export_definitions is not in the resolved set and does not request", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);

		await expect(
			handleRequestExport({name: "Drawings"}, undefined, deps),
		).resolves.toEqual({
			success: false,
			message: "list_export_definitions is not available.",
		});
		expect(drawings.request).not.toHaveBeenCalled();
		await expect(
			handleGetDownloadExportFile(fileInput(), undefined, deps),
		).rejects.toThrow("list_export_definitions is not available.");
		expect(drawings.request).not.toHaveBeenCalled();
	});
});

describe("handleGetDownloadExportFile", () => {
	it("rejects a missing or empty version before request", async () => {
		const drawings = drawingsFixture();
		const {deps, getExportByName} = depsFor([drawings]);

		await expect(
			handleGetDownloadExportFile(
				{name: "Drawings", index: 0},
				listSettings,
				deps,
			),
		).rejects.toThrow(/.+/);
		await expect(
			handleGetDownloadExportFile(
				fileInput({version: ""}),
				listSettings,
				deps,
			),
		).rejects.toThrow(/.+/);
		expect(getExportByName).not.toHaveBeenCalled();
		expect(drawings.request).not.toHaveBeenCalled();
		expect(drawings.fetchBody).not.toHaveBeenCalled();
	});

	it("rejects a version that differs from ResExport.version after request and does not fetch", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);
		drawings.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/a", 4)], {
				version: "server",
			}),
		);

		let caught: unknown;
		try {
			await handleGetDownloadExportFile(
				fileInput({version: "caller"}),
				listSettings,
				deps,
			);
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(Error);
		expect((caught as Error).message).toBe(
			"Export version does not match.",
		);
		expect(caught).not.toHaveProperty("contents");
		expect(caught).not.toHaveProperty("href");
		expect((caught as Error).message).not.toMatch(/https?:|token/i);
		expect(drawings.request).toHaveBeenCalledTimes(1);
		expect(drawings.fetchBody).not.toHaveBeenCalled();
	});

	it("rejects an index past the kept list after request and does not fetch", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);
		drawings.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/a", 4)]),
		);

		await expect(
			handleGetDownloadExportFile(
				fileInput({index: 1}),
				listSettings,
				deps,
			),
		).rejects.toThrow("Export file index 1 is out of range.");
		expect(drawings.request).toHaveBeenCalledTimes(1);
		expect(drawings.fetchBody).not.toHaveBeenCalled();
	});

	it("rejects a known size greater than maximumBytes and does not fetch", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);
		drawings.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/a", 10)]),
		);

		await expect(
			handleGetDownloadExportFile(
				fileInput({maximumBytes: 4}),
				listSettings,
				deps,
			),
		).rejects.toThrow("Export file is 10 bytes, above the maximum of 4.");
		expect(drawings.fetchBody).not.toHaveBeenCalled();
	});

	it("returns contents when the known size equals maximumBytes", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);
		const {stream} = bodyStream([Uint8Array.of(1, 2, 3, 4)]);
		drawings.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/a", 4, "model/stl")]),
		);
		drawings.fetchBody.mockResolvedValue(stream);

		await expect(
			handleGetDownloadExportFile(
				fileInput({maximumBytes: 4}),
				listSettings,
				deps,
			),
		).resolves.toEqual({
			filename: "Drawings.stl",
			contents: "AQIDBA==",
			contentType: "model/stl",
		});
		expect(drawings.fetchBody).toHaveBeenCalledWith(
			"https://files.example/a",
		);
	});

	it("returns the file at its byte length when maximumBytes is omitted", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);
		const {read, stream} = bodyStream([Uint8Array.of(1, 2)]);
		drawings.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/a", 2)]),
		);
		drawings.fetchBody.mockResolvedValue(stream);

		const file = await handleGetDownloadExportFile(
			fileInput(),
			listSettings,
			deps,
		);
		expect(file).toEqual({filename: "Drawings.stl", contents: "AQI="});
		expect(file).not.toHaveProperty("href");
		expect(file).not.toHaveProperty("success");
		expect(file).not.toHaveProperty("name");
		expect(read).toHaveBeenCalledTimes(2);
	});

	it("rejects an unknown size once the counted bytes exceed maximumBytes and does not read the rest", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);
		const read = jest
			.fn<Promise<Uint8Array | null>, []>()
			.mockResolvedValueOnce(Uint8Array.of(1, 2, 3))
			.mockResolvedValueOnce(Uint8Array.of(4, 5))
			.mockResolvedValueOnce(Uint8Array.of(9));
		const cancel = jest.fn(async () => undefined);
		drawings.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/secret", undefined)]),
		);
		drawings.fetchBody.mockResolvedValue({
			ok: true,
			status: 200,
			read,
			cancel,
		});

		let caught: unknown;
		try {
			await handleGetDownloadExportFile(
				fileInput({maximumBytes: 4}),
				listSettings,
				deps,
			);
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(Error);
		expect((caught as Error).message).toBe(
			"Export file exceeded the maximum of 4 bytes.",
		);
		expect(caught).not.toHaveProperty("contents");
		expect((caught as Error).message).not.toContain(
			"https://files.example/secret",
		);
		expect(read).toHaveBeenCalledTimes(2);
		expect(cancel).toHaveBeenCalledTimes(1);
	});

	it("fetches only the second kept part for index 1", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);
		const {stream} = bodyStream([Uint8Array.of(1, 2)]);
		drawings.request.mockResolvedValue(
			delivery([
				part("stl", "https://files.example/a", 2),
				part("step", "", 9),
				part("3dm", "https://files.example/b", 2),
			]),
		);
		drawings.fetchBody.mockResolvedValue(stream);

		await expect(
			handleGetDownloadExportFile(
				fileInput({index: 1}),
				listSettings,
				deps,
			),
		).resolves.toEqual({filename: "Drawings.3dm", contents: "AQI="});
		expect(drawings.fetchBody).toHaveBeenCalledTimes(1);
		expect(drawings.fetchBody).toHaveBeenCalledWith(
			"https://files.example/b",
		);
	});

	it("returns contents as an empty string when the file has no bytes", async () => {
		const drawings = drawingsFixture();
		const {deps} = depsFor([drawings]);
		const {stream} = bodyStream([]);
		drawings.request.mockResolvedValue(
			delivery([part("stl", "https://files.example/a", 0)]),
		);
		drawings.fetchBody.mockResolvedValue(stream);

		await expect(
			handleGetDownloadExportFile(fileInput(), listSettings, deps),
		).resolves.toEqual({filename: "Drawings.stl", contents: ""});
	});
});
