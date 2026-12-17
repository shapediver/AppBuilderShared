/**
 * @jest-environment jsdom
 */
import {renderHook, waitFor} from "@testing-library/react";

const env = {identifier: "localhost", usePlatform: true};
jest.mock("@AppBuilderLib/shared/lib/platform/environment", () => ({
	getDefaultPlatformUrl: () => "https://platform.test",
	getEnvironmentIdentifier: () => env.identifier,
	getPlatformClientId: () => "client",
	shouldUsePlatform: () => env.usePlatform,
}));

const authenticate = jest.fn();
jest.mock("@AppBuilderLib/shared/model/useShapeDiverStorePlatform", () => ({
	useShapeDiverStorePlatform: (selector: (s: unknown) => unknown) =>
		selector({
			authenticate,
			setCurrentModel: jest.fn(),
			setModelForSession: jest.fn(),
		}),
}));

jest.mock(
	"@AppBuilderLib/features/model-state/model/useShapeDiverStorePlatformSavedStates",
	() => ({
		useShapeDiverStorePlatformSavedStates: (
			selector: (s: unknown) => unknown,
		) => selector({addItem: jest.fn()}),
	}),
);

jest.mock("@modelstorage", () => ({MODELS: {}}));

import {IAppBuilderSettingsJsonSession} from "../../config/appbuilder";
import useResolveAppBuilderSessions from "../useResolveAppBuilderSessions";

// sessions with ticket and modelViewUrl resolve without any network access
// and may carry a JWT (e.g. from the ?jwtToken= URL parameter)
const sessions: IAppBuilderSettingsJsonSession[] = [
	{
		id: "s",
		ticket: "t",
		modelViewUrl: "https://model.test",
		jwtToken: "session-jwt-with-user",
	},
];

function platformClient(jwtToken: string | undefined) {
	return {platformUrl: "https://platform.test", client: {}, jwtToken};
}

async function run() {
	const hook = renderHook(() => useResolveAppBuilderSessions(sessions));
	await waitFor(() => expect(hook.result.current.sessions).toHaveLength(1));
	return hook.result.current.settingsAgentsAllowed;
}

beforeEach(() => {
	jest.clearAllMocks();
	env.identifier = "localhost";
	env.usePlatform = true;
	authenticate.mockResolvedValue(platformClient("platform-token"));
});

describe("useResolveAppBuilderSessions settingsAgentsAllowed", () => {
	it("is true on localhost", async () => {
		env.usePlatform = false;
		expect(await run()).toBe(true);
	});

	it("is true with the platform in use and a platform token", async () => {
		env.identifier = "production";
		expect(await run()).toBe(true);
	});

	it("is false with a platform client without a token", async () => {
		env.identifier = "production";
		authenticate.mockResolvedValue(platformClient(undefined));
		expect(await run()).toBe(false);
	});

	it("is false on appbuilder.shapediver.com, even with a session JWT", async () => {
		env.identifier = "iframe";
		env.usePlatform = false;
		expect(await run()).toBe(false);
	});

	it("is false on an unknown host with a session JWT and no platform login", async () => {
		env.identifier = "unknown";
		env.usePlatform = false;
		expect(await run()).toBe(false);
	});

	it("is undefined until the sessions are resolved and stays fixed afterwards", async () => {
		env.identifier = "production";
		const {result, rerender} = renderHook(() =>
			useResolveAppBuilderSessions(sessions),
		);
		expect(result.current.sessions).toBeUndefined();
		expect(result.current.settingsAgentsAllowed).toBeUndefined();

		await waitFor(() => expect(result.current.sessions).toHaveLength(1));
		expect(result.current.settingsAgentsAllowed).toBe(true);

		env.identifier = "iframe";
		env.usePlatform = false;
		rerender();
		expect(result.current.settingsAgentsAllowed).toBe(true);
	});
});
