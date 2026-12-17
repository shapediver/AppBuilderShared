import type {IAppBuilder} from "../appbuilder";
import type {IAppBuilderAgent} from "../appbuilderagent";
import {
	getIgnoredAgentFields,
	resolveAgentsForVisitor,
} from "../resolveAgentsForVisitor";

const modelAgents: IAppBuilderAgent[] = [
	{id: "from-model", name: "Model Agent", message: "model"},
];
const overrideAgents: IAppBuilderAgent[] = [
	{id: "from-settings", name: "Settings Agent", message: "settings"},
];
const model: IAppBuilder = {
	version: "1.0",
	containers: [],
	agents: modelAgents,
};
const override = {
	version: "1.0",
	containers: [{name: "override"}],
	agents: overrideAgents,
} as unknown as IAppBuilder;

describe("resolveAgentsForVisitor", () => {
	it("allowed: applies agentOverride to the model data, also without output", () => {
		const base = {allowed: true, overrideActive: false};
		expect(
			resolveAgentsForVisitor({
				...base,
				appBuilderOverride: undefined,
				agentOverride: overrideAgents,
				parseModelData: () => model,
			}),
		).toEqual({...model, agents: overrideAgents});
		expect(
			resolveAgentsForVisitor({
				...base,
				appBuilderOverride: undefined,
				agentOverride: overrideAgents,
				parseModelData: () => undefined,
			}),
		).toEqual({version: "1.0", containers: [], agents: overrideAgents});
	});

	it("allowed: keeps the override content and does not parse the model", () => {
		const parseModelData = jest.fn();
		expect(
			resolveAgentsForVisitor({
				allowed: true,
				overrideActive: true,
				appBuilderOverride: override,
				agentOverride: undefined,
				parseModelData,
			}),
		).toBe(override);
		expect(parseModelData).not.toHaveBeenCalled();
	});

	it("not allowed: ignores agentOverride", () => {
		const base = {
			allowed: false,
			overrideActive: false,
			appBuilderOverride: undefined,
			agentOverride: overrideAgents,
		};
		expect(
			resolveAgentsForVisitor({...base, parseModelData: () => model}),
		).toBe(model);
		expect(
			resolveAgentsForVisitor({
				...base,
				parseModelData: () => undefined,
			}),
		).toBeUndefined();
	});

	it("not allowed: override gets the agents of the model", () => {
		const result = resolveAgentsForVisitor({
			allowed: false,
			overrideActive: true,
			appBuilderOverride: override,
			agentOverride: overrideAgents,
			parseModelData: () => model,
		}) as IAppBuilder;
		expect(result).toEqual({...override, agents: modelAgents});
	});

	it.each([
		["no output", () => undefined],
		["no agents", () => ({version: "1.0", containers: []}) as IAppBuilder],
		["a parse Error", () => new Error("bad")],
		[
			"a throwing parse",
			() => {
				throw new Error("boom");
			},
		],
	])("not allowed: override has no agents for %s", (_n, parseModelData) => {
		const result = resolveAgentsForVisitor({
			allowed: false,
			overrideActive: true,
			appBuilderOverride: override,
			agentOverride: undefined,
			parseModelData,
		});
		expect(result).not.toBeInstanceOf(Error);
		expect(result).toEqual({
			version: "1.0",
			containers: [{name: "override"}],
		});
		expect(result).not.toHaveProperty("agents");
	});

	it("names the ignored fields", () => {
		expect(getIgnoredAgentFields(undefined, undefined)).toEqual([]);
		expect(getIgnoredAgentFields(override, overrideAgents)).toEqual([
			"agentOverride",
			"appBuilderOverride.agents",
		]);
		expect(
			getIgnoredAgentFields({version: "1.0", containers: []}, undefined),
		).toEqual([]);
	});
});
