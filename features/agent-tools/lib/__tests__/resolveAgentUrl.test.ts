import {resolveAgentUrl} from "../resolveAgentUrl";

describe("resolveAgentUrl", () => {
	it("returns undefined when query and default are missing", () => {
		expect(resolveAgentUrl(null, "unknown")).toBeUndefined();
		expect(resolveAgentUrl("  ", "unknown")).toBeUndefined();
	});

	it("uses the environment default when query is missing", () => {
		expect(resolveAgentUrl(null, "localhost")).toBe(
			"http://localhost:3001",
		);
		expect(resolveAgentUrl("  ", "development")).toBe(
			"https://dev-agent.shapediver.com",
		);
	});

	it("query wins on localhost, sandbox, development, staging, and unknown", () => {
		const query = "http://localhost:3001/custom";
		expect(resolveAgentUrl(query, "localhost")).toBe(query);
		expect(resolveAgentUrl(query, "sandbox")).toBe(query);
		expect(resolveAgentUrl(query, "development")).toBe(query);
		expect(resolveAgentUrl(query, "staging")).toBe(query);
		expect(resolveAgentUrl(query, "unknown")).toBe(query);
	});

	it("ignores query on production", () => {
		for (const query of [
			"http://evil.example/agent",
			"https://dev-agent.shapediver.com",
			"https://staging-agent.shapediver.com/app",
		]) {
			expect(resolveAgentUrl(query, "production")).toBe(
				"https://agent.shapediver.com",
			);
		}
	});

	it("accepts ShapeDiver agent origins on iframe", () => {
		for (const [query, href] of [
			["https://agent.shapediver.com", "https://agent.shapediver.com/"],
			[
				"https://staging-agent.shapediver.com",
				"https://staging-agent.shapediver.com/",
			],
			[
				"https://dev-agent.shapediver.com",
				"https://dev-agent.shapediver.com/",
			],
			[
				"https://dev-agent.shapediver.com/custom/path",
				"https://dev-agent.shapediver.com/custom/path",
			],
			[
				"  https://dev-agent.shapediver.com ",
				"https://dev-agent.shapediver.com/",
			],
		]) {
			expect(resolveAgentUrl(query, "iframe")).toBe(href);
		}
	});

	it("returns an absolute URL on the trusted origin for scheme-relative lookalikes on iframe", () => {
		expect(
			resolveAgentUrl(
				"https:dev-agent.shapediver.com/../../?slug=x",
				"iframe",
			),
		).toBe("https://dev-agent.shapediver.com/?slug=x");
	});

	it("falls back to the default on iframe for any other query", () => {
		for (const query of [
			"http://evil.example/agent",
			"http://dev-agent.shapediver.com",
			"https://dev-agent.shapediver.com.evil.example",
			"https://evil-dev-agent.shapediver.com",
			"https://dev-agent.shapediver.com@evil.example",
			"blob:https://dev-agent.shapediver.com/abc",
			"not a url",
			"  ",
			null,
		]) {
			expect(resolveAgentUrl(query, "iframe")).toBe(
				"https://agent.shapediver.com",
			);
		}
	});

	it("trims whitespace on query", () => {
		expect(
			resolveAgentUrl("  http://localhost:3001/app  ", "localhost"),
		).toBe("http://localhost:3001/app");
	});
});
