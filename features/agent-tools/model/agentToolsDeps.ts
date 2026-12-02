import type {IShapeDiverParameter} from "@AppBuilderLib/entities/parameter/config/parameter";
import type {IShapeDiverStoreParameters} from "@AppBuilderLib/entities/parameter/config/shapediverStoreParameters";
import type {
	ActiveCamera,
	CameraToAssign,
} from "@AppBuilderLib/entities/viewport/lib/readActiveCamera";
import type {
	IAppBuilder,
	IAppBuilderActionDefinition,
	IAppBuilderActionPropsAddToCart,
	IAppBuilderActionPropsCreateModelState,
	IAppBuilderActionPropsImportModelState,
	IAppBuilderActionPropsSound,
	IAppBuilderControlActionRef,
	IAppBuilderParameterValueSourcePropsScreenshot,
} from "@AppBuilderLib/features/appbuilder/config/appbuilder";
import type {IImportModelStateData} from "@AppBuilderLib/features/model-state/config/importModelState";
import type {RunActionControlResult} from "../config/triggerActionControl";
import type {AgentExportDefinition} from "../lib/filterExportsForAgent";
import type {DownloadExportHandle} from "./downloadExportTools";

export type AgentToolsDeps = {
	controllerNamespace: string;
	getExportByName: (
		namespace: string,
		name: string,
	) => DownloadExportHandle | undefined;
	listExports: (namespace: string) => AgentExportDefinition[];
	getLiveParameters: (namespace: string) => IShapeDiverParameter<unknown>[];
	listSessionNamespaces: () => string[];
	getAppBuilder: () => IAppBuilder | undefined;
	batchParameterValueUpdate: IShapeDiverStoreParameters["batchParameterValueUpdate"];
	getDefaultToolbarActions: () => IAppBuilderControlActionRef[];
	createModelState: (
		props: IAppBuilderActionPropsCreateModelState,
	) => Promise<RunActionControlResult>;
	importModelState: (
		props: IImportModelStateData | IAppBuilderActionPropsImportModelState,
	) => Promise<RunActionControlResult>;
	undo: () => Promise<RunActionControlResult>;
	redo: () => Promise<RunActionControlResult>;
	resetParameters: (namespace: string) => Promise<RunActionControlResult>;
	getViewportId: () => string;
	setCamera: (args: {
		viewportId: string;
		camera: CameraToAssign;
	}) => Promise<RunActionControlResult>;
	getCamera: (viewportId: string) => ActiveCamera | undefined;
	getScreenshot: (
		viewportId: string,
		props?: IAppBuilderParameterValueSourcePropsScreenshot,
	) => Promise<string | undefined>;
	/**
	 * Names of the scene nodes currently matching a selection nameFilter,
	 * or `undefined` when the host viewport cannot look up nodes.
	 */
	getAvailableNodes: (nameFilter: string[]) => string[] | undefined;
	getOutputByName: (
		namespace: string,
		name: string,
	) => {content: unknown} | undefined;
	addToCart?: (
		props: IAppBuilderActionPropsAddToCart,
	) => Promise<RunActionControlResult>;
	playSound?: (
		props: IAppBuilderActionPropsSound,
	) => Promise<RunActionControlResult>;
	runCameraAction?: (
		definition: IAppBuilderActionDefinition,
	) => Promise<RunActionControlResult>;
	isCustomComponentContextAction?: (
		action: IAppBuilderControlActionRef,
	) => boolean;
};
