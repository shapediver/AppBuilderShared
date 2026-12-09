/**
 * @jest-environment jsdom
 */
import {act, renderHook} from "@testing-library/react";
import {useRectangleTransformEvents} from "../useRectangleTransformEvents";

type Listener = (event: unknown) => void;
const mockListeners = new Map<string, Map<string, Listener>>();

jest.mock("@shapediver/viewer.session", () => {
	let token = 0;
	return {
		EVENTTYPE_TRANSFORMATION_TOOLS: {
			MATRIX_CHANGED: "MATRIX_CHANGED",
			GESTURE_START: "GESTURE_START",
		},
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

jest.mock("@shapediver/viewer.features.transformation-tools", () => ({}), {
	virtual: true,
});

const emit = (type: string, event: unknown) =>
	mockListeners.get(type)?.forEach((cb) => cb(event));

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

const render = () =>
	renderHook(() =>
		useRectangleTransformEvents(
			["text"],
			"component",
			{current: new Map([["node", "text"]])},
			[],
		),
	);

describe("useRectangleTransformEvents gestures", () => {
	beforeEach(() => mockListeners.clear());

	it("does not report a gesture for a matrix change without one", () => {
		const {result} = render();
		// a gizmo created again on updated nodes, off the identity (SS-10747)
		const noisy = [...IDENTITY];
		noisy[1] = -2.8e-4;
		act(() =>
			emit("MATRIX_CHANGED", {
				type: "rectangleTransform",
				id: "component",
				nodes: [{id: "node"}],
				transformations: [noisy],
				localTransformations: [noisy],
			}),
		);
		expect(result.current.transformedNodeNames).toHaveLength(1);
		expect(result.current.gestureStartedRef.current).toBe(false);
	});

	it("reports a gesture on its own rectangle transform or its preview", () => {
		const {result} = render();
		emit("GESTURE_START", {type: "rectangleTransform", id: "component"});
		expect(result.current.gestureStartedRef.current).toBe(true);

		result.current.gestureStartedRef.current = false;
		emit("GESTURE_START", {
			type: "rectangleTransform",
			id: "component-preview",
		});
		expect(result.current.gestureStartedRef.current).toBe(true);
	});

	it("ignores gestures on other rectangle transforms", () => {
		const {result} = render();
		emit("GESTURE_START", {type: "rectangleTransform", id: "other"});
		expect(result.current.gestureStartedRef.current).toBe(false);
	});
});
