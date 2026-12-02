import {
	setParameterValuesWithThreadFileInputSchema,
	type SetParameterValuesOutput,
} from "../../config/setParameterValues";
import type {AgentToolExecutionContext} from "../../config/toolsApi";
import {formatToolInputError} from "../../lib/formatToolInputError";
import {applyParameterUpdates} from "../../lib/resolveSetParameterUpdates";
import type {AgentToolsDeps} from "../agentToolsDeps";

export async function handleSetParameterValues(
	input: unknown,
	deps: AgentToolsDeps,
	executionContext?: AgentToolExecutionContext,
): Promise<SetParameterValuesOutput> {
	try {
		const parsed = setParameterValuesWithThreadFileInputSchema.parse(input);
		return await applyParameterUpdates(
			deps.controllerNamespace,
			deps.getLiveParameters,
			parsed.updates,
			deps.batchParameterValueUpdate,
			undefined,
			{
				getAvailableNodes: deps.getAvailableNodes,
				resolveThreadFileUrl: executionContext?.resolveThreadFileUrl,
			},
		);
	} catch (e) {
		return {applied: [], ...formatToolInputError(e)};
	}
}
