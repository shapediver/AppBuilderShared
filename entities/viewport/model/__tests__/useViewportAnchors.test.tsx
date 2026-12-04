/** @jest-environment jsdom */
import {useShapeDiverStoreViewportAnchors} from "@AppBuilderLib/entities/viewport-anchor/model/useShapeDiverStoreViewportAnchors";
import {
	AppBuilderContainerNameType,
	IAppBuilderContainer,
} from "@AppBuilderLib/features/appbuilder/config/appbuilder";
import {renderHook} from "@testing-library/react";
import {useViewportAnchors} from "../useViewportAnchors";

const anchor2d = (id: string) =>
	({
		name: AppBuilderContainerNameType.Anchor2d,
		props: {id},
	}) as unknown as IAppBuilderContainer;

const open = {[AppBuilderContainerNameType.Anchor2d]: true};

const rememberedIds = () =>
	Object.keys(
		useShapeDiverStoreViewportAnchors.getState().showContentMap.vp ?? {},
	).sort();

describe("useViewportAnchors remembered open state", () => {
	let warn: jest.SpyInstance;

	beforeEach(() => {
		// anchors render nothing without registered components and only warn
		warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
		useShapeDiverStoreViewportAnchors.setState({
			anchors: {},
			showContentMap: {vp: {x: {...open}, y: {...open}}},
			definitionAnchorIds: undefined,
			dragOffsetMap: {},
		});
	});

	afterEach(() => warn.mockRestore());

	it("forgets only anchors that left the definition", () => {
		const {rerender} = renderHook(
			({containers}: {containers?: IAppBuilderContainer[]}) =>
				useViewportAnchors({namespace: "ns", containers}),
			{initialProps: {containers: [anchor2d("x"), anchor2d("y")]}},
		);
		expect(rememberedIds()).toEqual(["x", "y"]);

		// no definition: nothing is forgotten, the previous ids are kept
		rerender({containers: undefined});
		expect(rememberedIds()).toEqual(["x", "y"]);

		rerender({containers: [anchor2d("y")]});
		expect(rememberedIds()).toEqual(["y"]);
		expect(
			useShapeDiverStoreViewportAnchors.getState().showContentMap.vp.y[
				AppBuilderContainerNameType.Anchor2d
			],
		).toBe(true);

		// x returns: it is not forgotten again, nothing else is removed
		rerender({containers: [anchor2d("x"), anchor2d("y")]});
		expect(rememberedIds()).toEqual(["y"]);
	});

	it("compares with the latest definition, not the first one", () => {
		useShapeDiverStoreViewportAnchors.setState({
			showContentMap: {vp: {x: {...open}}},
		});
		const {rerender} = renderHook(
			({containers}: {containers?: IAppBuilderContainer[]}) =>
				useViewportAnchors({namespace: "ns", containers}),
			{initialProps: {containers: [anchor2d("x")]}},
		);

		rerender({containers: [anchor2d("x"), anchor2d("z")]});
		useShapeDiverStoreViewportAnchors.setState({
			showContentMap: {vp: {x: {...open}, z: {...open}}},
		});
		expect(rememberedIds()).toEqual(["x", "z"]);

		rerender({containers: [anchor2d("x")]});
		expect(rememberedIds()).toEqual(["x"]);
		expect(
			useShapeDiverStoreViewportAnchors.getState().showContentMap.vp.x[
				AppBuilderContainerNameType.Anchor2d
			],
		).toBe(true);
	});
});
