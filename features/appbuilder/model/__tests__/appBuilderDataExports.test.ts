import {
	isAppBuilderDataExport,
	registerAppBuilderDataExport,
} from "../appBuilderDataExports";

describe("appBuilderDataExports", () => {
	it("matches a registered export by id, per session", () => {
		registerAppBuilderDataExport("s1", "abc");

		expect(isAppBuilderDataExport("s1", {id: "abc"})).toBe(true);
		expect(isAppBuilderDataExport("s1", {id: "other"})).toBe(false);
		expect(isAppBuilderDataExport("s1", {})).toBe(false);
		expect(isAppBuilderDataExport("s2", {id: "abc"})).toBe(false);
		expect(isAppBuilderDataExport(undefined, {id: "abc"})).toBe(false);
	});
});
