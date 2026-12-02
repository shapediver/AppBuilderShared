/**
 * Ids of the exports that only deliver the App Builder JSON (SS-10272), per session id.
 * Their requests are internal: they don't run `export*` action slots.
 */
const appBuilderDataExports = new Map<string, Set<string>>();

/** Remember that export `exportId` of session `sessionId` holds the App Builder JSON. */
export function registerAppBuilderDataExport(
	sessionId: string,
	exportId: string,
): void {
	let ids = appBuilderDataExports.get(sessionId);
	if (!ids) {
		ids = new Set();
		appBuilderDataExports.set(sessionId, ids);
	}
	ids.add(exportId);
}

/** Whether the export is one that holds the App Builder JSON. Matches by export id only. */
export function isAppBuilderDataExport(
	sessionId: string | undefined,
	exportIdentity: {id?: string},
): boolean {
	if (!sessionId || !exportIdentity.id) return false;
	return !!appBuilderDataExports.get(sessionId)?.has(exportIdentity.id);
}
