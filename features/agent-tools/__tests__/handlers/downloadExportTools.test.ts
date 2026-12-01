/**
 * @jest-environment jsdom
 */
import type {ListExportDefinitionsToolSettings} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import {GenericToolName} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import type {AgentExportDefinition} from "../../lib/filterExportsForAgent";
import type {
	DownloadExportDelivery,
	DownloadExportDeps,
	DownloadExportHandle,
	ExportBodyStream,
} from "../../model/downloadExportTools";
import {
	handleGetDownloadExportFile,
	handleListExportDefinitions,
	handleRequestExport,
} from "../../model/downloadExportTools";

const EMPTY_NAME_MESSAGE = `[
  {
    "origin": "string",
    "code": "too_small",
    "minimum": 1,
    "inclusive": true,
    "path": [
      "name"
    ],
    "message": "Too small: expected string to have >=1 characters"
  }
]`;

const NON_INTEGER_INDEX_MESSAGE = `[
  {
    "expected": "int",
    "format": "safeint",
    "code": "invalid_type",
    "path": [
      "index"
    ],
    "message": "Invalid input: expected int, received number"
  }
]`;

const NEGATIVE_INDEX_MESSAGE = `[
  {
    "origin": "number",
    "code": "too_small",
    "minimum": 0,
    "inclusive": true,
    "path": [
      "index"
    ],
    "message": "Too small: expected number to be >=0"
  }
]`;

const NON_INTEGER_MAXIMUM_MESSAGE = `[
  {
    "expected": "int",
    "format": "safeint",
    "code": "invalid_type",
    "path": [
      "maximumBytes"
    ],
    "message": "Invalid input: expected int, received number"
  }
]`;

const NEGATIVE_MAXIMUM_MESSAGE = `[
  {
    "origin": "number",
    "code": "too_small",
    "minimum": 0,
    "inclusive": true,
    "path": [
      "maximumBytes"
    ],
    "message": "Too small: expected number to be >=0"
  }
]`;

const UNKNOWN_FIELD_MESSAGE = `[
  {
    "code": "unrecognized_keys",
    "keys": [
      "extra"
    ],
    "path": [],
    "message": "Unrecognized key: \\"extra\\""
  }
]`;

function downloadDeps(options?: {
	id?: string;
	name?: string;
	type?: string;
	found?: boolean;
	hidden?: boolean;
	displayname?: string;
	exports?: AgentExportDefinition[];
}) {
	const request = jest.fn<Promise<DownloadExportDelivery>, []>();
	const fetchBody = jest.fn<Promise<ExportBodyStream>, [string]>();
	const handle: DownloadExportHandle = {
		id: options?.id ?? "exp-1",
		name: options?.name ?? "Drawings",
		type: options?.type ?? "download",
		request,
		fetch: fetchBody,
	};
	const definition: AgentExportDefinition = {
		id: handle.id,
		name: handle.name,
		type: handle.type,
		hidden: options?.hidden ?? false,
	};
	if (options?.displayname !== undefined) {
		definition.displayname = options.displayname;
	}
	const getExportByName = jest.fn(() =>
		options?.found === false ? undefined : handle,
	);
	const listExports = jest.fn(
		(_namespace: string) => options?.exports ?? [definition],
	);
	const deps: DownloadExportDeps = {
		controllerNamespace: "session-1",
		getExportByName,
		listExports,
	};
	return {deps, getExportByName, listExports, request, fetchBody};
}

const listSettings: ListExportDefinitionsToolSettings = {
	name: GenericToolName.ListExportDefinitions,
};

function requestExport(
	input: unknown,
	deps: DownloadExportDeps,
	settings: ListExportDefinitionsToolSettings = listSettings,
) {
	return handleRequestExport(input, settings, deps);
}

function readExportFile(
	input: unknown,
	deps: DownloadExportDeps,
	settings: ListExportDefinitionsToolSettings = listSettings,
) {
	return handleGetDownloadExportFile(input, settings, deps);
}

function bodyStream(chunks: readonly Uint8Array[], thenNull = true) {
	const read = jest.fn<Promise<Uint8Array | null>, []>();
	for (const chunk of chunks) {
		read.mockResolvedValueOnce(chunk);
	}
	if (thenNull) {
		read.mockResolvedValueOnce(null);
	}
	const cancel = jest.fn(async () => undefined);
	const stream: Extract<ExportBodyStream, {ok: true}> = {
		ok: true,
		status: 200,
		read,
		cancel,
	};
	return {read, cancel, stream};
}

describe("handleRequestExport", () => {
	it("returns count 0 and the message when no part is kept", async () => {
		const {deps, request, fetchBody, getExportByName} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: "nothing to download",
			parts: [{format: "stl", href: "", size: 4, contentType: undefined}],
		});

		const listed = await requestExport({name: "Drawings"}, deps);

		expect(listed).toEqual({
			success: true,
			count: 0,
			files: [],
			message: "nothing to download",
		});
		expect(getExportByName).toHaveBeenCalledWith("session-1", "Drawings");
		expect(request).toHaveBeenCalledWith();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("fails when no part is kept and msg is missing", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [{format: "stl", href: "", size: 4, contentType: undefined}],
		});

		const listed = await requestExport({name: "Drawings"}, deps);

		expect(listed).toEqual({
			success: false,
			message: 'Export "Drawings" returned no files.',
		});
		expect(request).toHaveBeenCalledWith();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("fails when no part is kept and msg is empty", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: "",
			parts: [],
		});

		const listed = await requestExport({name: "Drawings"}, deps);

		expect(listed).toEqual({
			success: false,
			message: 'Export "Drawings" returned no files.',
		});
		expect(request).toHaveBeenCalledWith();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("lists kept parts in content order and drops an empty href", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 0,
					contentType: undefined,
				},
				{
					format: "step",
					href: "",
					size: 12,
					contentType: undefined,
				},
				{
					format: "3dm",
					href: "https://files.example/b",
					size: undefined,
					contentType: "model/3dm",
				},
			],
		});

		const listed = await requestExport({name: "Drawings"}, deps);

		expect(listed).toEqual({
			success: true,
			count: 2,
			files: [
				{name: "Drawings.stl", size: 0},
				{name: "Drawings.3dm", contentType: "model/3dm"},
			],
		});
		expect(request).toHaveBeenCalledWith();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("keeps a duplicate name and a case-sensitive suffix", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockResolvedValue({
			filename: "filestl",
			msg: undefined,
			parts: [
				{
					format: "",
					href: "https://files.example/a",
					size: 1,
					contentType: undefined,
				},
				{
					format: "stl",
					href: "https://files.example/b",
					size: 2,
					contentType: undefined,
				},
				{
					format: "STL",
					href: "https://files.example/c",
					size: 3,
					contentType: undefined,
				},
			],
		});

		const listed = await requestExport({name: "Drawings"}, deps);

		expect(listed).toEqual({
			success: true,
			count: 3,
			files: [
				{name: "filestl", size: 1},
				{name: "filestl", size: 2},
				{name: "filestl.STL", size: 3},
			],
		});
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("uses the export id when filename and name are empty", async () => {
		const {deps, request, fetchBody} = downloadDeps({
			id: "exp-9",
			name: "",
		});
		request.mockResolvedValue({
			filename: "",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 1,
					contentType: undefined,
				},
			],
		});

		const listed = await requestExport({name: "exp-9"}, deps);

		expect(listed).toEqual({
			success: true,
			count: 1,
			files: [{name: "exp-9.stl", size: 1}],
		});
		expect(request).toHaveBeenCalledWith();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("includes a non-empty message on a non-empty file list", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: "two sheets",
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 8,
					contentType: undefined,
				},
			],
		});

		const listed = await requestExport({name: "Drawings"}, deps);

		expect(listed).toEqual({
			success: true,
			count: 1,
			files: [{name: "Drawings.stl", size: 8}],
			message: "two sheets",
		});
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("requests a download export with no hidden flag on the handle", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 1,
					contentType: undefined,
				},
			],
		});

		const listed = await requestExport({name: "Drawings"}, deps);

		expect(listed).toEqual({
			success: true,
			count: 1,
			files: [{name: "Drawings.stl", size: 1}],
		});
		expect(request).toHaveBeenCalledWith();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("rejects an email export before request", async () => {
		const {deps, request, fetchBody, getExportByName} = downloadDeps({
			id: "exp-2",
			name: "Mail",
			type: "email",
		});

		const listed = await requestExport({name: "Mail"}, deps);

		expect(listed).toEqual({
			success: false,
			message: 'Export "Mail" is not a download export.',
		});
		expect(getExportByName).toHaveBeenCalledWith("session-1", "Mail");
		expect(request).not.toHaveBeenCalled();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("rejects a Shapeways export before request", async () => {
		const {deps, request, fetchBody} = downloadDeps({
			name: "Print",
			type: "shapeways",
		});

		const listed = await requestExport({name: "Print"}, deps);

		expect(listed).toEqual({
			success: false,
			message: 'Export "Print" is not a download export.',
		});
		expect(request).not.toHaveBeenCalled();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("fails when the export is missing and does not request", async () => {
		const {deps, request, fetchBody, getExportByName} = downloadDeps({
			found: false,
		});

		const listed = await requestExport({name: "Missing"}, deps);

		expect(listed).toEqual({
			success: false,
			message: 'Export "Missing" was not found.',
		});
		expect(getExportByName).toHaveBeenCalledWith("session-1", "Missing");
		expect(request).not.toHaveBeenCalled();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("uses the controller namespace when namespace is omitted", async () => {
		const {deps, getExportByName, request} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: "pending",
			parts: [],
		});

		const listed = await requestExport({name: "Drawings"}, deps);

		expect(listed).toEqual({
			success: true,
			count: 0,
			files: [],
			message: "pending",
		});
		expect(getExportByName).toHaveBeenCalledWith("session-1", "Drawings");
	});

	it("passes an empty namespace through", async () => {
		const {deps, getExportByName, request, fetchBody} = downloadDeps();

		const listed = await requestExport(
			{name: "Drawings", namespace: ""},
			deps,
		);

		expect(listed).toEqual({
			success: false,
			message: 'Export "Drawings" was not found.',
		});
		expect(getExportByName).toHaveBeenCalledWith("", "Drawings");
		expect(request).not.toHaveBeenCalled();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("returns the parser message for an empty name and does not look up", async () => {
		const {deps, request, fetchBody, getExportByName} = downloadDeps();

		const listed = await requestExport({name: ""}, deps);

		expect(listed).toEqual({success: false, message: EMPTY_NAME_MESSAGE});
		expect(getExportByName).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("returns the parser message for an unknown field and does not look up", async () => {
		const {deps, request, getExportByName} = downloadDeps();

		const listed = await requestExport(
			{name: "Drawings", extra: true},
			deps,
		);

		expect(listed).toEqual({
			success: false,
			message: UNKNOWN_FIELD_MESSAGE,
		});
		expect(getExportByName).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
	});

	it("hides a request error that contains a URL", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockRejectedValue(new Error("https://files.example/secret"));

		const listed = await requestExport({name: "Drawings"}, deps);

		expect(listed).toEqual({
			success: false,
			message: "Export request failed.",
		});
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("keeps a request error message that is not a URL", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockRejectedValue(new Error("quota exceeded"));

		const listed = await requestExport({name: "Drawings"}, deps);

		expect(listed).toEqual({success: false, message: "quota exceeded"});
		expect(request).toHaveBeenCalledWith();
		expect(fetchBody).not.toHaveBeenCalled();
	});
});

describe("handleGetDownloadExportFile", () => {
	it("fails when the index is past the kept list", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 4,
					contentType: undefined,
				},
			],
		});

		const file = await readExportFile({name: "Drawings", index: 1}, deps);

		expect(file).toEqual({
			success: false,
			message: "Export file index 1 is out of range.",
		});
		expect(request).toHaveBeenCalledWith();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("uses the index message when the kept list is empty and msg is set", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: "nothing to download",
			parts: [],
		});

		const file = await readExportFile({name: "Drawings", index: 0}, deps);

		expect(file).toEqual({
			success: false,
			message: "Export file index 0 is out of range.",
		});
		expect(request).toHaveBeenCalledWith();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("refuses a known size above maximumBytes without fetching", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 10,
					contentType: undefined,
				},
			],
		});

		const file = await readExportFile(
			{name: "Drawings", index: 0, maximumBytes: 4},
			deps,
		);

		expect(file).toEqual({
			success: false,
			message: "Export file is 10 bytes, above the maximum of 4.",
		});
		expect(request).toHaveBeenCalledWith();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("returns a known size equal to maximumBytes without measuring the body", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		const {read, cancel, stream} = bodyStream([Uint8Array.of(1, 2, 3, 4)]);
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 2,
					contentType: undefined,
				},
			],
		});
		fetchBody.mockResolvedValue(stream);

		const file = await readExportFile(
			{name: "Drawings", index: 0, maximumBytes: 2},
			deps,
		);

		expect(file).toEqual({
			success: true,
			name: "Drawings.stl",
			contents: "AQIDBA==",
		});
		expect(fetchBody).toHaveBeenCalledWith("https://files.example/a");
		expect(read).toHaveBeenCalledTimes(2);
		expect(cancel).not.toHaveBeenCalled();
	});

	it("returns the whole body when maximumBytes is omitted", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		const {stream} = bodyStream([Uint8Array.of(1, 2)]);
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 2,
					contentType: undefined,
				},
			],
		});
		fetchBody.mockResolvedValue(stream);

		const file = await readExportFile({name: "Drawings", index: 0}, deps);

		expect(file).toEqual({
			success: true,
			name: "Drawings.stl",
			contents: "AQI=",
		});
		expect(request).toHaveBeenCalledWith();
		expect(fetchBody).toHaveBeenCalledWith("https://files.example/a");
	});

	it("stops an unknown size once the counted bytes exceed maximumBytes", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		const read = jest
			.fn<Promise<Uint8Array | null>, []>()
			.mockResolvedValueOnce(Uint8Array.of(1, 2, 3))
			.mockResolvedValueOnce(Uint8Array.of(4, 5))
			.mockResolvedValueOnce(Uint8Array.of(9));
		const cancel = jest.fn(async () => undefined);
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: undefined,
					contentType: undefined,
				},
			],
		});
		fetchBody.mockResolvedValue({ok: true, status: 200, read, cancel});

		const file = await readExportFile(
			{name: "Drawings", index: 0, maximumBytes: 4},
			deps,
		);

		expect(file).toEqual({
			success: false,
			message: "Export file exceeded the maximum of 4 bytes.",
		});
		expect(fetchBody).toHaveBeenCalledWith("https://files.example/a");
		expect(read).toHaveBeenCalledTimes(2);
		expect(cancel).toHaveBeenCalledTimes(1);
	});

	it("returns an unknown size that stays within maximumBytes", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		const {read, stream} = bodyStream([Uint8Array.of(1, 2, 3, 4)]);
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: undefined,
					contentType: undefined,
				},
			],
		});
		fetchBody.mockResolvedValue(stream);

		const file = await readExportFile(
			{name: "Drawings", index: 0, maximumBytes: 4},
			deps,
		);

		expect(file).toEqual({
			success: true,
			name: "Drawings.stl",
			contents: "AQIDBA==",
		});
		expect(read).toHaveBeenCalledTimes(2);
		expect(fetchBody).toHaveBeenCalledTimes(1);
	});

	it("fetches only the kept part at index 1", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		const {stream} = bodyStream([Uint8Array.of(1, 2)]);
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 2,
					contentType: undefined,
				},
				{
					format: "step",
					href: "",
					size: 9,
					contentType: undefined,
				},
				{
					format: "3dm",
					href: "https://files.example/b",
					size: 2,
					contentType: undefined,
				},
			],
		});
		fetchBody.mockResolvedValue(stream);

		const file = await readExportFile({name: "Drawings", index: 1}, deps);

		expect(file).toEqual({
			success: true,
			name: "Drawings.3dm",
			contents: "AQI=",
		});
		expect(fetchBody).toHaveBeenCalledTimes(1);
		expect(fetchBody).toHaveBeenCalledWith("https://files.example/b");
	});

	it("includes contentType when the part has one", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		const {stream} = bodyStream([Uint8Array.of(0x66)]);
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "3dm",
					href: "https://files.example/b",
					size: 1,
					contentType: "model/3dm",
				},
			],
		});
		fetchBody.mockResolvedValue(stream);

		const file = await readExportFile({name: "Drawings", index: 0}, deps);

		expect(file).toEqual({
			success: true,
			name: "Drawings.3dm",
			contents: "Zg==",
			contentType: "model/3dm",
		});
	});

	it("omits contentType when the part does not have one", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		const {stream} = bodyStream([Uint8Array.of(0x66)]);
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 1,
					contentType: "",
				},
			],
		});
		fetchBody.mockResolvedValue(stream);

		const file = await readExportFile({name: "Drawings", index: 0}, deps);

		expect(file).toEqual({
			success: true,
			name: "Drawings.stl",
			contents: "Zg==",
		});
	});

	it("returns an empty contents string when the file has no bytes", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		const {read, stream} = bodyStream([]);
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 0,
					contentType: undefined,
				},
			],
		});
		fetchBody.mockResolvedValue(stream);

		const file = await readExportFile({name: "Drawings", index: 0}, deps);

		expect(file).toEqual({
			success: true,
			name: "Drawings.stl",
			contents: "",
		});
		expect(read).toHaveBeenCalledTimes(1);
		expect(fetchBody).toHaveBeenCalledWith("https://files.example/a");
	});

	it("encodes one byte 0x66 as Zg==", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		const {stream} = bodyStream([Uint8Array.of(0x66)]);
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: undefined,
					contentType: undefined,
				},
			],
		});
		fetchBody.mockResolvedValue(stream);

		const file = await readExportFile({name: "Drawings", index: 0}, deps);

		expect(file).toEqual({
			success: true,
			name: "Drawings.stl",
			contents: "Zg==",
		});
		expect(fetchBody).toHaveBeenCalledTimes(1);
	});

	it("returns the status when the download response is not ok", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: undefined,
					contentType: undefined,
				},
			],
		});
		fetchBody.mockResolvedValue({ok: false, status: 403});

		const file = await readExportFile({name: "Drawings", index: 0}, deps);

		expect(file).toEqual({
			success: false,
			message: "Export file download failed (403).",
		});
		expect(fetchBody).toHaveBeenCalledWith("https://files.example/a");
	});

	it("hides a fetch error that contains a URL", async () => {
		const {deps, request, fetchBody} = downloadDeps();
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: undefined,
					contentType: undefined,
				},
			],
		});
		fetchBody.mockRejectedValue(new Error("https://files.example/a"));

		const file = await readExportFile({name: "Drawings", index: 0}, deps);

		expect(file).toEqual({
			success: false,
			message: "Export file download failed.",
		});
	});

	it("returns the parser message for an empty name and does not request", async () => {
		const {deps, request, fetchBody, getExportByName} = downloadDeps();

		const file = await readExportFile({name: "", index: 0}, deps);

		expect(file).toEqual({success: false, message: EMPTY_NAME_MESSAGE});
		expect(getExportByName).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("returns the parser message for a non-integer index and does not request", async () => {
		const {deps, request, getExportByName} = downloadDeps();

		const file = await readExportFile({name: "Drawings", index: 1.5}, deps);

		expect(file).toEqual({
			success: false,
			message: NON_INTEGER_INDEX_MESSAGE,
		});
		expect(getExportByName).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
	});

	it("returns the parser message for a negative index and does not request", async () => {
		const {deps, request, getExportByName} = downloadDeps();

		const file = await readExportFile({name: "Drawings", index: -1}, deps);

		expect(file).toEqual({
			success: false,
			message: NEGATIVE_INDEX_MESSAGE,
		});
		expect(getExportByName).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
	});

	it("returns the parser message for a non-integer maximumBytes and does not request", async () => {
		const {deps, request, getExportByName} = downloadDeps();

		const file = await readExportFile(
			{name: "Drawings", index: 0, maximumBytes: 1.5},
			deps,
		);

		expect(file).toEqual({
			success: false,
			message: NON_INTEGER_MAXIMUM_MESSAGE,
		});
		expect(getExportByName).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
	});

	it("returns the parser message for a negative maximumBytes and does not request", async () => {
		const {deps, request, getExportByName} = downloadDeps();

		const file = await readExportFile(
			{name: "Drawings", index: 0, maximumBytes: -1},
			deps,
		);

		expect(file).toEqual({
			success: false,
			message: NEGATIVE_MAXIMUM_MESSAGE,
		});
		expect(getExportByName).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
	});

	it("returns the parser message for an unknown field and does not request", async () => {
		const {deps, request, getExportByName} = downloadDeps();

		const file = await readExportFile(
			{name: "Drawings", index: 0, extra: true},
			deps,
		);

		expect(file).toEqual({
			success: false,
			message: UNKNOWN_FIELD_MESSAGE,
		});
		expect(getExportByName).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
	});
});

const LIST_NAME_FIELD_MESSAGE = `[
  {
    "code": "unrecognized_keys",
    "keys": [
      "name"
    ],
    "path": [],
    "message": "Unrecognized key: \\"name\\""
  }
]`;

describe("handleListExportDefinitions", () => {
	it("lists the exposed download and does not request or fetch", async () => {
		const {deps, request, fetchBody, getExportByName, listExports} =
			downloadDeps({displayname: undefined});

		const listed = await handleListExportDefinitions(
			{},
			listSettings,
			deps,
		);

		expect(listed).toEqual({
			exports: [
				{
					id: "exp-1",
					name: "Drawings",
					namespace: "session-1",
					type: "download",
				},
			],
		});
		expect(listExports).toHaveBeenCalledTimes(1);
		expect(listExports).toHaveBeenCalledWith("session-1");
		expect(getExportByName).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("returns an empty export list and a star error for an unknown field", async () => {
		const {deps, request, fetchBody} = downloadDeps();

		const listed = await handleListExportDefinitions(
			{name: "Drawings"},
			listSettings,
			deps,
		);

		expect(listed).toEqual({
			exports: [],
			errors: [{name: "*", message: LIST_NAME_FIELD_MESSAGE}],
		});
		expect(request).not.toHaveBeenCalled();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("excludes a hidden download by default and does not request it", async () => {
		const {deps, request, fetchBody} = downloadDeps({hidden: true});

		const listed = await handleListExportDefinitions(
			{},
			listSettings,
			deps,
		);
		const requested = await requestExport({name: "Drawings"}, deps);

		expect(listed).toEqual({exports: []});
		expect(requested).toEqual({
			success: false,
			message: 'Export "Drawings" was not found.',
		});
		expect(request).not.toHaveBeenCalled();
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("lists a hidden download when hidden is include", async () => {
		const {deps, request} = downloadDeps({hidden: true});

		const listed = await handleListExportDefinitions(
			{},
			{
				name: GenericToolName.ListExportDefinitions,
				filter: {hidden: "include"},
			},
			deps,
		);

		expect(listed).toEqual({
			exports: [
				{
					id: "exp-1",
					name: "Drawings",
					namespace: "session-1",
					type: "download",
				},
			],
		});
		expect(request).not.toHaveBeenCalled();
	});

	it("lets an explicit export list name a hidden download and ignore the hidden filter", async () => {
		const {deps, request, fetchBody} = downloadDeps({
			hidden: true,
			displayname: "Sheets",
			exports: [
				{
					id: "mail",
					name: "Mail",
					type: "email",
					hidden: false,
				},
				{
					id: "exp-1",
					name: "Drawings",
					displayname: "Sheets",
					type: "download",
					hidden: true,
				},
			],
		});
		request.mockResolvedValue({
			filename: "Drawings",
			msg: undefined,
			parts: [
				{
					format: "stl",
					href: "https://files.example/a",
					size: 1,
					contentType: undefined,
				},
			],
		});
		const settings: ListExportDefinitionsToolSettings = {
			name: GenericToolName.ListExportDefinitions,
			exports: [
				{name: "Mail"},
				{name: "Sheets", description: "shop drawings"},
				{name: "Sheets"},
			],
			filter: {hidden: "exclude"},
		};

		const listed = await handleListExportDefinitions({}, settings, deps);
		const requested = await handleRequestExport(
			{name: "Sheets"},
			settings,
			deps,
		);

		expect(listed).toEqual({
			exports: [
				{
					id: "exp-1",
					name: "Drawings",
					namespace: "session-1",
					type: "download",
					displayname: "Sheets",
					description: "shop drawings",
				},
				{
					id: "exp-1",
					name: "Drawings",
					namespace: "session-1",
					type: "download",
					displayname: "Sheets",
				},
			],
		});
		expect(requested).toEqual({
			success: true,
			count: 1,
			files: [{name: "Drawings.stl", size: 1}],
		});
		expect(request).toHaveBeenCalledTimes(1);
		expect(fetchBody).not.toHaveBeenCalled();
	});

	it("matches an explicit ref by id before an earlier name", async () => {
		const {deps} = downloadDeps({
			exports: [
				{
					id: "decoy",
					name: "Target",
					type: "download",
					hidden: false,
				},
				{
					id: "Target",
					name: "Real",
					type: "download",
					hidden: true,
				},
			],
		});

		const listed = await handleListExportDefinitions(
			{},
			{
				name: GenericToolName.ListExportDefinitions,
				exports: [{name: "Target"}],
				filter: {hidden: "exclude"},
			},
			deps,
		);

		expect(listed).toEqual({
			exports: [
				{
					id: "Target",
					name: "Real",
					namespace: "session-1",
					type: "download",
				},
			],
		});
	});

	it("yields no exports from an explicit empty list", async () => {
		const {deps, request} = downloadDeps();
		const settings: ListExportDefinitionsToolSettings = {
			name: GenericToolName.ListExportDefinitions,
			exports: [],
		};

		const listed = await handleListExportDefinitions({}, settings, deps);
		const requested = await handleRequestExport(
			{name: "Drawings"},
			settings,
			deps,
		);

		expect(listed).toEqual({exports: []});
		expect(requested).toEqual({
			success: false,
			message: 'Export "Drawings" was not found.',
		});
		expect(request).not.toHaveBeenCalled();
	});

	it("does not list an email export and does not request it", async () => {
		const {deps, request, fetchBody, getExportByName} = downloadDeps({
			id: "exp-2",
			name: "Mail",
			type: "email",
			exports: [
				{
					id: "exp-2",
					name: "Mail",
					type: "email",
					hidden: false,
				},
				{
					id: "print",
					name: "Print",
					type: "shapeways",
					hidden: false,
				},
				{
					id: "mystery",
					name: "Mystery",
					type: "unknown",
					hidden: false,
				},
			],
		});

		const listed = await handleListExportDefinitions(
			{},
			listSettings,
			deps,
		);
		const requested = await requestExport({name: "Mail"}, deps);

		expect(listed).toEqual({exports: []});
		expect(requested).toEqual({
			success: false,
			message: 'Export "Mail" is not a download export.',
		});
		expect(getExportByName).toHaveBeenCalledWith("session-1", "Mail");
		expect(request).not.toHaveBeenCalled();
		expect(fetchBody).not.toHaveBeenCalled();
	});
});
