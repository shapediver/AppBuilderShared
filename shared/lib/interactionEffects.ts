import * as interaction from "@shapediver/viewer.features.interaction";
import {
	IMapData,
	IMaterialAbstractDataPropertiesDefinition,
	IMaterialStandardDataPropertiesDefinition,
	MATERIAL_TYPE,
	MaterialStandardData,
} from "@shapediver/viewer.session";
import {
	IPostProcessingEffectDefinition,
	IPulseEffectDefinition,
	MaterialEngine,
	POST_PROCESSING_EFFECT_TYPE,
} from "@shapediver/viewer.viewport";
import {Logger} from "./logger";

/** Invalid effects already reported, so a re-render does not repeat the warning. */
const reportedInvalidEffects = new Set<string>();

/** Merge definitions already reported as unsupported by the running Viewer. */
const reportedUnsupportedMerge = new Set<string>();

/**
 * Whether the running Viewer knows merge effects. Older Viewers send an
 * unknown effect to the outline branch, which throws. Checked on the namespace
 * so a missing export does not break the import.
 */
const viewerSupportsMerge = () => "isMaterialMergeEffect" in interaction;

/**
 * Mirrors the Viewer's `IMaterialMergeEffect` from
 * `@shapediver/viewer.features.interaction`. Merge effects need Viewer 3.23.2 or
 * later; with an older Viewer `parseInteractionEffect` warns and falls back to
 * replacing the material. Defined locally because hosts may use a Viewer
 * version that does not export the type.
 */
export interface IMaterialMergeEffect {
	type: "materialMerge";
	/** The material definition as written, including `merge: true`. */
	definition: IMaterialAbstractDataPropertiesDefinition;
	/** Loaded maps keyed by property name. */
	maps: {[key: string]: IMapData};
}

/**
 * Compare two parsed interaction effects. Merge effects are compared by their
 * definition, because their loaded maps must not be stringified.
 */
export const isSameInteractionEffect = (a: unknown, b: unknown): boolean => {
	const key = (effect: unknown) =>
		(effect as IMaterialMergeEffect | undefined)?.type === "materialMerge"
			? JSON.stringify([
					"materialMerge",
					(effect as IMaterialMergeEffect).definition,
					Object.keys((effect as IMaterialMergeEffect).maps).sort(),
				])
			: JSON.stringify(effect);

	return key(a) === key(b);
};

/**
 * Parse an interaction effect (selection, hover, available or dragging color).
 *
 * Accepted: a color string, a material definition, an outline post-processing
 * effect, or a pulse effect. Any other object (e.g. `{"type": null}`) is
 * dropped with a warning and `undefined` is returned, so the caller falls back
 * to its default effect. Passing it on would make the viewer treat it as an
 * outline effect it never created, which throws and unmounts the app.
 *
 * A material definition with `merge: true` (exactly boolean true) is not turned
 * into a material. A merge effect with the loaded maps is returned instead, so
 * the viewer applies only the given properties onto each object's own material.
 * For a merge definition `type` is optional and ignored: it may be missing or
 * a material type (e.g. "standard"), and the viewer keeps each object's own
 * material type. A merge definition with type "outline" or "pulse" is still
 * handled as that effect.
 * This needs Viewer 3.23.2 or later. With an older Viewer a warning is logged
 * once per definition and a definition with a material `type` is turned into a
 * material as if `merge` was not set (replace). Without `type`, `undefined` is
 * returned so the caller uses its default effect.
 */
export const parseInteractionEffect = async (
	effect?:
		| string
		| IMaterialStandardDataPropertiesDefinition
		| IPostProcessingEffectDefinition
		| IPulseEffectDefinition
		| null,
) => {
	if (!effect) return effect;

	if (typeof effect === "string") {
		// we received a color
		return new MaterialStandardData({
			color: effect,
		});
	} else if (
		typeof effect === "object" &&
		((effect as {merge?: unknown}).merge === true
			? effect.type === undefined ||
				Object.values(MATERIAL_TYPE).includes(
					effect.type as MATERIAL_TYPE,
				)
			: Object.values(MATERIAL_TYPE).includes(
					effect.type as MATERIAL_TYPE,
				))
	) {
		const hasType = Object.values(MATERIAL_TYPE).includes(
			effect.type as MATERIAL_TYPE,
		);
		if (
			(effect as {merge?: unknown}).merge === true &&
			!viewerSupportsMerge()
		) {
			const stringified = JSON.stringify(effect);
			if (!reportedUnsupportedMerge.has(stringified)) {
				reportedUnsupportedMerge.add(stringified);
				Logger.warn(
					`Interaction effect ${stringified} uses "merge", which needs Viewer 3.23.2 or later. ${hasType ? "The material is replaced instead." : "The default effect is used instead."}`,
				);
			}
			// without a material type there is nothing to replace with
			if (!hasType) return undefined;
		} else if ((effect as {merge?: unknown}).merge === true) {
			// merge: only the given properties are applied onto each object's material
			const definition =
				effect as IMaterialAbstractDataPropertiesDefinition;
			const keys = Object.keys(definition).filter(
				(key) =>
					(key === "map" || key.endsWith("Map")) &&
					key !== "envMap" &&
					(definition as Record<string, unknown>)[key] !== undefined,
			);
			const rejected = new Set<string>();
			const loaded = await Promise.all(
				keys.map((key) =>
					MaterialEngine.instance
						.loadMapFromDefinition(
							(definition as Record<string, never>)[key],
						)
						.catch((e: unknown) => {
							// a map that fails to load is skipped, the rest still applies
							rejected.add(key);
							Logger.warn(
								`Interaction effect map "${key}" could not be loaded and is skipped: ${e instanceof Error ? e.message : String(e)}`,
							);
							return undefined;
						}),
				),
			);
			const maps: {[key: string]: IMapData} = {};
			keys.forEach((key, i) => {
				const map = loaded[i];
				if (map) maps[key] = map;
				else if (!rejected.has(key))
					Logger.warn(
						`Interaction effect map "${key}" could not be loaded and is skipped: no image was loaded.`,
					);
			});
			return {
				type: "materialMerge",
				definition,
				maps,
			} as IMaterialMergeEffect;
		}

		// we received a material data object
		return await MaterialEngine.instance.createMaterialDataFromDefinition(
			effect as IMaterialStandardDataPropertiesDefinition,
		);
	} else if (
		typeof effect === "object" &&
		(effect.type as POST_PROCESSING_EFFECT_TYPE) ===
			POST_PROCESSING_EFFECT_TYPE.OUTLINE
	) {
		// we received a post processing effect
		return effect as IPostProcessingEffectDefinition;
	} else if (typeof effect === "object" && effect.type === "pulse") {
		// we received a pulse effect
		return effect as IPulseEffectDefinition;
	}

	const stringified = JSON.stringify(effect);
	if (!reportedInvalidEffects.has(stringified)) {
		reportedInvalidEffects.add(stringified);
		Logger.warn(
			`Ignoring invalid interaction effect ${stringified}: "type" must be a material type, "outline" or "pulse". The default effect is used instead.`,
		);
	}
	return undefined;
};
