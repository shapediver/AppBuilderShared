import {z} from "@AppBuilderLib/shared/lib/zod";

export const requestExportInputSchema = z.strictObject({
	name: z.string().min(1),
	namespace: z.string().optional(),
});
