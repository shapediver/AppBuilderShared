import {GenericToolName} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import {z} from "@AppBuilderLib/shared/lib/zod";
import {getCameraInputSchema} from "./getCamera";
import {getOutputInputSchema} from "./getOutput";
import {getParameterValuesInputSchema} from "./getParameterValues";
import {getScreenshotInputSchema} from "./getScreenshot";
import type {InScopeGenericToolName} from "./inScopeGenericTools";
import {listActionControlsInputSchema} from "./listActionControls";
import {listExportDefinitionsInputSchema} from "./listExportDefinitions";
import {listParameterDefinitionsInputSchema} from "./listParameterDefinitions";
import {requestExportInputSchema} from "./requestExport";
import {setCameraInputSchema} from "./setCamera";
import {setParameterValuesInputSchema} from "./setParameterValues";
import {triggerActionControlInputSchema} from "./triggerActionControl";

export const INPUT_SCHEMA_BY_TOOL = {
	[GenericToolName.ListParameterDefinitions]:
		listParameterDefinitionsInputSchema,
	[GenericToolName.GetParameterValues]: getParameterValuesInputSchema,
	[GenericToolName.SetParameterValues]: setParameterValuesInputSchema,
	[GenericToolName.ListActionControls]: listActionControlsInputSchema,
	[GenericToolName.TriggerActionControl]: triggerActionControlInputSchema,
	[GenericToolName.SetCamera]: setCameraInputSchema,
	[GenericToolName.GetCamera]: getCameraInputSchema,
	[GenericToolName.GetScreenshot]: getScreenshotInputSchema,
	[GenericToolName.GetOutput]: getOutputInputSchema,
	[GenericToolName.ListExportDefinitions]: listExportDefinitionsInputSchema,
	[GenericToolName.RequestExport]: requestExportInputSchema,
} satisfies Record<InScopeGenericToolName, ReturnType<typeof z.strictObject>>;

export function schemaFor<N extends InScopeGenericToolName>(
	name: N,
): (typeof INPUT_SCHEMA_BY_TOOL)[N] {
	return INPUT_SCHEMA_BY_TOOL[name];
}
