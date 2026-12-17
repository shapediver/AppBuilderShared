/**
 * Keys for which `null` means "no effect" (interaction colors) and must be kept
 * instead of deleted, otherwise the theme default comes back (SS-10948).
 */
const NULLABLE_KEYS = new Set([
	"draggingColor",
	"availableColor",
	"hoverColor",
	"selectionColor",
]);

/**
 * Deep-merge `source` into `target`.
 * Objects are merged recursively. Arrays and primitives in `source` replace those in `target`.
 * If a property in `source` is `null`, it is deleted from the result rather than set to `null`,
 * except for the interaction color keys in `NULLABLE_KEYS`, which are set to `null`.
 * Does not mutate `target`.
 */
export function deepMerge(
	target: Record<string, unknown>,
	source: Record<string, unknown>,
): Record<string, unknown> {
	const result = {...target};
	const keys = Object.keys(source);
	for (let i = 0; i < keys.length; i++) {
		const k = keys[i];
		const sv = source[k];
		const tv = target[k];
		if (
			sv !== null &&
			typeof sv === "object" &&
			!Array.isArray(sv) &&
			tv !== null &&
			typeof tv === "object" &&
			!Array.isArray(tv)
		) {
			result[k] = deepMerge(
				tv as Record<string, unknown>,
				sv as Record<string, unknown>,
			);
		} else if (sv === null) {
			if (NULLABLE_KEYS.has(k)) result[k] = null;
			else delete result[k];
		} else {
			result[k] = sv;
		}
	}
	return result;
}

/**
 * Apply overrides to a definition object.
 *
 * Properties other than `settings` are shallow-merged.
 * The `settings` property is deep-merged so that individual properties from the override
 * are merged into the original settings rather than replacing the entire object.
 * If a property in `overrides` is `null`, it is deleted from the result rather than set to `null`.
 * Exception: inside `settings`, null interaction colors (`draggingColor`, `availableColor`,
 * `hoverColor`, `selectionColor`) are kept as `null`.
 * If `settings` in `overrides` is `null`, the `settings` property is deleted from the result.
 *
 * @param definition The original definition object.
 * @param overrides The overrides to apply.
 * @returns A new definition object with overrides applied.
 */
export function applyOverrides<T extends {settings?: unknown}>(
	definition: T,
	overrides: Partial<T> | undefined,
): T {
	if (!overrides) return definition;

	const {settings: overriddenSettings, ...restOverrides} = overrides;

	// Filter out null values from restOverrides to allow deletion of properties
	const filteredRestOverrides = Object.fromEntries(
		Object.entries(restOverrides).filter(([_, v]) => v !== null),
	);

	const result = {
		...definition,
		...filteredRestOverrides,
	};

	if (overriddenSettings && definition.settings) {
		result.settings = deepMerge(
			definition.settings as Record<string, unknown>,
			overriddenSettings as Record<string, unknown>,
		);
	} else if (overriddenSettings === null) {
		delete result.settings;
	} else if (overriddenSettings !== undefined) {
		result.settings = overriddenSettings;
	}

	return result;
}
