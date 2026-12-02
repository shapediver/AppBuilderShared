export function parseExecuteToolData(data: unknown):
	| {
			name: string;
			input: unknown;
			callId?: string;
	  }
	| undefined {
	if (!data || typeof data !== "object") {
		return undefined;
	}
	if (typeof (data as {name?: unknown}).name !== "string") {
		return undefined;
	}
	const record = data as {name: string; input?: unknown; callId?: unknown};
	const callId =
		typeof record.callId === "string" && record.callId !== ""
			? record.callId
			: undefined;
	return {
		name: record.name,
		input: record.input,
		...(callId !== undefined ? {callId} : {}),
	};
}
