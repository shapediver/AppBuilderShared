jest.mock("@shapediver/viewer.session", () => ({
	PARAMETER_TYPE: {
		Bool: "Bool",
		Float: "Float",
		String: "String",
		StringList: "StringList",
		File: "File",
		Color: "Color",
		Int: "Int",
		Even: "Even",
		Odd: "Odd",
		Drawing: "Drawing",
		Interaction: "Interaction",
	},
	PARAMETER_VISUALIZATION: {
		SLIDER: "slider",
	},
}));

jest.mock("@shapediver/viewer.shared.types", () => ({
	...jest.requireActual("@shapediver/viewer.shared.types"),
	ATTRIBUTE_VISUALIZATION: {
		LINEAR: "linear",
	},
	CAMERA_TYPE: {
		PERSPECTIVE: "perspective",
		ORTHOGRAPHIC: "orthographic",
	},
	TAG3D_JUSTIFICATION: {
		LEFT: "left",
		CENTER: "center",
		RIGHT: "right",
	},
}));

import {
	validateAppBuilder,
	validateAppBuilderSettingsJson,
} from "../appbuildertypecheck";

const layout = (agents?: unknown) => ({
	version: "1.0" as const,
	containers: [],
	...(agents === undefined ? {} : {agents}),
});

const validAgent = {
	id: "configurator",
	name: "Configurator",
	message: "Help the user configure the product.",
};

describe("IAppBuilder.agents schema", () => {
	it("accepts a layout with no agents property", () => {
		expect(validateAppBuilder(layout()).success).toBe(true);
	});

	it("accepts a well-formed agent", () => {
		const result = validateAppBuilder(layout([validAgent]));
		expect(result.success).toBe(true);
	});

	it("accepts a profileName and an empty profileName", () => {
		const withName = validateAppBuilder(
			layout([{...validAgent, profileName: "org-default"}]),
		);
		expect(withName.success && withName.data.agents?.[0].profileName).toBe(
			"org-default",
		);
		const empty = validateAppBuilder(
			layout([{...validAgent, profileName: ""}]),
		);
		expect(empty.success && empty.data.agents?.[0].profileName).toBe("");
	});

	it("rejects an agent missing required message", () => {
		const result = validateAppBuilder(layout([{id: "a", name: "A"}]));
		expect(result.success).toBe(false);
	});

	it("rejects unknown keys on an agent", () => {
		const result = validateAppBuilder(
			layout([{...validAgent, extra: true}]),
		);
		expect(result.success).toBe(false);
	});

	it("rejects agents that are not an array", () => {
		const result = validateAppBuilder(layout(validAgent));
		expect(result.success).toBe(false);
	});

	it("accepts generic tool settings including list_parameter_definitions filters", () => {
		const result = validateAppBuilder(
			layout([
				{
					...validAgent,
					useGenericToolDefaults: false,
					genericTools: [
						{name: "get_camera"},
						{name: "get_screenshot"},
						{
							name: "list_parameter_definitions",
							parameters: [
								{
									name: "Length",
									sessionId: "controller",
									description: "Product length",
								},
							],
							filter: {
								hidden: "exclude",
								invisible: "include",
								sessionIds: ["controller"],
							},
						},
					],
				},
			]),
		);
		expect(result.success).toBe(true);
	});

	it("accepts a list_export_definitions entry with exports and a download filter", () => {
		const result = validateAppBuilder(
			layout([
				{
					...validAgent,
					useGenericToolDefaults: false,
					genericTools: [
						{
							name: "list_export_definitions",
							exports: [
								{
									name: "Drawings",
									sessionId: "controller",
									description: "Shop drawings",
								},
							],
							filter: {
								type: "download",
								hidden: "exclude",
								sessionIds: ["controller"],
							},
						},
					],
				},
			]),
		);
		expect(result.success).toBe(true);
	});

	it("accepts saved get_metric and the get_output tool", () => {
		const result = validateAppBuilder(
			layout([
				{
					...validAgent,
					genericTools: [{name: "get_metric"}, {name: "get_output"}],
				},
			]),
		);
		expect(result.success).toBe(true);
	});

	it("accepts the ask_user_question setting", () => {
		const result = validateAppBuilder(
			layout([
				{
					...validAgent,
					useGenericToolDefaults: false,
					genericTools: [{name: "ask_user_question"}],
				},
			]),
		);
		expect(result.success).toBe(true);
	});

	it("rejects an unknown generic tool name", () => {
		const result = validateAppBuilder(
			layout([
				{
					...validAgent,
					genericTools: [{name: "not_a_tool"}],
				},
			]),
		);
		expect(result.success).toBe(false);
	});

	it("accepts specific tools with a JSON Schema inputSchema", () => {
		const result = validateAppBuilder(
			layout([
				{
					...validAgent,
					specificTools: [
						{
							name: "apply_preset",
							description: "Apply a named preset",
							inputSchema: {
								type: "object",
								properties: {
									preset: {type: "string"},
								},
							},
							action: {
								type: "closeConfigurator",
								props: {},
							},
						},
					],
				},
			]),
		);
		expect(result.success).toBe(true);
	});

	it("rejects a specific tool missing inputSchema", () => {
		const result = validateAppBuilder(
			layout([
				{
					...validAgent,
					specificTools: [{name: "apply_preset"}],
				},
			]),
		);
		expect(result.success).toBe(false);
	});

	it("accepts a specific-tool action that maps input via agentTool", () => {
		const result = validateAppBuilder(
			layout([
				{
					...validAgent,
					specificTools: [
						{
							name: "set_length",
							inputSchema: {
								type: "object",
								properties: {length: {type: "number"}},
							},
							action: {
								type: "setParameterValue",
								props: {
									parameter: {name: "Length"},
									source: {
										type: "agentTool",
										props: {path: "$.length"},
									},
								},
							},
						},
					],
				},
			]),
		);
		expect(result.success).toBe(true);
	});

	it("accepts list_action_controls with an embedded action that has id", () => {
		const result = validateAppBuilder(
			layout([
				{
					...validAgent,
					genericTools: [
						{
							name: "list_action_controls",
							actions: [
								{
									name: "save",
									description:
										"Save the current configuration",
									action: {
										id: "save-state",
										label: "Save",
										definition: {
											type: "createModelState",
											props: {},
										},
									},
								},
							],
							filter: {types: ["createModelState", "addToCart"]},
						},
					],
				},
			]),
		);
		expect(result.success).toBe(true);
	});

	it("rejects an embedded action control without id", () => {
		const result = validateAppBuilder(
			layout([
				{
					...validAgent,
					genericTools: [
						{
							name: "list_action_controls",
							actions: [
								{
									action: {
										definition: {
											type: "closeConfigurator",
											props: {},
										},
									},
								},
							],
						},
					],
				},
			]),
		);
		expect(result.success).toBe(false);
	});
});

describe("appBuilderOverride.agents", () => {
	it("accepts agents on settings appBuilderOverride", () => {
		const result = validateAppBuilderSettingsJson({
			version: "1.0",
			appBuilderOverride: layout([validAgent]),
		});
		expect(result.success).toBe(true);
	});
});

describe("IAppBuilderSettingsJson.agentOverride", () => {
	it("accepts a valid agentOverride", () => {
		const result = validateAppBuilderSettingsJson({
			version: "1.0",
			agentOverride: [validAgent],
		});
		expect(result.success).toBe(true);
	});

	it("accepts a profileName and an empty profileName on an overridden agent", () => {
		const withName = validateAppBuilderSettingsJson({
			version: "1.0",
			agentOverride: [{...validAgent, profileName: "org-default"}],
		});
		expect(
			withName.success && withName.data.agentOverride?.[0].profileName,
		).toBe("org-default");
		const empty = validateAppBuilderSettingsJson({
			version: "1.0",
			agentOverride: [{...validAgent, profileName: ""}],
		});
		expect(empty.success && empty.data.agentOverride?.[0].profileName).toBe(
			"",
		);
	});

	it("accepts agentOverride together with appBuilderOverride", () => {
		const result = validateAppBuilderSettingsJson({
			version: "1.0",
			appBuilderOverride: layout([
				{
					id: "from-full-override",
					name: "Full Override Agent",
					message: "From appBuilderOverride.",
				},
			]),
			agentOverride: [validAgent],
		});
		expect(result.success).toBe(true);
	});

	it("rejects an agent missing required id, name, or message", () => {
		expect(
			validateAppBuilderSettingsJson({
				version: "1.0",
				agentOverride: [{name: "A", message: "M"}],
			}).success,
		).toBe(false);
		expect(
			validateAppBuilderSettingsJson({
				version: "1.0",
				agentOverride: [{id: "a", message: "M"}],
			}).success,
		).toBe(false);
		expect(
			validateAppBuilderSettingsJson({
				version: "1.0",
				agentOverride: [{id: "a", name: "A"}],
			}).success,
		).toBe(false);
	});

	it("rejects unknown keys on an overridden agent", () => {
		const result = validateAppBuilderSettingsJson({
			version: "1.0",
			agentOverride: [{...validAgent, extra: true}],
		});
		expect(result.success).toBe(false);
	});
});

describe("IAppBuilderSettingsSettings.agentUrl", () => {
	it("rejects leftover settings.agentUrl", () => {
		const result = validateAppBuilderSettingsJson({
			version: "1.0",
			settings: {agentUrl: "http://localhost:3001"},
		});
		expect(result.success).toBe(false);
	});
});

describe("hostedAgent widget schema", () => {
	it("accepts title and height without a url", () => {
		const result = validateAppBuilder({
			version: "1.0",
			containers: [
				{
					name: "right",
					widgets: [
						{
							type: "hostedAgent",
							props: {title: "Bookshelf agent", height: "100%"},
						},
					],
				},
			],
		});
		expect(result.success).toBe(true);
	});

	it("rejects agentId until multi-agent widgets are supported", () => {
		const result = validateAppBuilder({
			version: "1.0",
			containers: [
				{
					name: "right",
					widgets: [
						{type: "hostedAgent", props: {agentId: "bookshelf"}},
					],
				},
			],
		});
		expect(result.success).toBe(false);
	});

	it("accepts empty props", () => {
		const result = validateAppBuilder({
			version: "1.0",
			containers: [
				{
					name: "right",
					widgets: [{type: "hostedAgent", props: {}}],
				},
			],
		});
		expect(result.success).toBe(true);
	});

	it("rejects a url on hostedAgent", () => {
		const result = validateAppBuilder({
			version: "1.0",
			containers: [
				{
					name: "right",
					widgets: [
						{
							type: "hostedAgent",
							props: {url: "http://localhost:3001"},
						},
					],
				},
			],
		});
		expect(result.success).toBe(false);
	});
});
