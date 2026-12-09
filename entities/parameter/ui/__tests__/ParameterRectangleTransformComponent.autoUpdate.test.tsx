/**
 * @jest-environment jsdom
 */
import {createToolbarCommand} from "@AppBuilderLib/features/appbuilder/model/createToolbarItems";
import {act, render} from "@testing-library/react";
import ParameterRectangleTransformComponent from "../ParameterRectangleTransformComponent";

// SS-10747: the automatic scene update sends a move of the user only.
const handleChange = jest.fn();
const resetToDefault = jest.fn();
const cancelPendingChange = jest.fn();
const setOnCancelCallback = jest.fn();
const mockState = {
	commitValue: undefined,
	commitRevision: 0,
	uiValue: undefined,
};
const mockDefinition = {
	id: "p1",
	name: "Text",
	settings: {},
};
const mockActions = {setDisableOtherParameters: jest.fn()};
const mockSessionDependencies = ["session"];
const mockCommons: {executing: boolean} = {executing: false};

jest.mock("../../model/useParameterComponentCommons", () => ({
	useParameterComponentCommons: () => ({
		actions: mockActions,
		definition: mockDefinition,
		handleChange,
		setOnCancelCallback,
		onCancel: undefined,
		disabled: false,
		showReset: false,
		resetToDefault,
		value: undefined,
		state: mockState,
		sessionDependencies: mockSessionDependencies,
		executing: mockCommons.executing,
		busy: mockCommons.executing,
		cancelPendingChange,
	}),
}));

const mockUserMoveRef = {current: false};
let mockTransformedNodeNames: {
	name: string;
	transformation: number[];
	localTransformations?: number[];
}[] = [];
const mockSelectedNodeNames = ["text"];
const mockSetTransformedNodeNames = jest.fn();
const mockSetSelectedNodeNames = jest.fn();
const mockRestoreTransformedNodeNames = jest.fn(() => false);
const mockCloseTransform = jest.fn();
jest.mock("../../model/interaction/useRectangleTransform", () => ({
	useRectangleTransform: () => ({
		candidateNodes: [],
		transformedNodeNames: mockTransformedNodeNames,
		setTransformedNodeNames: mockSetTransformedNodeNames,
		selectedNodeNames: mockSelectedNodeNames,
		setSelectedNodeNames: mockSetSelectedNodeNames,
		restoreTransformedNodeNames: mockRestoreTransformedNodeNames,
		closeTransform: mockCloseTransform,
		keptMinimumSelection: 0,
		userMoveRef: mockUserMoveRef,
	}),
}));

jest.mock("@shapediver/viewer.session", () => ({
	validateRectangleTransformParameterSettings: () => ({
		success: true,
		data: {
			props: {
				activeMode: "alwaysActive",
				automaticSceneUpdate: true,
				automaticSceneUpdateTimeout: 250,
			},
		},
	}),
}));
jest.mock("@shapediver/viewer.features.interaction", () => ({}), {
	virtual: true,
});
jest.mock("@AppBuilderLib/entities/viewport/model/useViewportId", () => ({
	useViewportId: () => ({viewportId: "viewport"}),
}));
jest.mock("../../model/useAutomaticSceneUpdatePointerHold", () => ({
	useAutomaticSceneUpdatePointerHold: jest.fn(),
}));
jest.mock("../../model/interaction/useInteractionEngine", () => ({
	useInteractionEnginePause: jest.fn(),
}));
jest.mock("../../model/interaction/useInteractionOwnership", () => ({
	useInteractionOwnership: () => ({
		ownershipBlocked: false,
		tryAcquireClaim: () => true,
	}),
}));
jest.mock("../../model/interaction/useInteractionRequestLifecycle", () => ({
	useInteractionRequestLifecycle: () => ({takeOverInteraction: jest.fn()}),
}));
jest.mock("../../model/interaction/useInteractionToolbarContribution", () => ({
	useInteractionToolbarContribution: jest.fn(),
}));
jest.mock("../../model/interaction/useSelectionActionTarget", () => ({
	useSelectionActionTarget: jest.fn(),
}));
jest.mock(
	"@AppBuilderLib/features/notifications/model/useNotificationStore",
	() => ({
		useNotificationStore: () => ({error: jest.fn()}),
	}),
);
jest.mock("@AppBuilderLib/shared/lib/logger", () => ({
	Logger: {warn: jest.fn()},
}));
jest.mock("@mantine/core", () => ({
	useProps: (_name: string, defaults: object, props: object) => ({
		...defaults,
		...props,
	}),
	Box: () => null,
	Button: () => null,
	Flex: () => null,
	Group: () => null,
	Loader: () => null,
	Stack: () => null,
	Text: () => null,
}));
jest.mock("../ParameterWrapperComponent", () => () => null);
jest.mock("../ParameterLabelComponent", () => () => null);
jest.mock("../ParameterResetRow", () => () => null);
jest.mock("@AppBuilderLib/shared/ui/icon/Icon", () => () => null);
jest.mock("@AppBuilderLib/shared/ui/text/TextWeighted", () => () => null);
jest.mock(
	"@AppBuilderLib/features/appbuilder/ui/AppBuilderToolbarIconButton",
	() => ({AppBuilderLabeledActionIcon: () => null}),
);
jest.mock(
	"@AppBuilderLib/features/appbuilder/model/createToolbarItems",
	() => ({
		createToolbarCheckboxItem: jest.fn(),
		createToolbarCommand: jest.fn((command: object) => command),
	}),
);

// jsdom has no structuredClone
global.structuredClone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
// a gizmo created again on updated nodes, off the identity by rounding
const noisy = [...IDENTITY];
noisy[1] = 2.8e-4;
// a real move
const moved = [...IDENTITY];
moved[12] = 5;

const matrixOf = (matrix: number[]) => ({
	name: "text",
	transformation: matrix,
	localTransformations: matrix,
});

const renderComponent = () =>
	render(
		<ParameterRectangleTransformComponent
			namespace="session"
			parameterId="p1"
		/>,
	);

/**
 * A matrix change arrives: the hook state holds a new array. The hook sets
 * userMoveRef when the matrix change ending a gesture moved a node.
 */
const emitMatrix = (
	rerender: () => void,
	matrix: number[],
	userMove: boolean,
) => {
	if (userMove) mockUserMoveRef.current = true;
	mockTransformedNodeNames = [matrixOf(matrix)];
	act(() => rerender());
};

describe("ParameterRectangleTransformComponent automatic scene update", () => {
	beforeEach(() => {
		jest.useFakeTimers();
		handleChange.mockClear();
		mockCommons.executing = false;
		mockUserMoveRef.current = false;
		mockTransformedNodeNames = [];
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	const renderAgain = () => {
		const {rerender} = renderComponent();
		return () =>
			rerender(
				<ParameterRectangleTransformComponent
					namespace="session"
					parameterId="p1"
				/>,
			);
	};

	it("does not send a matrix off the identity by rounding without a move", () => {
		const again = renderAgain();

		emitMatrix(again, noisy, false);
		act(() => {
			jest.runAllTimers();
		});

		expect(handleChange).not.toHaveBeenCalled();
	});

	it("sends a move once and consumes the flag", () => {
		const again = renderAgain();

		emitMatrix(again, moved, true);
		act(() => {
			jest.runAllTimers();
		});

		expect(handleChange).toHaveBeenCalledTimes(1);
		expect(handleChange).toHaveBeenCalledWith(expect.any(String), 250);
		expect(mockUserMoveRef.current).toBe(false);
	});

	it("sends a move made during a computation once it ended", () => {
		const again = renderAgain();

		mockCommons.executing = true;
		emitMatrix(again, moved, true);
		expect(handleChange).not.toHaveBeenCalled();
		expect(mockUserMoveRef.current).toBe(true);

		mockCommons.executing = false;
		act(() => again());
		act(() => {
			jest.runAllTimers();
		});

		expect(handleChange).toHaveBeenCalledTimes(1);
	});

	it("sends one move per computation although the recreated gizmo reports noise", () => {
		const again = renderAgain();

		// the user moves, the move is sent
		emitMatrix(again, moved, true);
		expect(handleChange).toHaveBeenCalledTimes(1);

		// the model computes, the gizmo is created again and reports noise
		mockCommons.executing = true;
		act(() => again());
		emitMatrix(again, noisy, false);
		mockCommons.executing = false;
		act(() => again());
		act(() => {
			jest.runAllTimers();
		});

		expect(handleChange).toHaveBeenCalledTimes(1);
	});

	it("drops an unsent move when Clear is used", () => {
		const again = renderAgain();

		// a move which is not sent: a computation runs
		mockCommons.executing = true;
		emitMatrix(again, moved, true);
		expect(mockUserMoveRef.current).toBe(true);

		const clear = (createToolbarCommand as jest.Mock).mock.calls
			.map(([command]) => command as {id: string; execute: () => void})
			.reverse()
			.find((command) => command.id.endsWith("-clear"));
		act(() => clear!.execute());
		expect(mockUserMoveRef.current).toBe(false);

		// the gizmo is created again after the computation and reports noise
		emitMatrix(again, noisy, false);
		mockCommons.executing = false;
		act(() => again());
		act(() => {
			jest.runAllTimers();
		});

		expect(handleChange).not.toHaveBeenCalled();
	});

	it("drops the flag of a move which is no longer a transformation", () => {
		const again = renderAgain();

		mockUserMoveRef.current = true;
		emitMatrix(again, IDENTITY, false);

		expect(mockUserMoveRef.current).toBe(false);
		expect(handleChange).not.toHaveBeenCalled();
	});
});
