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

	// a gizmo created again on updated nodes, off the identity (SS-10747)
	const noisy = [...IDENTITY];
	noisy[1] = -2.8e-4;
	const matrixChanged = (type = "rectangleTransform", id = "component") =>
		act(() =>
			emit("MATRIX_CHANGED", {
				type,
				id,
				nodes: [{id: "node"}],
				transformations: [noisy],
				localTransformations: [noisy],
			}),
		);

	const moved = [...IDENTITY];
	moved[12] = 5;
	const matrixChangedWith = (matrix: number[]) =>
		act(() =>
			emit("MATRIX_CHANGED", {
				type: "rectangleTransform",
				id: "component",
				nodes: [{id: "node"}],
				transformations: [matrix],
				localTransformations: [matrix],
			}),
		);
	const startGesture = () =>
		act(() =>
			emit("GESTURE_START", {
				type: "rectangleTransform",
				id: "component",
			}),
		);

	it("does not report a user move for a matrix change without a gesture", () => {
		const {result} = render();
		matrixChanged();
		expect(result.current.transformedNodeNames).toHaveLength(1);
		expect(result.current.userMoveRef.current).toBe(false);
	});

	it("reports a user move when the gesture ends with a different matrix", () => {
		const {result} = render();
		matrixChanged();
		startGesture();
		matrixChangedWith(moved);
		expect(result.current.userMoveRef.current).toBe(true);
		expect(result.current.gestureStartedRef.current).toBe(false);
	});

	it("reports a move of a node without a stored matrix", () => {
		const {result} = render();
		startGesture();
		matrixChangedWith(moved);
		expect(result.current.userMoveRef.current).toBe(true);
	});

	it("does not report a user move when the gesture ends with the stored matrix", () => {
		const {result} = render();
		matrixChanged();
		startGesture();
		matrixChanged();
		expect(result.current.userMoveRef.current).toBe(false);
		expect(result.current.gestureStartedRef.current).toBe(false);
	});

	it("never clears the flag set by an earlier move", () => {
		const {result} = render();
		startGesture();
		matrixChangedWith(moved);
		// the gizmo is created again: noise without a gesture
		matrixChanged();
		expect(result.current.userMoveRef.current).toBe(true);
	});

	it("ignores matrix changes of other types", () => {
		const {result} = render();
		startGesture();
		matrixChanged("lineTransform");
		expect(result.current.transformedNodeNames).toHaveLength(0);
		expect(result.current.userMoveRef.current).toBe(false);
		expect(result.current.gestureStartedRef.current).toBe(true);
	});

	it("ignores a gesture of another type with the same id", () => {
		const {result} = render();
		emit("GESTURE_START", {type: "lineTransform", id: "component"});
		expect(result.current.gestureStartedRef.current).toBe(false);
	});

	it("removes its listeners on unmount", () => {
		const {unmount} = render();
		const count = () =>
			[...mockListeners.values()].reduce(
				(sum, listeners) => sum + listeners.size,
				0,
			);
		expect(count()).toBeGreaterThan(0);
		unmount();
		expect(count()).toBe(0);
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
