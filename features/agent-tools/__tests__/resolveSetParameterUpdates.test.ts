import type {IShapeDiverParameter} from "@AppBuilderLib/entities/parameter/config/parameter";
import {ResParameterType} from "@shapediver/sdk.geometry-api-sdk-v2";
import {applyParameterUpdates} from "../lib/resolveSetParameterUpdates";

function param(
	id: string,
	opts: {
		name?: string;
		displayname?: string;
		type?: ResParameterType;
		uiValue?: unknown;
		max?: number;
		settings?: unknown;
		isValid?: (value: unknown, throwOnError?: boolean) => boolean;
	} = {},
): IShapeDiverParameter<unknown> {
	return {
		definition: {
			id,
			name: opts.name ?? id,
			displayname: opts.displayname,
			type: opts.type ?? ResParameterType.FLOAT,
			hidden: false,
			defval: 0,
			min: 0,
			max: opts.max ?? 100,
			...(opts.settings !== undefined ? {settings: opts.settings} : {}),
		},
		state: {uiValue: opts.uiValue ?? 1},
		actions: {isValid: opts.isValid ?? (() => true)},
		acceptRejectMode: false,
	} as unknown as IShapeDiverParameter<unknown>;
}

const getParametersFor =
	(paramsByNamespace: Record<string, IShapeDiverParameter<unknown>[]>) =>
	(ns: string) =>
		paramsByNamespace[ns] ?? [];

describe("applyParameterUpdates", () => {
	const defaultNamespace = "c";
	let batchUpdate: jest.Mock;

	beforeEach(() => {
		batchUpdate = jest.fn().mockResolvedValue(undefined);
	});

	it("unknown name: error, empty applied, no batch", async () => {
		const name = "missing";
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [param("width")]}),
			[{name, value: 10}],
			batchUpdate,
		);

		expect(result.applied).toEqual([]);
		expect(result.errors).toEqual([
			{
				name,
				message: `Parameter with id/name/displayname "${name}" does not exist.`,
			},
		]);
		expect(batchUpdate).not.toHaveBeenCalled();
	});

	it("duplicate param id: second update refused", async () => {
		const width = param("width", {name: "Width"});
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [width]}),
			[
				{name: "Width", value: 20},
				{name: "width", value: 30},
			],
			batchUpdate,
		);

		expect(result.errors).toEqual([
			{
				name: "width",
				message: 'Refusing to update parameter "width" twice.',
			},
		]);
		expect(result.applied).toEqual(["width"]);
		expect(batchUpdate).toHaveBeenCalledTimes(1);
	});

	it("unsupported type: WebMCP error, no batch", async () => {
		const upload = param("drawing-1", {
			name: "Sketch",
			type: ResParameterType.DRAWING,
		});
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [upload]}),
			[{name: "Sketch", value: "x"}],
			batchUpdate,
		);

		expect(result.applied).toEqual([]);
		expect(result.errors).toHaveLength(1);
		expect(result.errors[0].name).toBe("Sketch");
		expect(result.errors[0].message).toContain(
			"is not supported for setting via agent tools.",
		);
		expect(batchUpdate).not.toHaveBeenCalled();
	});

	it("valid update: batch keyed by namespace and param id", async () => {
		const width = param("width", {name: "Width"});
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [width]}),
			[{name: "Width", value: 42}],
			batchUpdate,
		);

		expect(result.applied).toContain("width");
		expect(result.errors).toEqual([]);
		expect(batchUpdate).toHaveBeenCalledWith({
			[defaultNamespace]: {width: 42},
		});
	});

	it("mixed valid and invalid: valid applied, errors listed", async () => {
		const width = param("width", {name: "Width"});
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [width]}),
			[
				{name: "Width", value: 42},
				{name: "missing", value: 1},
			],
			batchUpdate,
		);

		expect(result.applied).toEqual(["width"]);
		expect(result.errors).toEqual([
			{
				name: "missing",
				message:
					'Parameter with id/name/displayname "missing" does not exist.',
			},
		]);
		expect(batchUpdate).toHaveBeenCalledWith({
			[defaultNamespace]: {width: 42},
		});
	});

	it("updateMode complete writes nothing when any update fails", async () => {
		const width = param("width", {name: "Width"});
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [width]}),
			[
				{name: "Width", value: 42},
				{name: "missing", value: 1},
			],
			batchUpdate,
			"complete",
		);

		expect(result.applied).toEqual([]);
		expect(result.errors).toEqual([
			{
				name: "missing",
				message:
					'Parameter with id/name/displayname "missing" does not exist.',
			},
		]);
		expect(batchUpdate).not.toHaveBeenCalled();
	});

	it("sessionId uses that namespace getParameters, not default", async () => {
		const defaultParam = param("width", {name: "Width"});
		const otherParam = param("height", {name: "Height"});
		const getParameters = jest.fn((ns: string) => {
			if (ns === defaultNamespace) {
				return [defaultParam];
			}
			if (ns === "other") {
				return [otherParam];
			}
			return [];
		});

		const result = await applyParameterUpdates(
			defaultNamespace,
			getParameters,
			[{name: "Height", sessionId: "other", value: 55}],
			batchUpdate,
		);

		expect(getParameters).toHaveBeenCalledWith("other");
		expect(getParameters).not.toHaveBeenCalledWith(defaultNamespace);
		expect(result.applied).toEqual(["height"]);
		expect(batchUpdate).toHaveBeenCalledWith({
			other: {height: 55},
		});
	});

	it("stores a file id or empty string and rejects any other file value", async () => {
		const fileId = "11111111-1111-4111-8111-111111111111";
		const file = param("file-1", {
			name: "Upload",
			type: ResParameterType.FILE,
		});
		const cleared = param("file-2", {
			name: "Clear",
			type: ResParameterType.FILE,
		});
		const rejected = param("file-3", {
			name: "Bad",
			type: ResParameterType.FILE,
		});
		const width = param("width", {
			name: "Width",
			type: ResParameterType.FLOAT,
		});
		const label = param("label", {
			name: "Label",
			type: ResParameterType.STRING,
		});
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({
				[defaultNamespace]: [file, cleared, rejected, width, label],
			}),
			[
				{name: "Upload", value: fileId},
				{name: "Clear", value: ""},
				{name: "Bad", value: "not-a-file-id"},
				{name: "Width", value: 42},
				{name: "Label", value: "oak"},
			],
			batchUpdate,
		);

		expect(result.errors).toEqual([
			{
				name: "Bad",
				message:
					'Value "not-a-file-id" is not valid for parameter "Bad" (File). Use a file id or "".',
			},
		]);
		expect(result.applied).toEqual(["file-1", "file-2", "width", "label"]);
		expect(batchUpdate).toHaveBeenCalledWith({
			[defaultNamespace]: {
				"file-1": fileId,
				"file-2": "",
				width: 42,
				label: "oak",
			},
		});
	});
});

describe("applyParameterUpdates thread files", () => {
	const defaultNamespace = "c";
	const url = "https://files.example/a";
	let batchUpdate: jest.Mock;

	beforeEach(() => {
		batchUpdate = jest.fn().mockResolvedValue(undefined);
	});

	function stringParam(
		id: string,
		name: string,
		extra: {max?: number; isValid?: (value: unknown) => boolean} = {},
	) {
		return param(id, {
			name,
			type: ResParameterType.STRING,
			max: extra.max,
			isValid: extra.isValid,
		});
	}

	it("stores the https URL from the resolver and omits it from the result", async () => {
		const resolveThreadFileUrl = jest.fn(async () => url);
		const image = stringParam("image", "ImageUrl");
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [image]}),
			[
				{
					name: "ImageUrl",
					value: {threadFile: "/outputs/render.png"},
				},
			],
			batchUpdate,
			"partial",
			{resolveThreadFileUrl},
		);

		expect(resolveThreadFileUrl).toHaveBeenCalledTimes(1);
		expect(resolveThreadFileUrl).toHaveBeenCalledWith("/outputs/render.png");
		expect(result).toEqual({applied: ["image"], errors: []});
		expect(JSON.stringify(result)).not.toContain(url);
		expect(batchUpdate).toHaveBeenCalledTimes(1);
		expect(batchUpdate).toHaveBeenCalledWith({
			[defaultNamespace]: {image: url},
		});
	});

	it("does not mint when a File parameter is given threadFile", async () => {
		const resolveThreadFileUrl = jest.fn(async () => url);
		const file = param("file-1", {
			name: "Upload",
			type: ResParameterType.FILE,
		});
		const title = stringParam("title", "Title");
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [file, title]}),
			[
				{
					name: "Upload",
					value: {threadFile: "/outputs/render.png"},
				},
				{name: "Title", value: "Side chair"},
			],
			batchUpdate,
			"partial",
			{resolveThreadFileUrl},
		);

		expect(resolveThreadFileUrl).not.toHaveBeenCalled();
		expect(result.applied).toEqual(["title"]);
		expect(result.errors).toEqual([
			{
				name: "Upload",
				message:
					'Value {"threadFile":"/outputs/render.png"} is not valid for parameter "Upload" (File). Use upload_file_parameter, then set a file id or "".',
			},
		]);
		expect(batchUpdate).toHaveBeenCalledTimes(1);
		expect(batchUpdate).toHaveBeenCalledWith({
			[defaultNamespace]: {title: "Side chair"},
		});
	});

	it("stores a path string as that string and does not mint", async () => {
		const resolveThreadFileUrl = jest.fn(async () => url);
		const title = stringParam("title", "Title");
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [title]}),
			[{name: "Title", value: "/outputs/render.png"}],
			batchUpdate,
			"partial",
			{resolveThreadFileUrl},
		);

		expect(resolveThreadFileUrl).not.toHaveBeenCalled();
		expect(result).toEqual({applied: ["title"], errors: []});
		expect(batchUpdate).toHaveBeenCalledTimes(1);
		expect(batchUpdate).toHaveBeenCalledWith({
			[defaultNamespace]: {title: "/outputs/render.png"},
		});
	});

	it("omits a row whose resolver throws and still writes the sibling string", async () => {
		const resolveThreadFileUrl = jest.fn(async (path: string) => {
			throw new Error(`File '${path}' not found`);
		});
		const image = stringParam("image", "ImageUrl");
		const title = stringParam("title", "Title");
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [image, title]}),
			[
				{
					name: "ImageUrl",
					value: {threadFile: "/outputs/render.png"},
				},
				{name: "Title", value: "Side chair"},
			],
			batchUpdate,
			"partial",
			{resolveThreadFileUrl},
		);

		expect(result).toEqual({
			applied: ["title"],
			errors: [
				{
					name: "ImageUrl",
					message: "File '/outputs/render.png' not found",
				},
			],
		});
		expect(JSON.stringify(result)).not.toContain("https://");
		expect(batchUpdate).toHaveBeenCalledTimes(1);
		expect(batchUpdate).toHaveBeenCalledWith({
			[defaultNamespace]: {title: "Side chair"},
		});
	});

	it("stores the full https URL when definition.max is 8", async () => {
		expect(url.length).toBeGreaterThan(8);
		const seen: unknown[] = [];
		const resolveThreadFileUrl = jest.fn(async () => url);
		const image = stringParam("image", "ImageUrl", {
			max: 8,
			isValid: (value) => {
				seen.push(value);
				return true;
			},
		});
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [image]}),
			[
				{
					name: "ImageUrl",
					value: {threadFile: "/outputs/render.png"},
				},
			],
			batchUpdate,
			"partial",
			{resolveThreadFileUrl},
		);

		expect(seen).toEqual([url]);
		expect(result).toEqual({applied: ["image"], errors: []});
		expect(batchUpdate).toHaveBeenCalledTimes(1);
		expect(batchUpdate).toHaveBeenCalledWith({
			[defaultNamespace]: {image: url},
		});
	});

	it("stores nothing and does not batch when no resolver is registered", async () => {
		const image = stringParam("image", "ImageUrl");
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [image]}),
			[
				{
					name: "ImageUrl",
					value: {threadFile: "/outputs/render.png"},
				},
			],
			batchUpdate,
		);

		expect(result).toEqual({
			applied: [],
			errors: [
				{
					name: "ImageUrl",
					message:
						'Thread file URLs are not available for "/outputs/render.png".',
				},
			],
		});
		expect(batchUpdate).not.toHaveBeenCalled();
	});

	it("does not mint in complete mode when another row fails first", async () => {
		const resolveThreadFileUrl = jest.fn(async () => url);
		const image = stringParam("image", "ImageUrl");
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [image]}),
			[
				{
					name: "ImageUrl",
					value: {threadFile: "/outputs/render.png"},
				},
				{name: "missing", value: 1},
			],
			batchUpdate,
			"complete",
			{resolveThreadFileUrl},
		);

		expect(resolveThreadFileUrl).not.toHaveBeenCalled();
		expect(result.applied).toEqual([]);
		expect(result.errors.map((error) => error.name)).toEqual(["missing"]);
		expect(batchUpdate).not.toHaveBeenCalled();
	});

	it("does not store a non-https URL and does not put that URL in the error", async () => {
		const httpUrl = "http://files.example/secret";
		const resolveThreadFileUrl = jest.fn(async () => httpUrl);
		const image = stringParam("image", "ImageUrl");
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [image]}),
			[
				{
					name: "ImageUrl",
					value: {threadFile: "/outputs/render.png"},
				},
			],
			batchUpdate,
			"partial",
			{resolveThreadFileUrl},
		);

		expect(result.applied).toEqual([]);
		expect(result.errors[0]?.message).toContain("/outputs/render.png");
		expect(result.errors[0]?.message).not.toContain(httpUrl);
		expect(result.errors[0]?.message).not.toContain("http://");
		expect(batchUpdate).not.toHaveBeenCalled();
	});

	it("omits a URL isValid rejects and names the path instead", async () => {
		const resolveThreadFileUrl = jest.fn(async () => url);
		const image = stringParam("image", "ImageUrl", {
			isValid: () => false,
		});
		const title = stringParam("title", "Title");
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [image, title]}),
			[
				{
					name: "ImageUrl",
					value: {threadFile: "/outputs/render.png"},
				},
				{name: "Title", value: "Side chair"},
			],
			batchUpdate,
			"partial",
			{resolveThreadFileUrl},
		);

		expect(result.applied).toEqual(["title"]);
		expect(result.errors).toEqual([
			{
				name: "ImageUrl",
				message:
					'Download URL was rejected for parameter "ImageUrl" (/outputs/render.png).',
			},
		]);
		expect(JSON.stringify(result)).not.toContain(url);
		expect(batchUpdate).toHaveBeenCalledTimes(1);
		expect(batchUpdate).toHaveBeenCalledWith({
			[defaultNamespace]: {title: "Side chair"},
		});
	});

	it("does not mint a selection parameter", async () => {
		const resolveThreadFileUrl = jest.fn(async () => url);
		const selection = param("sel", {
			name: "Pick",
			type: ResParameterType.INTERACTION,
			settings: {type: "selection"},
		});
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [selection]}),
			[{name: "Pick", value: {threadFile: "/outputs/render.png"}}],
			batchUpdate,
			"partial",
			{resolveThreadFileUrl},
		);

		expect(resolveThreadFileUrl).not.toHaveBeenCalled();
		expect(result.applied).toEqual([]);
		expect(result.errors[0]?.message).toContain("String");
		expect(result.errors[0]?.message).toContain("/outputs/render.png");
		expect(batchUpdate).not.toHaveBeenCalled();
	});

	it("drops a resolver error that contains a URL and still names the path", async () => {
		const resolveThreadFileUrl = jest.fn(async () => {
			throw new Error(url);
		});
		const image = stringParam("image", "ImageUrl");
		const result = await applyParameterUpdates(
			defaultNamespace,
			getParametersFor({[defaultNamespace]: [image]}),
			[
				{
					name: "ImageUrl",
					value: {threadFile: "/outputs/render.png"},
				},
			],
			batchUpdate,
			"partial",
			{resolveThreadFileUrl},
		);

		expect(result.applied).toEqual([]);
		expect(result.errors[0]?.message).toContain("/outputs/render.png");
		expect(result.errors[0]?.message).not.toContain(url);
		expect(batchUpdate).not.toHaveBeenCalled();
	});
});
