/**
 * @jest-environment jsdom
 */
import {MantineProvider} from "@mantine/core";
import {render, screen} from "@testing-library/react";
import Markdown from "../Markdown";

// The global jest stub of react-markdown renders plain text only. Here the
// stub does not parse markdown: it calls the `table` renderer for any input
// starting with "|", so only the renderer's wrapper is exercised.
jest.mock("react-markdown", () => {
	const React = jest.requireActual("react");
	const Stub = ({children, components}: any) =>
		children.startsWith("|")
			? components.table({
					children: React.createElement(
						"tbody",
						null,
						React.createElement(
							"tr",
							null,
							React.createElement("td", null, "cell"),
						),
					),
				})
			: React.createElement("div", null, children);
	return {__esModule: true, default: Stub};
});

describe("Markdown", () => {
	it("renders the children string", () => {
		render(
			<MantineProvider>
				<Markdown>Hello world</Markdown>
			</MantineProvider>,
		);

		expect(screen.getByText("Hello world")).toBeTruthy();
	});

	it("accepts onDirectiveWarning and still renders invalid span directives", () => {
		const onDirectiveWarning = jest.fn();

		render(
			<MantineProvider>
				<Markdown onDirectiveWarning={onDirectiveWarning}>
					{":span[still visible]"}
				</Markdown>
			</MantineProvider>,
		);

		expect(screen.getByText(":span[still visible]")).toBeTruthy();
	});

	it("table renderer wraps the table in a native scroll container", () => {
		const {container} = render(
			<MantineProvider>
				<Markdown>{"| A | B |\n| --- | --- |\n| 1 | 2 |"}</Markdown>
			</MantineProvider>,
		);

		const table = container.querySelector("table");
		expect(table).toBeTruthy();
		const scroll = table!.closest(
			".mantine-TableScrollContainer-scrollContainer",
		) as HTMLElement | null;
		expect(scroll).toBeTruthy();
		const style = scroll!.getAttribute("style");
		expect(style).toContain("--table-min-width: 0rem");
		expect(style).toContain("--table-overflow: auto");
	});
});
