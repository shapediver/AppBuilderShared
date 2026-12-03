import {useShapeDiverStoreSession} from "@AppBuilderLib/entities/session/model/useShapeDiverStoreSession";
import {Logger} from "@AppBuilderLib/shared/lib/logger";
import {useEffect, useMemo, useRef} from "react";
import {IAppBuilder} from "../config/appbuilder";
import {
	applySessionTransformations,
	IAppliedSessionTransformations,
	ISessionTransformationSpec,
	removeSessionTransformations,
	resolveSessionTransformations,
} from "../lib/sessionTransformations";
import {useShapeDiverStoreInstances} from "./useShapeDiverStoreInstances";

/** Remove the store entry of a named node, unless something else took its name. */
function dropInstanceEntry(applied: IAppliedSessionTransformations) {
	const {instances, removeInstance} = useShapeDiverStoreInstances.getState();
	if (instances[applied.name] === applied.node) removeInstance(applied.name);
}

/**
 * Show the outputs of sessions with `transformations` once per matrix, below a
 * named node (`NAME > transformations[i] > outputs`). The session is not
 * reopened or recomputed when only `name` or `transformations` change: the
 * node is rebuilt on the current session node. The copies are also rebuilt
 * after each customization of the session, whether the viewer keeps or
 * replaces the session node.
 *
 * @param appBuilderData parsed App Builder output
 * @param ownedIds ids of the sessions the caller owns (others are ignored)
 */
export function useAppBuilderSessionTransformations(
	appBuilderData: IAppBuilder | undefined,
	ownedIds: string[],
) {
	const warnedRef = useRef<Set<string>>(new Set());
	const ownedKey = JSON.stringify(ownedIds);

	const {specs, warnings} = useMemo(
		() => resolveSessionTransformations(appBuilderData, ownedIds),
		[appBuilderData, ownedKey],
	);
	const specsRef = useRef(specs);
	specsRef.current = specs;
	const specsKey = JSON.stringify(specs);

	useEffect(() => {
		for (const warning of warnings) {
			if (warnedRef.current.has(warning.key)) continue;
			warnedRef.current.add(warning.key);
			Logger.warn(warning.message);
		}
	}, [warnings]);

	// One registration per session: a change to one session leaves the copies
	// of the other sessions alone.
	const registrationsRef = useRef<
		Map<string, {key: string; cleanup: () => void}>
	>(new Map());

	useEffect(() => {
		const registrations = registrationsRef.current;
		const desired = new Map(
			specsRef.current.map((spec) => [
				spec.sessionId,
				{spec, key: JSON.stringify(spec)},
			]),
		);

		for (const [sessionId, registration] of registrations) {
			if (desired.get(sessionId)?.key === registration.key) continue;
			registration.cleanup();
			registrations.delete(sessionId);
		}
		for (const [sessionId, {spec, key}] of desired) {
			if (registrations.has(sessionId)) continue;
			registrations.set(sessionId, {key, cleanup: register(spec)});
		}
	}, [specsKey]);

	useEffect(() => {
		const registrations = registrationsRef.current;
		return () => {
			registrations.forEach((registration) => registration.cleanup());
			registrations.clear();
		};
	}, []);
}

/**
 * Register the update callback of one session. Returns the cleanup, which
 * removes the callback, the store entry and the copies.
 */
function register(spec: ISessionTransformationSpec): () => void {
	let applied: IAppliedSessionTransformations | undefined;
	// The store keeps calling a removed callback when it was the last one of
	// the session (the session's update callback is not reassigned then).
	let disposed = false;
	const removeCallback = useShapeDiverStoreSession
		.getState()
		.addSessionUpdateCallback(spec.sessionId, (node, oldNode) => {
			if (disposed) return;
			if (!node) {
				// The session is closing: its root is not ours to change, but the
				// store must not keep resolving filters to a detached node. The
				// reopened session arrives with a new root and is built again.
				if (applied) dropInstanceEntry(applied);
				applied = undefined;
				return;
			}
			// An update with an old node is a real update: rebuild the copies,
			// whether the viewer kept the session node or replaced it.
			const next = applySessionTransformations(
				node,
				spec,
				applied,
				!!oldNode,
			);
			if (next === applied) return;
			if (applied) dropInstanceEntry(applied);
			applied = next;
			useShapeDiverStoreInstances
				.getState()
				.addInstance(spec.name, next.node);
		});
	return () => {
		// The store calls the callback with `(undefined, node)` while removing
		// it, which forgets `applied`: keep it to remove the copies.
		const last = applied;
		removeCallback();
		disposed = true;
		applied = undefined;
		if (!last) return;
		dropInstanceEntry(last);
		removeSessionTransformations(last);
	};
}
