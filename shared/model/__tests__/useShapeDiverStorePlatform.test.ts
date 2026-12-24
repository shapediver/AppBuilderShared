/**
 * @jest-environment jsdom
 * @jest-environment-options {"url": "http://localhost/?useDevPlatform=true"}
 */
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	jest,
	test,
} from "@jest/globals";

const STORAGE_KEY = "refresh_token";

/** Stands in for the token endpoint, which accepts each refresh token once. */
function createRotatingBackend(initialToken: string) {
	let validToken = initialToken;
	let issued = 0;

	const fetch = async (url: unknown, init?: RequestInit) => {
		if (!String(url).includes("oauth/token"))
			throw new Error(`Unexpected request to ${String(url)}`);

		const accepted =
			JSON.parse(String(init?.body)).refresh_token === validToken;
		if (accepted) validToken = `rotated-${++issued}`;
		const body = accepted
			? {
					access_token: fakeJwt(),
					refresh_token: validToken,
					expires_in: 3600,
					token_type: "Bearer",
				}
			: {
					error: "invalid_grant",
					error_description: "invalid refresh_token",
				};

		return {
			ok: accepted,
			status: accepted ? 200 : 400,
			headers: {get: () => null},
			text: async () => JSON.stringify(body),
		} as unknown as Response;
	};

	return {fetch, accepts: (token: string | null) => token === validToken};
}

/** The SDK decodes the access token, but does not verify its signature. */
function fakeJwt() {
	const encode = (part: object) =>
		btoa(JSON.stringify(part)).replace(/=+$/, "");

	return `${encode({alg: "none"})}.${encode({sub: "user-id"})}.signature`;
}

/** Web Locks as far as tabs need them: one holder at a time per lock name. */
function createFakeLocks() {
	const queues = new Map<string, Promise<unknown>>();

	return {
		request(
			name: string,
			_options: unknown,
			callback: () => Promise<unknown>,
		) {
			const result = (queues.get(name) ?? Promise.resolve()).then(
				callback,
			);
			queues.set(
				name,
				result.catch(() => {}),
			);

			return result;
		},
	};
}

/** A tab has its own modules and store, and shares storage, locks and backend. */
async function openTab() {
	let store!: typeof import("../useShapeDiverStorePlatform");
	await jest.isolateModulesAsync(async () => {
		store = await import("../useShapeDiverStorePlatform");
	});

	return store.useShapeDiverStorePlatform.getState();
}

describe("authenticate", () => {
	beforeEach(() => {
		Object.defineProperty(navigator, "locks", {
			value: createFakeLocks(),
			configurable: true,
		});
	});

	afterEach(() => {
		Reflect.deleteProperty(navigator, "locks");
		Reflect.deleteProperty(globalThis, "fetch");
		localStorage.clear();
	});

	function startBackend(validToken: string) {
		const backend = createRotatingBackend(validToken);
		globalThis.fetch = backend.fetch;

		return backend;
	}

	test("two tabs refreshing at the same time both stay signed in", async () => {
		const backend = startBackend("initial");
		localStorage.setItem(STORAGE_KEY, "initial");
		const tabA = await openTab();
		const tabB = await openTab();

		const [a, b] = await Promise.all([
			tabA.authenticate(false),
			tabB.authenticate(false),
		]);

		expect(a?.jwtToken).toBeDefined();
		expect(b?.jwtToken).toBeDefined();
		expect(backend.accepts(localStorage.getItem(STORAGE_KEY))).toBe(true);
	});

	test("a rejected refresh token yields an anonymous client and is removed", async () => {
		startBackend("initial");
		localStorage.setItem(STORAGE_KEY, "revoked");
		const tab = await openTab();

		const ref = await tab.authenticate(false);

		expect(ref?.client).toBeDefined();
		expect(ref?.jwtToken).toBeUndefined();
		expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
	});

	test("without a refresh token the client is anonymous", async () => {
		startBackend("initial");
		const tab = await openTab();

		const ref = await tab.authenticate(false);

		expect(ref?.client).toBeDefined();
		expect(ref?.jwtToken).toBeUndefined();
	});
});
