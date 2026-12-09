/**
 * @jest-environment jsdom
 */
import type {IRectangleTransformParameterProps} from "@shapediver/viewer.shared.types";
import {renderHook} from "@testing-library/react";
import {useRectangleTransform} from "../useRectangleTransform";

// SS-10747: the refs the automatic update relies on.
const mockStartTranslation = jest.fn();
let mockPress: unknown;
let mockAdopted: unknown;
const mockRefs: {
	gestureStartedRef?: {current: boolean};
	userMoveRef?: {current: boolean};
} = {};
// the values of the refs when the gizmo constructor ran
const mockRefsAtCreation: {gesture: boolean; userMove: boolean}[] = [];

jest.mock("@AppBuilderLib/shared/lib/logger", () => ({
	Logger: {warn: jest.fn()},
}));
jest.mock(
	"@AppBuilderLib/entities/session/model/useShapeDiverStoreSession",
	() => ({
		useShapeDiverStoreSession: (
			selector: (state: {sessions: object}) => unknown,
		) => selector({sessions: {session: {}}}),
	}),
);
jest.mock(
	"@AppBuilderLib/entities/viewport/model/useShapeDiverStoreViewport",
	() => ({
		useShapeDiverStoreViewport: (
			selector: (state: {viewports: object}) => unknown,
		) => selector({viewports: {viewport: {id: "viewport"}}}),
	}),
);
jest.mock(
	"@shapediver/viewer.features.interaction",
	() => ({
		getNodesByName: () => [],
		matchNodesWithPatterns: () => [],
		RESTRICTION_TYPE: {PLANE: "plane"},
	}),
	{virtual: true},
);
jest.mock(
	"@shapediver/viewer.features.transformation-tools",
	() => ({
		RectangleTransform: jest.fn().mockImplementation(() => {
			mockRefsAtCreation.push({
				gesture: mockRefs.gestureStartedRef!.current,
				userMove: mockRefs.userMoveRef!.current,
			});
			return {
				closed: false,
				close: jest.fn(),
				pause: jest.fn(),
				continue: jest.fn(),
				startTranslation: mockStartTranslation,
			};
		}),
		updateTransformation: jest.fn(),
	}),
	{virtual: true},
);
jest.mock("@shapediver/viewer.session", () => ({
	addListener: jest.fn(),
	removeListener: jest.fn(),
	EVENTTYPE_VIEWPORT: {VIEWPORT_UPDATED: "viewport.updated"},
}));
jest.mock("../../drawing/useRestrictions", () => ({
	useRestrictions: () => ({restrictions: undefined}),
}));
jest.mock("../useConvertDraggingData", () => ({
	useConvertDraggingData: () => ({objects: []}),
}));
jest.mock("../useRectangleTransformEvents", () => {
	const {useRef, useState} = jest.requireActual("react");

	return {
		useRectangleTransformEvents: () => {
			const [transformedNodeNames, setTransformedNodeNames] = useState(
				[],
			);
			const gestureStartedRef = useRef(false);
			const userMoveRef = useRef(false);
			mockRefs.gestureStartedRef = gestureStartedRef;
			mockRefs.userMoveRef = userMoveRef;

			return {
				transformedNodeNames,
				setTransformedNodeNames,
				gestureStartedRef,
				userMoveRef,
			};
		},
	};
});
jest.mock("../useRectangleTransformPreview", () => ({
	selectedNodesKeyOf: (nodes: {node: {id: string}; name: string}[]) =>
		nodes.map((entry) => `${entry.node.id}:${entry.name}`).join("|"),
	useRectangleTransformPreview: () => ({
		takeAdopted: () => mockAdopted,
		takePendingPress: () => mockPress,
	}),
}));

const mockNode = {
	id: "id-box",
	name: "box",
	boundingBox: {isEmpty: () => false},
};
const mockCandidates = [{nodeId: "id-box", name: "box", node: mockNode}];
const mockSelected = ["box"];
const mockAvailable = {};
const mockSetSelected = jest.fn();
jest.mock("../useSelection", () => ({
	useSelection: () => ({
		candidateNodes: mockCandidates,
		selectedNodeNames: mockSelected,
		setSelectedNodeNames: mockSetSelected,
		availableNodeNames: mockAvailable,
	}),
}));

const props = {
	activeMode: "alwaysActive",
	exclusive: true,
	nameFilter: ["box"],
} as IRectangleTransformParameterProps;

const render = () =>
	renderHook(
		({active}: {active: boolean}) =>
			useRectangleTransform(["session"], "viewport", props, active),
		{initialProps: {active: true}},
	);

describe("useRectangleTransform gesture flags (SS-10747)", () => {
	beforeEach(() => {
		mockStartTranslation.mockReset();
		mockRefsAtCreation.length = 0;
		mockPress = undefined;
		mockAdopted = undefined;
	});

	it("marks a gesture when the press which selected the object starts a translation", () => {
		mockPress = {pointerId: 1};
		mockStartTranslation.mockReturnValue(true);

		render();

		expect(mockStartTranslation).toHaveBeenCalledWith(mockPress);
		expect(mockRefs.gestureStartedRef!.current).toBe(true);
	});

	it("does not mark a gesture when the translation did not start", () => {
		mockPress = {pointerId: 1};
		mockStartTranslation.mockReturnValue(false);

		render();

		expect(mockStartTranslation).toHaveBeenCalled();
		expect(mockRefs.gestureStartedRef!.current).toBe(false);
	});

	it("does not mark a gesture without a press", () => {
		render();

		expect(mockStartTranslation).not.toHaveBeenCalled();
		expect(mockRefs.gestureStartedRef!.current).toBe(false);
	});

	it("resets the gesture flag, not a move, before a gizmo is created", () => {
		const {rerender} = render();
		mockRefs.gestureStartedRef!.current = true;
		mockRefs.userMoveRef!.current = true;

		// the gizmo is created again
		rerender({active: false});
		rerender({active: true});

		expect(mockRefsAtCreation).toEqual([
			{gesture: false, userMove: false},
			{gesture: false, userMove: true},
		]);
		expect(mockRefs.gestureStartedRef!.current).toBe(false);
		expect(mockRefs.userMoveRef!.current).toBe(true);
	});

	it("keeps the gesture of a promoted preview", () => {
		mockAdopted = {
			closed: false,
			close: jest.fn(),
			pause: jest.fn(),
			continue: jest.fn(),
			startTranslation: mockStartTranslation,
		};
		const {rerender} = render();
		mockRefs.gestureStartedRef!.current = true;
		mockRefs.userMoveRef!.current = true;

		rerender({active: false});
		rerender({active: true});

		expect(mockRefsAtCreation).toHaveLength(0);
		expect(mockRefs.gestureStartedRef!.current).toBe(true);
		expect(mockRefs.userMoveRef!.current).toBe(true);
	});
});
