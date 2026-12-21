import {defaultAgentUrlForEnvironment} from "./defaultAgentUrl";

function nonempty(value: string | null | undefined): string | undefined {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
}

const TRUSTED_AGENT_ORIGINS: ReadonlySet<string> = new Set([
	"https://agent.shapediver.com",
	"https://staging-agent.shapediver.com",
	"https://dev-agent.shapediver.com",
]);

function trustedAgentUrl(value: string): string | undefined {
	try {
		const url = new URL(value);
		return url.protocol === "https:" &&
			TRUSTED_AGENT_ORIGINS.has(url.origin)
			? url.href
			: undefined;
	} catch {
		return undefined;
	}
}

/**
 * Query `agentUrl` wins except on production, which always uses the
 * environment default, and iframe, which accepts it only when its origin is a
 * ShapeDiver agent origin. There is no settings or VITE_AGENT_URL fallback.
 */
export function resolveAgentUrl(
	queryAgentUrl: string | null | undefined,
	environmentIdentifier: string,
): string | undefined {
	const fallback = defaultAgentUrlForEnvironment(environmentIdentifier);
	if (environmentIdentifier === "production") {
		return fallback;
	}

	if (environmentIdentifier === "iframe") {
		const query = nonempty(queryAgentUrl);
		return (query && trustedAgentUrl(query)) ?? fallback;
	}

	return nonempty(queryAgentUrl) ?? fallback;
}
