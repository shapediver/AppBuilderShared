/**
 * @jest-environment jsdom
 */
import {useShapeDiverStoreSession} from "@AppBuilderLib/entities/session/model/useShapeDiverStoreSession";
import {applySessionTransformations} from "@AppBuilderLib/features/appbuilder/lib/sessionTransformations";
import {useShapeDiverStoreInstances} from "@AppBuilderLib/features/appbuilder/model/useShapeDiverStoreInstances";
import {
	ISessionApi,
	ITreeNode,
	SessionApiData,
	SessionOutputData,
	TreeNode,
} from "@shapediver/viewer.session";
import {findNamedNodesByNameFilter} from "../findNodesByNameFilter";

// the real pattern helpers of the viewer, which need the session package
// under the name "@shapediver/viewer"
jest.mock("@shapediver/viewer", () => {
	const session = jest.requireActual("@shapediver/viewer.session");
	return {...session, ChunkData: session.ChunkData ?? class {}};
});
jest.mock("@shapediver/viewer.features.interaction", () =>
	jest.requireActual(
		"@shapediver/viewer.features.interaction/dist/implementation/utils/PatternUtils",
	),
);

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const moved = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];

function makeRoot() {
	const root = new TreeNode("root");
	root.data.push(new SessionApiData({} as never));
	const geometry = new TreeNode("geometry");
	geometry.originalName = "geometry";
	geometry.data.push(new SessionOutputData({id: "out1"} as never));
	const seat = new TreeNode("seat");
	seat.originalName = "seat";
	geometry.addChild(seat);
	root.addChild(geometry);
	return {root, seat};
}

const copySeat = (named: ITreeNode, index: number) =>
	named.children[index].children[0].children[0];

describe("findNamedNodesByNameFilter with session transformations", () => {
	const originalSessionGetState = useShapeDiverStoreSession.getState;
	let sessionsCopy: ITreeNode;
	let diningCopy: ITreeNode;
	let sessionsSeat: ITreeNode;

	beforeEach(() => {
		useShapeDiverStoreSession.getState = () =>
			({sessions: {} as Record<string, ISessionApi>}) as never;
		const {addInstance} = useShapeDiverStoreInstances.getState();
		const a = makeRoot();
		sessionsSeat = a.seat;
		sessionsCopy = applySessionTransformations(a.root, {
			name: "sessions[0]",
			transformations: [identity, moved],
		}).node;
		const b = makeRoot();
		diningCopy = applySessionTransformations(b.root, {
			name: "dining-chair",
			transformations: [identity],
		}).node;
		addInstance("sessions[0]", sessionsCopy);
		addInstance("dining-chair", diningCopy);
	});

	afterEach(() => {
		useShapeDiverStoreSession.getState = originalSessionGetState;
		useShapeDiverStoreInstances.setState({instances: {}});
	});

	const find = (filter: string) =>
		findNamedNodesByNameFilter([filter]).map(({node}) => node);

	it("finds the seat of one copy and keeps the index in the name", () => {
		const found = findNamedNodesByNameFilter([
			"sessions[0].transformations[0].geometry.seat",
		]);
		expect(found.map(({node}) => node)).toEqual([
			copySeat(sessionsCopy, 0),
		]);
		expect(found[0].name).toContain("transformations[0]");
	});

	it("finds the seats of all copies with a wildcard", () => {
		const nodes = find("sessions[0].transformations[*].geometry.seat");
		expect(nodes).toHaveLength(2);
		expect(nodes).toEqual(
			expect.arrayContaining([
				copySeat(sessionsCopy, 0),
				copySeat(sessionsCopy, 1),
			]),
		);
	});

	it("finds the copy of another session by its name", () => {
		expect(find("dining-chair.transformations[0].geometry.seat")).toEqual([
			copySeat(diningCopy, 0),
		]);
	});

	it("finds nothing for names that are not registered", () => {
		expect(find("chair-model.transformations[0].geometry.seat")).toEqual(
			[],
		);
		expect(find("living.transformations[0].geometry.seat")).toEqual([]);
	});

	it("never returns the hidden source", () => {
		const all = [
			...find("sessions[0].transformations[*].geometry.seat"),
			...find("dining-chair.transformations[*].geometry.seat"),
		];
		expect(all).not.toContain(sessionsSeat);
	});
});
