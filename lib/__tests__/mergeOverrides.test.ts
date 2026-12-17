import {applyOverrides} from "../mergeOverrides";

describe("applyOverrides settings.resettable", () => {
	it("merges overrides.settings.resettable onto definition.settings", () => {
		const result = applyOverrides(
			{id: "p1", settings: {step: 0.1}},
			{settings: {resettable: true}},
		);
		expect(result.settings).toEqual({step: 0.1, resettable: true});
		expect(result.resettable).toBeUndefined();
	});

	it("sets settings when definition has none", () => {
		const result = applyOverrides(
			{id: "p1"},
			{settings: {resettable: true}},
		);
		expect(result.settings).toEqual({resettable: true});
	});
});

type Def = {id: string; settings?: Record<string, unknown>};

describe("applyOverrides nullable interaction colors (SS-10948)", () => {
	const colorKeys = [
		"draggingColor",
		"availableColor",
		"hoverColor",
		"selectionColor",
	];

	it("keeps null colors absent from the base and applies other overrides", () => {
		const definition: Def = {
			id: "p1",
			settings: {
				type: "dragging",
				props: {objects: ["a", "b"], hover: true},
			},
		};
		const overrides: Partial<Def> = {
			settings: {
				props: {
					draggingColor: null,
					availableColor: null,
					hoverColor: "#ff0000",
				},
			},
		};
		expect(applyOverrides(definition, overrides).settings).toEqual({
			type: "dragging",
			props: {
				objects: ["a", "b"],
				hover: true,
				draggingColor: null,
				availableColor: null,
				hoverColor: "#ff0000",
			},
		});
	});

	it.each(colorKeys)("keeps null %s when absent from the base", (key) => {
		const definition: Def = {id: "p1", settings: {props: {hover: true}}};
		const overrides: Partial<Def> = {settings: {props: {[key]: null}}};
		const props = (
			applyOverrides(definition, overrides).settings as {
				props: Record<string, unknown>;
			}
		).props;
		expect(props).toHaveProperty(key, null);
		expect(props.hover).toBe(true);
	});

	it.each(colorKeys)("replaces an existing object %s with null", (key) => {
		const definition: Def = {
			id: "p1",
			settings: {props: {[key]: {r: 1}, hover: true}},
		};
		const overrides: Partial<Def> = {settings: {props: {[key]: null}}};
		const props = (
			applyOverrides(definition, overrides).settings as {
				props: Record<string, unknown>;
			}
		).props;
		expect(props).toHaveProperty(key, null);
		expect(props.hover).toBe(true);
	});

	it("still removes other keys when overridden with null", () => {
		const definition: Def = {
			id: "p1",
			settings: {min: 1, props: {hover: true, objects: []}},
		};
		const overrides: Partial<Def> = {
			settings: {min: null, props: {hover: null}},
		};
		const result = applyOverrides(definition, overrides);
		expect(result.settings).toEqual({props: {objects: []}});
		expect(result.settings).not.toHaveProperty("min");
		expect((result.settings as {props: object}).props).not.toHaveProperty(
			"hover",
		);
	});
});
