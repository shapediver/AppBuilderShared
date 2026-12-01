import {IShapeDiverParameter} from "@AppBuilderLib/entities/parameter/config/parameter";
import {
	isNumericSliderParameter,
	numericSliderStep,
} from "@AppBuilderLib/entities/parameter/lib/numericSliderValue";
import type {ListParameterDefinitionItem} from "@AppBuilderLib/features/agent-tools/config/listParameterDefinitions";
import {decomposeSdColor} from "@AppBuilderLib/shared/lib/colors";
import {ResParameterType} from "@shapediver/sdk.geometry-api-sdk-v2";
import {isAgentSettableParameter} from "./parameterTypeKey";
import {getSelectionSettings, parseSelectionValue} from "./selectionParameter";
import {parseStringListIndex} from "./stringListValue";

export function mapParameterDefinition(
	param: IShapeDiverParameter<any>,
): Omit<ListParameterDefinitionItem, "namespace"> {
	const def = param.definition;
	const currentValue = param.state.uiValue;
	const name = def.displayname || def.name;

	const item: Omit<ListParameterDefinitionItem, "namespace"> = {
		id: def.id,
		name,
		type: def.type,
		settable: isAgentSettableParameter(def),
	};

	if (def.hidden !== undefined) {
		item.hidden = def.hidden;
	}

	if (def.group?.name) {
		item.group = def.group.name;
	}

	if (def.tooltip) {
		item.tooltip = def.tooltip;
	}

	const selection = getSelectionSettings(def);

	if (selection) {
		// Selectable names are not listed here, they depend on the current
		// outputs; see get_parameter_values.
		item.settings = {
			type: "selection",
			props: {
				minimumSelection: selection.minimumSelection,
				maximumSelection: selection.maximumSelection,
			},
		};
		item.currentValue = {names: parseSelectionValue(currentValue) ?? []};
		item.defaultValue = {names: parseSelectionValue(def.defval) ?? []};
	} else if (def.type === ResParameterType.STRINGLIST) {
		item.choices = def.choices;
		item.currentValue = parseStringListIndex(currentValue);
		item.defaultValue = parseStringListIndex(def.defval);
	} else if (def.type === ResParameterType.COLOR) {
		item.currentValue = decomposeSdColor(currentValue as string);
		item.defaultValue = decomposeSdColor(def.defval as string);
	} else if (def.type === ResParameterType.FILE) {
		item.format = def.format ?? [];
		item.max = def.max ?? null;
	} else if (
		def.type === ResParameterType.EVEN ||
		def.type === ResParameterType.ODD ||
		def.type === ResParameterType.INT ||
		def.type === ResParameterType.FLOAT ||
		def.type === ResParameterType.STRING
	) {
		if (def.type !== ResParameterType.STRING) {
			item.min = def.min ?? null;
			if (isNumericSliderParameter(def.type)) {
				item.step = numericSliderStep(def);
			}
		}
		item.max = def.max ?? null;
		if (def.type === ResParameterType.FLOAT) {
			item.decimalplaces = def.decimalplaces ?? null;
		}
		item.currentValue = currentValue as string | number | boolean;
		item.defaultValue = def.defval as string | number | boolean;
	} else if (def.type === ResParameterType.BOOL) {
		item.currentValue = currentValue as boolean;
		item.defaultValue = def.defval;
	}

	return item;
}
