/**
 * @jest-environment jsdom
 */
import {useShapeDiverStoreStargate} from "@AppBuilderLib/entities/stargate/model/useShapeDiverStoreStargate";
import {ErrorReportingContext} from "@AppBuilderLib/shared/lib/ErrorReportingContext";
import {renderHook} from "@testing-library/react";
import {createElement, type ReactNode} from "react";
import {ERROR_TYPE_NO_CLIENT, useStargateGetData} from "../useStargateGetData";

jest.mock(
	"@AppBuilderLib/entities/stargate/model/useShapeDiverStoreStargate",
	() => ({
		getStargateSDK: jest.fn(),
		useShapeDiverStoreStargate: {getState: jest.fn()},
	}),
);

jest.mock("@AppBuilderLib/shared/model/useShapeDiverStorePlatform", () => ({
	useShapeDiverStorePlatform: {getState: jest.fn()},
}));

describe("useStargateGetData", () => {
	const captureException = jest.fn();

	const wrapper = ({children}: {children: ReactNode}) =>
		createElement(
			ErrorReportingContext.Provider,
			{value: {captureException} as any},
			children,
		);

	const mockStore = (sdkRef: unknown, selectedClient: unknown) => {
		(useShapeDiverStoreStargate.getState as jest.Mock).mockReturnValue({
			authWrapper: (cb: (ref: unknown) => unknown) => cb(sdkRef),
			selectedClient,
		});
	};

	beforeEach(() => {
		captureException.mockClear();
	});

	it("rejects with the no-client error type without reporting to Sentry", async () => {
		mockStore({sdk: {}}, undefined);
		const {result} = renderHook(() => useStargateGetData(), {wrapper});

		await expect(
			result.current.getParameterData("p1"),
		).rejects.toMatchObject({type: ERROR_TYPE_NO_CLIENT});
		expect(captureException).not.toHaveBeenCalled();
	});

	it("still reports a missing SDK to Sentry", async () => {
		mockStore(undefined, {id: "client"});
		const {result} = renderHook(() => useStargateGetData(), {wrapper});

		await expect(result.current.getParameterData("p1")).rejects.toThrow(
			"Stargate SDK not available",
		);
		expect(captureException).toHaveBeenCalledTimes(1);
	});
});
