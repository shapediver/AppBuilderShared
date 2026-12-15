import type {IAppBuilder} from "./appbuilder";
import type {IAppBuilderAgent} from "./appbuilderagent";
import {applyAgentOverride} from "./applyAgentOverride";

export interface IResolveAgentsForVisitorInput {
	/** True if settings may define agents (localhost or ShapeDiver login present). */
	allowed: boolean;
	/** True if `appBuilderOverride` replaces the model's App Builder data. */
	overrideActive: boolean;
	appBuilderOverride: IAppBuilder | undefined;
	agentOverride: IAppBuilderAgent[] | undefined;
	/** Parses the App Builder output of the model, `undefined` if there is none. */
	parseModelData: () => IAppBuilder | Error | undefined;
}

/**
 * Resolve the App Builder data, taking into account whether agents defined by
 * the settings (`agentOverride`, `appBuilderOverride.agents`) are allowed.
 * If they are not, the agents of the model's own App Builder output are used.
 */
export function resolveAgentsForVisitor({
	allowed,
	overrideActive,
	appBuilderOverride,
	agentOverride,
	parseModelData,
}: IResolveAgentsForVisitorInput): IAppBuilder | Error | undefined {
	if (allowed) {
		if (appBuilderOverride && overrideActive)
			return applyAgentOverride(appBuilderOverride, agentOverride);

		return applyAgentOverride(parseModelData(), agentOverride);
	}

	if (appBuilderOverride && overrideActive) {
		let modelAgents: IAppBuilder["agents"];
		try {
			const model = parseModelData();
			if (model && !(model instanceof Error)) modelAgents = model.agents;
		} catch {
			// a broken model output must not break the override
		}
		// eslint-disable-next-line @typescript-eslint/no-unused-vars
		const {agents: _ignored, ...rest} = appBuilderOverride;

		return modelAgents ? {...rest, agents: modelAgents} : rest;
	}

	return parseModelData();
}

/** Names of the settings fields that define agents and are ignored without a login. */
export function getIgnoredAgentFields(
	appBuilderOverride: IAppBuilder | undefined,
	agentOverride: IAppBuilderAgent[] | undefined,
): string[] {
	const fields: string[] = [];
	if (agentOverride !== undefined) fields.push("agentOverride");
	if (appBuilderOverride?.agents !== undefined)
		fields.push("appBuilderOverride.agents");

	return fields;
}
