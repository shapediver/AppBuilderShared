/**
 * @jest-environment jsdom
 */
import {act, renderHook} from "@testing-library/react";
import {useRef} from "react";
import {useRectangleTransformPreview} from "../useRectangleTransformPreview";

// SS-10747: the placement which the promotion of a preview reports is not a
// move of the user.
type Listener = (event: unknown) => void;
const mockListeners = new Map<string, Map<string, Listener>>();
const mockGestureAtPromote: boolean[] = [];
let mockGestureRef: {current: boolean} | undefined;
const mockPromote = jest.fn();

jest.mock("@shapediver/viewer.session", () => {
	let token = 0;
	return {
		EVENTTYPE_INTERACTION: {HOVER_ON: "HOVER_ON", SELECT_ON: "SELECT_ON"},
		EVENTTYPE_TRANSFORMATION_TOOLS: {
			HOVER_CHANGED: "HOVER_CHANGED",
			GESTURE_START: "GESTURE_START",
		},
		FLAG_TYPE: {CAMERA_FREEZE: "cameraFreeze"},
		addListener: (type: string, cb: Listener) => {
			const id = `${++token}`;
			if (!mockListeners.has(type)) mockListeners.set(type, new Map());
			mockListeners.get(type)!.set(id, cb);
			return id;
		},
		removeListener: (id: string) =>
			mockListeners.forEach((listeners) => listeners.delete(id)),
	};
});
jest.mock("@shapediver/viewer.features.interaction", () => ({}), {
	virtual: true,
});
jest.mock(
	"@shapediver/viewer.features.transformation-tools",
	() => ({
		RectangleTransform: jest.fn().mockImplementation(() => ({
			closed: false,
			show: true,
			close: jest.fn(),
			setNodes: jest.fn(),
			promote: (id: string) => {
				// the placement matrix change is reported synchronously
				mockGestureAtPromote.push(mockGestureRef!.current);
				mockPromote(id);
			},
		})),
	}),
	{virtual: true},
);

const emit = (type: string, event: unknown) =>
	mockListeners.get(type)?.forEach((cb) => cb(event));

const node = {id: "node", boundingBox: {isEmpty: () => false}};
const candidates = [{name: "text", node}];
const viewportApi = {id: "viewport", addFlag: jest.fn(), removeFlag: jest.fn()};
const nodeNamesRef = {current: new Map<string, string>()};
const selectionGizmoRef = {current: undefined};
const setSelected = jest.fn();
const selected: string[] = [];
const createSettings = () => ({restrictions: {}}) as never;

describe("useRectangleTransformPreview promotion", () => {
	beforeEach(() => {
		mockListeners.clear();
		mockGestureAtPromote.length = 0;
		mockPromote.mockClear();
	});

	it("clears the gesture flag during the promotion and sets it afterwards", () => {
		renderHook(() => {
			const gestureStartedRef = useRef(true);
			mockGestureRef = gestureStartedRef;
			useRectangleTransformPreview({
				enabled: true,
				hidden: false,
				viewportApi: viewportApi as never,
				componentId: "component",
				selectionComponentId: "selection",
				candidateNodes: candidates,
				selectedNodeNames: selected,
				setSelectedNodeNames: setSelected,
				nodeNamesRef,
				selectionGizmoRef,
				createSettings,
				gestureStartedRef,
			});
			return gestureStartedRef;
		});

		// hovering a candidate shows the preview
		act(() =>
			emit("HOVER_ON", {
				viewportId: "viewport",
				manager: {id: "selection"},
				event: {buttons: 0},
				nodes: [node],
			}),
		);
		// a press on the preview (the events hook sets the flag as well)
		mockGestureRef!.current = true;
		act(() =>
			emit("GESTURE_START", {
				type: "rectangleTransform",
				id: "component-preview",
			}),
		);

		expect(mockPromote).toHaveBeenCalledWith("component");
		expect(mockGestureAtPromote).toEqual([false]);
		expect(mockGestureRef!.current).toBe(true);
		expect(setSelected).toHaveBeenCalledWith(["text"]);
	});
});
