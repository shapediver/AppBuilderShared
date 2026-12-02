import {GenericToolName} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import type {ResolvedSpecificTool} from "../config/resolveSpecificTools";
import type {ResolvedGenericTool} from "../config/resolveToolset";
import {schemaFor} from "../config/schemaFor";
import {setParameterValuesWithThreadFileInputSchema} from "../config/setParameterValues";
import {
	AGENT_TOOL_META,
	SET_PARAMETER_VALUES_THREAD_FILE_NOTE,
} from "../config/toolMeta";
import type {IListToolsOptions, IListToolsReply} from "../config/toolsApi";
import {zodToJsonSchema, type JsonSchema} from "./zodToJsonSchema";

/** Build the `listTools()` payload from the resolved snapshot (no live store reads). */
export function listToolsFromResolved(
	resolvedGenericTools: ResolvedGenericTool[],
	resolvedSpecificTools: ResolvedSpecificTool[] = [],
	options?: IListToolsOptions,
): IListToolsReply {
	const threadFiles = options?.supportsThreadFileUrl === true;
	return {
		tools: [
			...resolvedGenericTools.map((tool) => ({
				name: tool.name,
				description:
					threadFiles && tool.name === GenericToolName.SetParameterValues
						? `${AGENT_TOOL_META[tool.name].description} ${SET_PARAMETER_VALUES_THREAD_FILE_NOTE}`
						: AGENT_TOOL_META[tool.name].description,
				inputSchema: zodToJsonSchema(
					threadFiles && tool.name === GenericToolName.SetParameterValues
						? setParameterValuesWithThreadFileInputSchema
						: schemaFor(tool.name),
				),
			})),
			...resolvedSpecificTools.map((tool) => ({
				name: tool.name,
				description: tool.description,
				inputSchema: tool.inputSchema as JsonSchema,
			})),
		],
	};
}
