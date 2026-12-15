/**
 * @jest-environment jsdom
 */
import {MantineProvider} from "@mantine/core";
import {renderHook, waitFor} from "@testing-library/react";
import React from "react";

const resolved: {
	settings: unknown;
	settingsAgentsAllowed: boolean | undefined;
} = {settings: undefined, settingsAgentsAllowed: undefined};
jest.mock("../useResolveAppBuilderSessions", () => ({
	__esModule: true,
	default: () => ({
		sessions: resolved.settings ? [{id: "s"}] : undefined,
		settingsAgentsAllowed: resolved.settingsAgentsAllowed,
		error: undefined,
		loading: false,
	}),
}));

jest.mock(
	"@AppBuilderLib/features/model-state/model/useQuerySavedState",
	() => ({
		__esModule: true,
		default: () => ({initialSavedState: {status: "idle"}}),
	}),
);

// not needed here, and its ESM-only import chain does not load under jest
jest.mock("../../config/parseAppBuilderJson", () => ({
	parseAppBuilderSettingsJson: jest.fn(),
}));

import {IAppBuilderSettings} from "../../config/appbuilder";
import useAppBuilderSettings from "../useAppBuilderSettings";
import useResolveAppBuilderSettings from "../useResolveAppBuilderSettings";

const settings = {
	version: "1.0",
	sessions: [{id: "s", ticket: "t", modelViewUrl: "https://model.test"}],
} as IAppBuilderSettings;

const wrapper = ({children}: {children: React.ReactNode}) =>
	React.createElement(MantineProvider, null, children);

describe("settingsAgentsAllowed forwarding", () => {
	it.each([true, false])(
		"useResolveAppBuilderSettings forwards %s",
		(allowed) => {
			resolved.settings = settings;
			resolved.settingsAgentsAllowed = allowed;
			const {result} = renderHook(() =>
				useResolveAppBuilderSettings(settings),
			);
			expect(result.current.settingsAgentsAllowed).toBe(allowed);
		},
	);

	it("useAppBuilderSettings forwards it together with settings", async () => {
		resolved.settings = settings;
		resolved.settingsAgentsAllowed = true;
		const {result} = renderHook(
			() =>
				useAppBuilderSettings({
					id: "s",
					ticket: "t",
					modelViewUrl: "https://model.test",
				}),
			{wrapper},
		);
		await waitFor(() => expect(result.current.settings).toBeDefined());
		expect(result.current.settingsAgentsAllowed).toBe(true);
	});

	it("useAppBuilderSettings returns undefined while settings are withheld", async () => {
		resolved.settings = undefined;
		resolved.settingsAgentsAllowed = true;
		const {result} = renderHook(() => useAppBuilderSettings(), {wrapper});
		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(result.current.settings).toBeUndefined();
		expect(result.current.settingsAgentsAllowed).toBeUndefined();
	});
});
