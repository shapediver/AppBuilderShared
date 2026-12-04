/**
 * @jest-environment jsdom
 */

jest.mock("@shapediver/viewer.session", () => ({
	SystemInfo: {instance: {isMobile: false}},
}));

import {
	AppBuilderContainerNameType,
	IAppBuilder,
} from "@AppBuilderLib/features/appbuilder/config/appbuilder";
import {act, renderHook} from "@testing-library/react";
import {runtimeToolbarContributionRegistry} from "../runtimeToolbarContributionRegistry";
import {CUSTOM_SESSION_ID_POSTFIX} from "../useAppBuilderCustomParameters";
import {useAppBuilderToolbars} from "../useAppBuilderToolbars";
import {useShapeDiverStoreToolbars} from "../useShapeDiverStoreToolbars";

const command = (id: string) => ({
	type: "command" as const,
	id,
	label: id,
	props: {execute: jest.fn()},
});

const contribution = (id: string, namespace: string, order?: number) => ({
	id,
	namespace,
	viewportId: "viewport",
	sectionId: id,
	order,
	menu: {id: `${id}-menu`, label: id, icon: "tabler:menu"},
	items: [],
	commands: [command(`${id}-command`)],
});

const commandIds = (
	toolbars: ReturnType<typeof useAppBuilderToolbars>["toolbars"],
) =>
	toolbars.flatMap((toolbar) =>
		toolbar.groups.flatMap((group) =>
			group
				.filter((item) => item.type === "command")
				.map((item) => item.id),
		),
	);

describe("useAppBuilderToolbars runtime contributions", () => {
	beforeEach(() => runtimeToolbarContributionRegistry.reset());
	afterEach(() => runtimeToolbarContributionRegistry.reset());

	it("shows the controls of session parameters", () => {
		runtimeToolbarContributionRegistry.register(
			contribution("selection", "default"),
		);
		const {result} = renderHook(() =>
			useAppBuilderToolbars({
				viewportId: "viewport",
				namespace: "default",
			}),
		);
		expect(commandIds(result.current.toolbars)).toEqual([
			"selection-command",
		]);
	});

	it("shows the controls of custom parameters of the model's App Builder output", () => {
		runtimeToolbarContributionRegistry.register(
			contribution("rectangle", `default${CUSTOM_SESSION_ID_POSTFIX}`),
		);
		const {result} = renderHook(() =>
			useAppBuilderToolbars({
				viewportId: "viewport",
				namespace: "default",
			}),
		);
		expect(commandIds(result.current.toolbars)).toEqual([
			"rectangle-command",
		]);
	});

	it("orders session and custom contributions together", () => {
		runtimeToolbarContributionRegistry.register(
			contribution("custom", `default${CUSTOM_SESSION_ID_POSTFIX}`, 1),
		);
		runtimeToolbarContributionRegistry.register(
			contribution("session", "default", 2),
		);
		const {result} = renderHook(() =>
			useAppBuilderToolbars({
				viewportId: "viewport",
				namespace: "default",
			}),
		);
		expect(commandIds(result.current.toolbars)).toEqual([
			"custom-command",
			"session-command",
		]);
	});

	it("ignores contributions of other sessions and viewports", () => {
		runtimeToolbarContributionRegistry.register(
			contribution("other-session", `other${CUSTOM_SESSION_ID_POSTFIX}`),
		);
		runtimeToolbarContributionRegistry.register({
			...contribution("other-viewport", "default"),
			viewportId: "other",
		});
		const {result} = renderHook(() =>
			useAppBuilderToolbars({
				viewportId: "viewport",
				namespace: "default",
			}),
		);
		expect(commandIds(result.current.toolbars)).toEqual([]);
	});

	it("follows contributions registered later", () => {
		const {result} = renderHook(() =>
			useAppBuilderToolbars({
				viewportId: "viewport",
				namespace: "default",
			}),
		);
		expect(commandIds(result.current.toolbars)).toEqual([]);
		act(() => {
			runtimeToolbarContributionRegistry.register(
				contribution(
					"rectangle",
					`default${CUSTOM_SESSION_ID_POSTFIX}`,
				),
			);
		});
		expect(commandIds(result.current.toolbars)).toEqual([
			"rectangle-command",
		]);
	});
});

describe("useAppBuilderToolbars definition open state", () => {
	const toolbarContainer = (id: string) => ({
		name: AppBuilderContainerNameType.Toolbar,
		props: {id, defaultOpen: false},
		groups: [],
	});
	const data = (...ids: string[]) =>
		({containers: ids.map(toolbarContainer)}) as unknown as IAppBuilder;
	const renderToolbars = (appBuilderData?: IAppBuilder) =>
		renderHook(
			(props: {appBuilderData?: IAppBuilder}) =>
				useAppBuilderToolbars({...props, viewportId: "viewport"}),
			{initialProps: {appBuilderData}},
		);
	const toolbarOpen = () => useShapeDiverStoreToolbars.getState().toolbarOpen;

	beforeEach(() => {
		useShapeDiverStoreToolbars.setState({
			definitionToolbars: [],
			defaultToolbars: [],
			runtimeToolbars: [],
			runtimeTokens: {},
			toolbarOpen: {},
			definitionToolbarIds: [],
		});
	});

	it("keeps the open state across a render without definition", () => {
		const first = data("main", "closed");
		const {rerender} = renderToolbars(first);
		act(() =>
			useShapeDiverStoreToolbars.getState().setToolbarOpen("main", true),
		);

		rerender({appBuilderData: undefined});
		expect(
			useShapeDiverStoreToolbars.getState().definitionToolbars,
		).toHaveLength(0);
		rerender({appBuilderData: data("main", "closed")});

		expect(toolbarOpen().main).toBe(true);
		expect(toolbarOpen().closed).toBe(false);
	});

	it("forgets a toolbar which is missing in a later definition", () => {
		const {rerender} = renderToolbars(data("main", "other"));
		act(() =>
			useShapeDiverStoreToolbars.getState().setToolbarOpen("main", true),
		);

		rerender({appBuilderData: data("other")});
		expect(toolbarOpen()).not.toHaveProperty("main");
		rerender({appBuilderData: data("main", "other")});

		expect(toolbarOpen().main).toBe(false);
	});
});
