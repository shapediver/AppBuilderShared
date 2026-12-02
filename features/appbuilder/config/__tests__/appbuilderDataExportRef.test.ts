import {
	getAppBuilderDataExportRef,
	isAppBuilderDataExportRef,
} from "../appbuilderDataExportRef";

const ref = {type: "exportRef", export: {name: "3f9c"}, size: 812345};

describe("isAppBuilderDataExportRef", () => {
	it("accepts a valid reference", () => {
		expect(isAppBuilderDataExportRef(ref)).toBe(true);
	});

	it("rejects App Builder data", () => {
		expect(
			isAppBuilderDataExportRef({version: "1.0", containers: []}),
		).toBe(false);
	});

	it.each([
		["undefined", undefined],
		["a string", "exportRef"],
		["another type", {...ref, type: "other"}],
		["a missing export", {type: "exportRef", size: 1}],
		["an empty export name", {...ref, export: {name: ""}}],
		["a missing size", {type: "exportRef", export: {name: "x"}}],
		["a size that is not a number", {...ref, size: "1"}],
	])("rejects %s", (_label, value) => {
		expect(isAppBuilderDataExportRef(value)).toBe(false);
	});
});

describe("getAppBuilderDataExportRef", () => {
	it("returns the reference from an object", () => {
		expect(getAppBuilderDataExportRef(ref)).toEqual(ref);
	});

	it("returns the reference from a JSON string", () => {
		expect(getAppBuilderDataExportRef(JSON.stringify(ref))).toEqual(ref);
	});

	it("returns undefined for App Builder JSON and invalid JSON", () => {
		expect(
			getAppBuilderDataExportRef(
				JSON.stringify({version: "1.0", containers: []}),
			),
		).toBeUndefined();
		expect(getAppBuilderDataExportRef("{not json")).toBeUndefined();
		expect(getAppBuilderDataExportRef(undefined)).toBeUndefined();
	});

	it("does not parse long strings", () => {
		const parse = jest.spyOn(JSON, "parse");
		const long = JSON.stringify({...ref, padding: "x".repeat(5000)});
		expect(getAppBuilderDataExportRef(long)).toBeUndefined();
		expect(parse).not.toHaveBeenCalled();
		parse.mockRestore();
	});
});
