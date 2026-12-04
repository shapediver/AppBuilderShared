import {
	AppBuilderContainerNameType,
	IAppBuilderContainer,
} from "@AppBuilderLib/features/appbuilder/config/appbuilder";
import {collectDefinitionAnchorIds} from "../collectDefinitionAnchorIds";

describe("collectDefinitionAnchorIds", () => {
	it("collects the ids of 2D and 3D anchors only", () => {
		const containers = [
			{name: AppBuilderContainerNameType.Anchor2d, props: {id: "a2"}},
			{name: AppBuilderContainerNameType.Anchor3d, props: {id: "a3"}},
			{name: AppBuilderContainerNameType.Toolbar, props: {id: "tb"}},
			{name: AppBuilderContainerNameType.Left, props: {}},
		] as unknown as IAppBuilderContainer[];

		expect([...collectDefinitionAnchorIds(containers)]).toEqual([
			"a2",
			"a3",
		]);
	});

	it("returns an empty set for no containers", () => {
		expect(collectDefinitionAnchorIds([]).size).toBe(0);
	});
});
