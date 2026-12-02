/**
 * @jest-environment jsdom
 */
import type {IShapeDiverParameter} from "@AppBuilderLib/entities/parameter/config/parameter";
import type {
	IAppBuilder,
	IAppBuilderControlActionRef,
} from "@AppBuilderLib/features/appbuilder/config/appbuilder";
import type {ListActionControlsToolSettings} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import {ResParameterType} from "@shapediver/sdk.geometry-api-sdk-v2";
import type {AgentToolsDeps} from "../model/agentToolsDeps";
import {handleTriggerActionControl} from "../model/handlers/triggerActionControl";
import {runActionControl} from "../model/runActionControl";

const defaultListSettings: ListActionControlsToolSettings = {
	name: "list_action_controls",
};

const emptyApp: IAppBuilder = {version: "1.0", containers: []};

function actionRef(
	overrides: Partial<IAppBuilderControlActionRef> &
		Pick<IAppBuilderControlActionRef, "definition">,
): IAppBuilderControlActionRef {
	return overrides;
}

function param(
	id: string,
	opts: {type?: ResParameterType} = {},
): IShapeDiverParameter<unknown> {
	return {
		definition: {
			id,
			name: id,
			type: opts.type ?? ResParameterType.FLOAT,
			hidden: false,
			defval: 0,
			min: 0,
			max: 100,
		},
		state: {uiValue: 1},
		actions: {isValid: () => true},
		acceptRejectMode: false,
	} as unknown as IShapeDiverParameter<unknown>;
}

function createDeps(overrides: Partial<AgentToolsDeps> = {}): AgentToolsDeps {
	return {
		controllerNamespace: "c",
		getLiveParameters: () => [],
		listSessionNamespaces: () => ["c"],
		getAppBuilder: () => emptyApp,
		batchParameterValueUpdate: jest.fn().mockResolvedValue(undefined),
		getDefaultToolbarActions: () => [
			actionRef({definition: {type: "undo", props: {}}}),
		],
		createModelState: jest.fn().mockResolvedValue({success: true}),
		importModelState: jest.fn().mockResolvedValue({success: true}),
		undo: jest.fn().mockResolvedValue({success: true}),
		redo: jest.fn().mockResolvedValue({success: true}),
		resetParameters: jest.fn().mockResolvedValue({success: true}),
		getViewportId: () => "vp",
		setCamera: jest.fn().mockResolvedValue({success: true}),
		getCamera: () => undefined,
		getScreenshot: jest.fn().mockResolvedValue(undefined),
		getAvailableNodes: () => [],
		getOutputByName: () => undefined,
		getExportByName: () => undefined,
		listExports: () => [],
		...overrides,
	};
}

describe("handleTriggerActionControl", () => {
	it("returns does not exist when the name is unknown", async () => {
		const result = await handleTriggerActionControl(
			{name: "missing"},
			defaultListSettings,
			createDeps(),
		);

		expect(result).toEqual({
			success: false,
			message: 'Action "missing" does not exist.',
		});
	});

	it("calls deps.undo for a listed undo action", async () => {
		const deps = createDeps();
		const result = await handleTriggerActionControl(
			{name: "undo"},
			defaultListSettings,
			deps,
		);

		expect(deps.undo).toHaveBeenCalledTimes(1);
		expect(result).toEqual({success: true});
	});

	it("returns success false with a message string when input fails Zod", async () => {
		const result = await handleTriggerActionControl(
			{name: "undo", extra: true},
			defaultListSettings,
			createDeps(),
		);

		expect(result.success).toBe(false);
		expect(typeof result.message).toBe("string");
		expect(result).not.toHaveProperty("errors");
	});

	it("treats a filtered-out action as unknown", async () => {
		const result = await handleTriggerActionControl(
			{name: "undo"},
			{name: "list_action_controls", filter: {types: ["sound"]}},
			createDeps(),
		);

		expect(result).toEqual({
			success: false,
			message: 'Action "undo" does not exist.',
		});
	});

	it("matches listed name from label", async () => {
		const deps = createDeps({
			getDefaultToolbarActions: () => [
				actionRef({
					label: "Undo",
					definition: {type: "undo", props: {}},
				}),
			],
		});

		const result = await handleTriggerActionControl(
			{name: "Undo"},
			defaultListSettings,
			deps,
		);

		expect(deps.undo).toHaveBeenCalledTimes(1);
		expect(result).toEqual({success: true});
	});

	it("triggers an embedded settings.actions ref", async () => {
		const deps = createDeps({getDefaultToolbarActions: () => []});
		const result = await handleTriggerActionControl(
			{name: "save"},
			{
				name: "list_action_controls",
				actions: [
					{
						action: {
							id: "save",
							definition: {
								type: "createModelState",
								props: {includeImage: true},
							},
						},
					},
				],
			},
			deps,
		);

		expect(deps.createModelState).toHaveBeenCalledWith({
			includeImage: true,
		});
		expect(result).toEqual({success: true});
	});
});

describe("runActionControl", () => {
	it("returns not supported for custom and unsupported types", async () => {
		const result = await runActionControl(
			actionRef({
				id: "fs",
				definition: {type: "fullscreen", props: {}},
			}),
			createDeps(),
		);

		expect(result).toEqual({
			success: false,
			message: "not supported",
		});
	});

	it("returns addToCart is not available when the dep is missing", async () => {
		const result = await runActionControl(
			actionRef({
				definition: {type: "addToCart", props: {productId: "sku"}},
			}),
			createDeps(),
		);

		expect(result).toEqual({
			success: false,
			message: "addToCart is not available",
		});
	});

	it("calls deps.addToCart with props when present", async () => {
		const addToCart = jest.fn().mockResolvedValue({success: true});
		const props = {productId: "sku", quantity: 2};
		const result = await runActionControl(
			actionRef({definition: {type: "addToCart", props}}),
			createDeps({addToCart}),
		);

		expect(addToCart).toHaveBeenCalledWith(props);
		expect(result).toEqual({success: true});
	});

	it("returns camera is not available when the host runner is missing", async () => {
		const result = await runActionControl(
			actionRef({
				definition: {
					type: "camera",
					props: {
						type: "assign",
						props: {camera: {name: "Front"}},
					},
				},
			}),
			createDeps(),
		);

		expect(result).toEqual({
			success: false,
			message: "camera is not available",
		});
	});

	it("calls deps.runCameraAction with the definition", async () => {
		const definition = {
			type: "camera" as const,
			props: {
				type: "assign" as const,
				props: {camera: {name: "Front"}},
			},
		};
		const runCameraAction = jest.fn().mockResolvedValue({success: true});
		const result = await runActionControl(
			actionRef({definition}),
			createDeps({runCameraAction}),
		);

		expect(runCameraAction).toHaveBeenCalledWith(definition);
		expect(result).toEqual({success: true});
	});

	it("runs nested executeActions through deps.runCameraAction", async () => {
		const nested = {
			type: "camera" as const,
			props: {
				type: "assign" as const,
				props: {camera: {name: "Front"}},
			},
		};
		const runCameraAction = jest.fn().mockResolvedValue({success: true});
		const result = await runActionControl(
			actionRef({
				definition: {
					type: "executeActions",
					props: {
						mode: "sequential",
						actions: [nested],
					},
				},
			}),
			createDeps({runCameraAction}),
		);

		expect(runCameraAction).toHaveBeenCalledWith(nested);
		expect(result).toEqual({
			success: true,
			props: {results: [{success: true}]},
		});
	});

	it("returns nested results in action order for parallel executeActions", async () => {
		const first = {
			type: "camera" as const,
			props: {
				type: "assign" as const,
				props: {camera: {name: "Front"}},
			},
		};
		const second = {
			type: "camera" as const,
			props: {
				type: "assign" as const,
				props: {camera: {name: "Back"}},
			},
		};
		const runCameraAction = jest
			.fn()
			.mockResolvedValueOnce({success: true, message: "first"})
			.mockResolvedValueOnce({success: true, message: "second"});
		const result = await runActionControl(
			actionRef({
				definition: {
					type: "executeActions",
					props: {
						mode: "parallel",
						actions: [first, second],
					},
				},
			}),
			createDeps({runCameraAction}),
		);

		expect(result).toEqual({
			success: true,
			props: {
				results: [
					{success: true, message: "first"},
					{success: true, message: "second"},
				],
			},
		});
	});

	it("returns the host camera runner failure", async () => {
		const result = await runActionControl(
			actionRef({
				definition: {
					type: "camera",
					props: {
						type: "assign",
						props: {camera: {name: "Missing"}},
					},
				},
			}),
			createDeps({
				runCameraAction: jest.fn().mockResolvedValue({
					success: false,
					message: 'Camera "Missing" not found.',
				}),
			}),
		);

		expect(result).toEqual({
			success: false,
			message: 'Camera "Missing" not found.',
		});
	});

	it("runs camera even when ComponentContext also claims the action", async () => {
		const runCameraAction = jest.fn().mockResolvedValue({success: true});
		const result = await runActionControl(
			actionRef({
				label: "Zoom extents",
				definition: {
					type: "camera",
					props: {type: "zoomTo", props: {}},
				},
			}),
			createDeps({
				runCameraAction,
				isCustomComponentContextAction: () => true,
			}),
		);

		expect(runCameraAction).toHaveBeenCalled();
		expect(result).toEqual({success: true});
	});

	it("maps setParameterValues definition props through resolve helpers", async () => {
		const batchParameterValueUpdate = jest
			.fn()
			.mockResolvedValue(undefined);
		const deps = createDeps({
			getLiveParameters: () => [param("width")],
			batchParameterValueUpdate,
		});

		const result = await runActionControl(
			actionRef({
				definition: {
					type: "setParameterValues",
					props: {
						parameterValues: [
							{
								parameter: {name: "width"},
								value: "10",
							},
						],
					},
				},
			}),
			deps,
		);

		expect(batchParameterValueUpdate).toHaveBeenCalledWith({
			c: {width: "10"},
		});
		expect(result).toEqual({success: true});
	});

	it("updateMode complete leaves the batch unchanged and returns the first error", async () => {
		const batchParameterValueUpdate = jest
			.fn()
			.mockResolvedValue(undefined);
		const height = param("height");
		height.actions.isValid = () => false;
		const deps = createDeps({
			getLiveParameters: () => [param("width"), height],
			batchParameterValueUpdate,
		});

		const result = await runActionControl(
			actionRef({
				definition: {
					type: "setParameterValues",
					props: {
						updateMode: "complete",
						parameterValues: [
							{parameter: {name: "width"}, value: "10"},
							{parameter: {name: "height"}, value: "nope"},
						],
					},
				},
			}),
			deps,
		);

		expect(batchParameterValueUpdate).not.toHaveBeenCalled();
		expect(result.success).toBe(false);
		expect(result.message).toContain('parameter "height"');
	});

	it("returns not supported for setParameterValue with source only", async () => {
		const batchParameterValueUpdate = jest
			.fn()
			.mockResolvedValue(undefined);
		const deps = createDeps({
			getLiveParameters: () => [param("width")],
			batchParameterValueUpdate,
		});

		const result = await runActionControl(
			actionRef({
				definition: {
					type: "setParameterValue",
					props: {
						parameter: {name: "width"},
						source: {type: "screenshot", props: {}},
					},
				},
			}),
			deps,
		);

		expect(result).toEqual({
			success: false,
			message: "not supported",
		});
		expect(batchParameterValueUpdate).not.toHaveBeenCalled();
	});

	it("fails the whole setParameterValues batch when any item is source-only", async () => {
		const batchParameterValueUpdate = jest
			.fn()
			.mockResolvedValue(undefined);
		const deps = createDeps({
			getLiveParameters: () => [param("width"), param("height")],
			batchParameterValueUpdate,
		});

		const result = await runActionControl(
			actionRef({
				definition: {
					type: "setParameterValues",
					props: {
						parameterValues: [
							{
								parameter: {name: "width"},
								value: "10",
							},
							{
								parameter: {name: "height"},
								source: {type: "screenshot", props: {}},
							},
						],
					},
				},
			}),
			deps,
		);

		expect(result).toEqual({
			success: false,
			message: "not supported",
		});
		expect(batchParameterValueUpdate).not.toHaveBeenCalled();
	});

	it("returns not supported for ComponentContext-only types", async () => {
		const result = await runActionControl(
			actionRef({
				id: "fs",
				definition: {type: "fullscreen", props: {}},
			}),
			createDeps({
				isCustomComponentContextAction: () => true,
			}),
		);

		expect(result).toEqual({
			success: false,
			message: "not supported",
		});
	});

	it("does not let ComponentContext block first-party handlers", async () => {
		const createModelState = jest.fn().mockResolvedValue({success: true});
		const result = await runActionControl(
			actionRef({
				definition: {type: "createModelState", props: {}},
			}),
			createDeps({
				createModelState,
				isCustomComponentContextAction: () => true,
			}),
		);

		expect(createModelState).toHaveBeenCalled();
		expect(result).toEqual({success: true});
	});

	it("runs createModelState when isCustomComponentContextAction is omitted", async () => {
		const createModelState = jest.fn().mockResolvedValue({success: true});
		const result = await runActionControl(
			actionRef({
				definition: {
					type: "createModelState",
					props: {includeImage: true},
				},
			}),
			createDeps({createModelState}),
		);

		expect(createModelState).toHaveBeenCalledWith({includeImage: true});
		expect(result).toEqual({success: true});
	});

	it("returns createModelState failure message", async () => {
		const result = await runActionControl(
			actionRef({
				definition: {type: "createModelState", props: {}},
			}),
			createDeps({
				createModelState: jest.fn().mockResolvedValue({
					success: false,
					message: "save failed",
				}),
			}),
		);

		expect(result).toEqual({
			success: false,
			message: "save failed",
		});
	});

	it("still calls importModelState when props have no id", async () => {
		const importModelState = jest.fn().mockResolvedValue({success: true});
		const result = await runActionControl(
			actionRef({
				definition: {type: "importModelState", props: {}},
			}),
			createDeps({importModelState}),
		);

		expect(importModelState).toHaveBeenCalled();
		expect(result).toEqual({success: true});
	});

	it("returns success false when importModelState throws", async () => {
		const result = await runActionControl(
			actionRef({
				definition: {type: "importModelState", props: {}},
			}),
			createDeps({
				importModelState: jest
					.fn()
					.mockRejectedValue(new Error("boom")),
			}),
		);

		expect(result).toEqual({success: false, message: "boom"});
	});

	it("calls deps.redo and deps.resetParameters", async () => {
		const deps = createDeps();

		await expect(
			runActionControl(
				actionRef({definition: {type: "redo", props: {}}}),
				deps,
			),
		).resolves.toEqual({success: true});
		expect(deps.redo).toHaveBeenCalledTimes(1);

		await expect(
			runActionControl(
				actionRef({
					definition: {type: "resetParameterValues", props: {}},
				}),
				deps,
			),
		).resolves.toEqual({success: true});
		expect(deps.resetParameters).toHaveBeenCalledWith("c");
	});

	it("returns not supported for sound unless playSound exists", async () => {
		const sound = actionRef({
			definition: {type: "sound", props: {href: "s.mp3"}},
		});

		await expect(runActionControl(sound, createDeps())).resolves.toEqual({
			success: false,
			message: "not supported",
		});

		const playSound = jest.fn().mockResolvedValue({success: true});
		await expect(
			runActionControl(sound, createDeps({playSound})),
		).resolves.toEqual({success: true});
		expect(playSound).toHaveBeenCalledWith({href: "s.mp3"});
	});

	it("returns success false when a handler throws", async () => {
		const result = await runActionControl(
			actionRef({definition: {type: "undo", props: {}}}),
			createDeps({
				undo: jest.fn().mockRejectedValue(new Error("history empty")),
			}),
		);

		expect(result).toEqual({
			success: false,
			message: "history empty",
		});
	});
});
