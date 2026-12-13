const warn = jest.fn();
const createMaterialDataFromDefinition = jest.fn(async (definition) => ({
	material: definition,
}));
let loadCounter = 0;
// a fresh, distinct object per call, so equality can only come from the definition
const loadMapFromDefinition = jest.fn(async (definition) => ({
	loaded: definition,
	id: ++loadCounter,
}));

// Virtual: hosts without the interaction feature don't install this package.
// A Viewer before 3.23.2 has no "isMaterialMergeEffect" export.
const interactionMock: Record<string, unknown> = {
	__esModule: true,
	isMaterialMergeEffect: () => false,
};
jest.mock("@shapediver/viewer.features.interaction", () => interactionMock, {
	virtual: true,
});

jest.mock("@shapediver/viewer.session", () => ({
	MATERIAL_TYPE: {STANDARD: "standard"},
	MaterialStandardData: class {
		constructor(public properties: unknown) {}
	},
}));

// Virtual: hosts without the ShapeDiver viewport (iJewel) don't install this package.
jest.mock(
	"@shapediver/viewer.viewport",
	() => ({
		MaterialEngine: {
			instance: {
				createMaterialDataFromDefinition: (...args: unknown[]) =>
					createMaterialDataFromDefinition(...args),
				loadMapFromDefinition: (...args: unknown[]) =>
					loadMapFromDefinition(...args),
			},
		},
		POST_PROCESSING_EFFECT_TYPE: {OUTLINE: "outline"},
	}),
	{virtual: true},
);

jest.mock("../logger", () => ({
	Logger: {warn: (...args: unknown[]) => warn(...args)},
}));

import {
	isSameInteractionEffect,
	parseInteractionEffect,
} from "../interactionEffects";

describe("parseInteractionEffect", () => {
	beforeEach(() => {
		warn.mockClear();
		createMaterialDataFromDefinition.mockClear();
		loadMapFromDefinition.mockClear();
	});

	describe("merge", () => {
		it("returns a merge effect without maps and creates no material", async () => {
			const definition = {
				type: "standard",
				merge: true,
				alphaMode: "blend",
			};
			expect(await parseInteractionEffect(definition as never)).toEqual({
				type: "materialMerge",
				definition,
				maps: {},
			});
			expect(createMaterialDataFromDefinition).not.toHaveBeenCalled();
			expect(loadMapFromDefinition).not.toHaveBeenCalled();
		});

		it("loads exactly the maps present, except envMap", async () => {
			const map = "a.png";
			const normalMap = {image: "n.png"};
			const definition = {
				type: "standard",
				merge: true,
				map,
				normalMap,
				envMap: "e.png",
				color: "#ff0000",
			};
			const result = (await parseInteractionEffect(
				definition as never,
			)) as {
				maps: Record<string, unknown>;
			};
			expect(loadMapFromDefinition).toHaveBeenCalledTimes(2);
			expect(loadMapFromDefinition).toHaveBeenCalledWith(map);
			expect(loadMapFromDefinition).toHaveBeenCalledWith(normalMap);
			expect(Object.keys(result.maps).sort()).toEqual([
				"map",
				"normalMap",
			]);
			expect(result.maps.map).toMatchObject({loaded: map});
			expect(result.maps.normalMap).toMatchObject({loaded: normalMap});
		});

		it("leaves out a map that fails to load", async () => {
			loadMapFromDefinition.mockResolvedValueOnce(undefined as never);
			const definition = {
				type: "standard",
				merge: true,
				map: "a.png",
				normalMap: {image: "n.png"},
			};
			const result = (await parseInteractionEffect(
				definition as never,
			)) as {
				maps: Record<string, unknown>;
			};
			expect(Object.keys(result.maps)).toEqual(["normalMap"]);
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls[0][0]).toContain('"map"');
		});

		it("keeps the other maps when one map load rejects", async () => {
			loadMapFromDefinition.mockRejectedValueOnce(new Error("x"));
			const definition = {
				type: "standard",
				merge: true,
				map: "a.png",
				normalMap: {image: "n.png"},
			};
			const result = (await parseInteractionEffect(
				definition as never,
			)) as {
				maps: Record<string, unknown>;
			};
			expect(Object.keys(result.maps)).toEqual(["normalMap"]);
			expect(warn).toHaveBeenCalledTimes(1);
		});

		it.each([[false], ["true"], [undefined]])(
			"keeps the replace path for merge %p",
			async (merge) => {
				const definition = {
					type: "standard",
					merge,
					alphaMode: "blend",
				};
				expect(
					await parseInteractionEffect(definition as never),
				).toEqual({
					material: definition,
				});
				expect(createMaterialDataFromDefinition).toHaveBeenCalledTimes(
					1,
				);
				expect(loadMapFromDefinition).not.toHaveBeenCalled();
			},
		);

		it("warns once and replaces when the Viewer has no merge support", async () => {
			const supported = interactionMock.isMaterialMergeEffect;
			delete interactionMock.isMaterialMergeEffect;
			try {
				const definition = {
					type: "standard",
					merge: true,
					alphaMode: "opaque",
				};
				for (let i = 0; i < 2; i++) {
					expect(
						await parseInteractionEffect(definition as never),
					).toEqual({material: definition});
				}
				expect(createMaterialDataFromDefinition).toHaveBeenCalledTimes(
					2,
				);
				expect(loadMapFromDefinition).not.toHaveBeenCalled();
				expect(warn).toHaveBeenCalledTimes(1);
				expect(warn.mock.calls[0][0]).toContain("3.23.2");
			} finally {
				interactionMock.isMaterialMergeEffect = supported;
			}
		});

		it("accepts a merge definition without a type", async () => {
			const definition = {merge: true, alphaMode: "opaque"};
			expect(await parseInteractionEffect(definition as never)).toEqual({
				type: "materialMerge",
				definition,
				maps: {},
			});
			expect(createMaterialDataFromDefinition).not.toHaveBeenCalled();
			expect(warn).not.toHaveBeenCalled();
		});

		it("warns once and returns undefined for a type-less merge without Viewer support", async () => {
			const supported = interactionMock.isMaterialMergeEffect;
			delete interactionMock.isMaterialMergeEffect;
			try {
				const definition = {
					merge: true,
					alphaMode: "opaque",
					note: "x",
				};
				for (let i = 0; i < 2; i++) {
					expect(
						await parseInteractionEffect(definition as never),
					).toBeUndefined();
				}
				expect(createMaterialDataFromDefinition).not.toHaveBeenCalled();
				expect(warn).toHaveBeenCalledTimes(1);
				expect(warn.mock.calls[0][0]).toContain("needs Viewer");
			} finally {
				interactionMock.isMaterialMergeEffect = supported;
			}
		});

		it("keeps a pulse effect that has merge: true", async () => {
			const pulse = {merge: true, type: "pulse", color: "#fff"};
			expect(await parseInteractionEffect(pulse as never)).toBe(pulse);
			expect(warn).not.toHaveBeenCalled();
		});

		it("compares merge effects by definition", async () => {
			const a = {type: "standard", merge: true, map: "a.png"};
			const first = await parseInteractionEffect({...a} as never);
			const second = await parseInteractionEffect({...a} as never);
			const other = await parseInteractionEffect({
				...a,
				map: "b.png",
			} as never);
			expect(isSameInteractionEffect(first, second)).toBe(true);
			expect(isSameInteractionEffect(first, other)).toBe(false);
			expect(isSameInteractionEffect(undefined, first)).toBe(false);
			// A map that failed to load before and loads now is a change.
			expect(
				isSameInteractionEffect(
					{...(first as object), maps: {}},
					first,
				),
			).toBe(false);
			expect(
				isSameInteractionEffect({type: "pulse"}, {type: "pulse"}),
			).toBe(true);
		});
	});

	it("passes null and undefined through", async () => {
		expect(await parseInteractionEffect(null)).toBeNull();
		expect(await parseInteractionEffect(undefined)).toBeUndefined();
	});

	it("accepts outline and pulse effects", async () => {
		const outline = {type: "outline", properties: {}};
		const pulse = {type: "pulse", intensity: 0};
		expect(await parseInteractionEffect(outline as never)).toBe(outline);
		expect(await parseInteractionEffect(pulse as never)).toBe(pulse);
		expect(warn).not.toHaveBeenCalled();
	});

	it("drops an effect without a valid type and warns once", async () => {
		// The "Move Vase" dragging parameters of SS-10616 sent this value.
		const invalid = {type: null, intensity: 0};
		expect(await parseInteractionEffect(invalid as never)).toBeUndefined();
		expect(await parseInteractionEffect(invalid as never)).toBeUndefined();
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0][0]).toContain('{"type":null,"intensity":0}');
	});

	it("drops an unsupported post-processing type", async () => {
		const bloom = {type: "selectiveBloom", properties: {}};
		expect(await parseInteractionEffect(bloom as never)).toBeUndefined();
		expect(warn).toHaveBeenCalledTimes(1);
	});
});
