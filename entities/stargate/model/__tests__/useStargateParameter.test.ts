/**
 * @jest-environment jsdom
 */
import {ERROR_TYPE_NO_CLIENT} from "@AppBuilderLib/entities/stargate/api/useStargateGetData";
import {NetworkStatus} from "@AppBuilderLib/entities/stargate/config/stargate";
import {useShapeDiverStoreStargate} from "@AppBuilderLib/entities/stargate/model/useShapeDiverStoreStargate";
import {ResParameterType} from "@shapediver/sdk.geometry-api-sdk-v2";
import {act, renderHook, waitFor} from "@testing-library/react";
import {
	ParameterStatusEnum,
	useStargateParameter,
} from "../useStargateParameter";

const mockGetParameterData = jest.fn();
const mockNotifications = {error: jest.fn(), warning: jest.fn()};

jest.mock("@AppBuilderLib/entities/stargate/api/useStargateGetData", () => ({
	...jest.requireActual(
		"@AppBuilderLib/entities/stargate/api/useStargateGetData",
	),
	useStargateGetData: () => ({getParameterData: mockGetParameterData}),
}));

jest.mock(
	"@AppBuilderLib/entities/stargate/model/useShapeDiverStoreStargate",
	() => {
		const {create} = jest.requireActual("zustand");
		return {
			getStargateSDK: jest.fn(),
			useShapeDiverStoreStargate: create(() => ({
				networkStatus: "connected",
				selectedClient: {id: "client"},
				getSupportedData: jest.fn(),
				registerReference: jest.fn(),
			})),
		};
	},
);

jest.mock(
	"@AppBuilderLib/features/notifications/model/useNotificationStore",
	() => ({useNotificationStore: () => mockNotifications}),
);

const supported = {parameterTypes: [ResParameterType.STRING], contentTypes: []};

const setStore = (state: Record<string, unknown>) =>
	(useShapeDiverStoreStargate as any).setState(state);

const render = () =>
	renderHook(() =>
		useStargateParameter({
			parameterId: "p1",
			parameterType: ResParameterType.STRING,
			hasValue: false,
			parameterFormat: undefined,
			handleChange: jest.fn(),
			increaseReferenceCount: false,
		}),
	);

describe("useStargateParameter", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		setStore({
			networkStatus: NetworkStatus.connected,
			selectedClient: {id: "client"},
			getSupportedData: jest.fn().mockResolvedValue(supported),
		});
	});

	it("sets status notActive without notification when no client is selected", async () => {
		const {result} = render();
		await waitFor(() =>
			expect(result.current.status).toBe(
				ParameterStatusEnum.noObjectSelected,
			),
		);

		const error: Error & {type?: string} = new Error("No client selected");
		error.type = ERROR_TYPE_NO_CLIENT;
		mockGetParameterData.mockRejectedValue(error);

		await act(async () => {
			await result.current.onObjectAdd();
		});

		expect(result.current.status).toBe(ParameterStatusEnum.notActive);
		expect(mockNotifications.error).not.toHaveBeenCalled();
	});

	it("ignores stale supported data after the client got lost", async () => {
		let resolveSupported: (v: typeof supported) => void = () => {};
		setStore({
			getSupportedData: jest.fn(
				() =>
					new Promise((resolve) => {
						resolveSupported = resolve;
					}),
			),
		});

		const {result} = render();

		act(() => {
			setStore({
				networkStatus: NetworkStatus.disconnected,
				selectedClient: undefined,
			});
		});
		await waitFor(() =>
			expect(result.current.status).toBe(ParameterStatusEnum.notActive),
		);

		await act(async () => {
			resolveSupported(supported);
		});

		expect(result.current.status).toBe(ParameterStatusEnum.notActive);
	});

	it("applies a late reply but keeps notActive after the client dropped", async () => {
		const handleChange = jest.fn();
		const {result} = renderHook(() =>
			useStargateParameter({
				parameterId: "p1",
				parameterType: ResParameterType.STRING,
				hasValue: false,
				parameterFormat: undefined,
				handleChange,
				increaseReferenceCount: false,
			}),
		);
		await waitFor(() =>
			expect(result.current.status).toBe(
				ParameterStatusEnum.noObjectSelected,
			),
		);

		let resolveData: (v: unknown) => void = () => {};
		mockGetParameterData.mockReturnValue(
			new Promise((resolve) => {
				resolveData = resolve;
			}),
		);

		let pending: Promise<void> = Promise.resolve();
		act(() => {
			pending = result.current.onObjectAdd();
		});

		act(() => {
			setStore({
				networkStatus: NetworkStatus.disconnected,
				selectedClient: undefined,
			});
		});
		await waitFor(() =>
			expect(result.current.status).toBe(ParameterStatusEnum.notActive),
		);

		await act(async () => {
			resolveData([
				{info: {result: "success", count: 2}, asset: {id: "asset-1"}},
			]);
			await pending;
		});

		expect(handleChange).toHaveBeenCalledWith("asset-1", 0);
		expect(result.current.status).toBe(ParameterStatusEnum.notActive);
	});
});
