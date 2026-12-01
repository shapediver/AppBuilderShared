import type {ListExportDefinitionsToolSettings} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import {z} from "@AppBuilderLib/shared/lib/zod";
import {listExportDefinitionsInputSchema} from "../config/listExportDefinitions";
import {requestExportInputSchema} from "../config/requestExport";
import type {IToolsApiGetDownloadExportFileResult} from "../config/toolsApi";
import {
	filterExportsForAgent,
	type AgentExportDefinition,
	type NamespacedExport,
} from "../lib/filterExportsForAgent";
import {formatToolInputError} from "../lib/formatToolInputError";
import {runParsedTool} from "../lib/runParsedTool";

const fileInputSchema = z.strictObject({
	name: z.string().min(1),
	index: z.number().int().nonnegative(),
	version: z.string().min(1),
	sessionId: z.string().optional(),
	maximumBytes: z.number().int().nonnegative().optional(),
});

export type ListedExportDefinition = {
	id: string;
	name: string;
	type: string;
	hidden: boolean;
	namespace: string;
	uid?: string;
	displayname?: string;
	description?: string;
};

/** Size is present only when known, including 0. contentType is present only when non-empty. */
export type RequestedExportFile = {
	filename: string;
	size?: number;
	contentType?: string;
};

export type RequestExportSuccess = {
	success: true;
	version: string;
	uid?: string;
	name: string;
	displayname?: string;
	count: number;
	files: RequestedExportFile[];
	message?: string;
};

export type RequestExportFailure = {
	success: false;
	message: string;
};

export type RequestExportResult = RequestExportSuccess | RequestExportFailure;

/** Empty href is legal here and is not fetched. */
export type DownloadExportPart = {
	readonly format: string;
	readonly href: string;
	readonly size: number | undefined;
	readonly contentType: string | undefined;
};

export type DownloadExportDelivery = {
	readonly version: string;
	readonly uid: string | undefined;
	readonly name: string;
	readonly displayname: string | undefined;
	readonly filename: string | undefined;
	readonly msg: string | undefined;
	readonly parts: readonly DownloadExportPart[];
};

export type ExportHref = string & {readonly __brand: "ExportHref"};

/**
 * The session token stays inside actions.fetch and is not a field here.
 */
export type ExportBodyStream =
	| {
			readonly ok: true;
			readonly status: number;
			read(): Promise<Uint8Array | null>;
			cancel(): Promise<void>;
	  }
	| {readonly ok: false; readonly status: number};

export type DownloadExportHandle = {
	id: string;
	name: string;
	type: string;
	request(): Promise<DownloadExportDelivery>;
	fetch(href: ExportHref): Promise<ExportBodyStream>;
};

export type DownloadExportDeps = {
	controllerNamespace: string;
	getExportByName(
		namespace: string,
		name: string,
	): DownloadExportHandle | undefined;
	listExports(namespace: string): AgentExportDefinition[];
};

type FileByteLength =
	| {readonly kind: "known"; readonly bytes: number}
	| {readonly kind: "unknown"};

type KeptDownloadFile = {
	readonly name: string;
	readonly href: ExportHref;
	readonly byteLength: FileByteLength;
	readonly contentType: string | undefined;
};

type LoadedDownload =
	| {
			readonly kind: "ready";
			readonly files: readonly [KeptDownloadFile, ...KeptDownloadFile[]];
			readonly delivery: DownloadExportDelivery;
			readonly handle: DownloadExportHandle;
	  }
	| {readonly kind: "empty"; readonly delivery: DownloadExportDelivery}
	| {readonly kind: "failure"; readonly message: string};

type ByteCap =
	| {readonly kind: "unlimited"}
	| {readonly kind: "maximum"; readonly maximumBytes: number};

type BodyRead =
	| {
			readonly kind: "refuse";
			readonly bytes: number;
			readonly maximumBytes: number;
	  }
	| {readonly kind: "whole"}
	| {readonly kind: "stop-after"; readonly maximumBytes: number};

type ReadBytes =
	| {readonly kind: "bytes"; readonly bytes: Uint8Array}
	| {readonly kind: "too-big"}
	| {readonly kind: "error"; readonly message: string};

/** Lists exposed export definitions. Does not request the export or fetch file bytes. */
export async function handleListExportDefinitions(
	input: unknown,
	settings: ListExportDefinitionsToolSettings,
	deps: DownloadExportDeps,
): Promise<{
	exports: ListedExportDefinition[];
	errors?: {name: string; message: string}[];
}> {
	try {
		listExportDefinitionsInputSchema.parse(input ?? {});
		return {
			exports: exposedExports(deps, settings).map(toListedExport),
		};
	} catch (e) {
		return {exports: [], ...formatToolInputError(e)};
	}
}

export async function handleRequestExport(
	input: unknown,
	settings: ListExportDefinitionsToolSettings | undefined,
	deps: DownloadExportDeps,
): Promise<RequestExportResult> {
	return runParsedTool(
		requestExportInputSchema,
		input,
		async (parsed) => {
			if (settings === undefined) {
				return fail("list_export_definitions is not available.");
			}
			const loaded = await loadKeptDownloadFiles(
				deps,
				settings,
				parsed.name,
				parsed.sessionId,
			);
			switch (loaded.kind) {
				case "failure":
					return fail(loaded.message);
				case "empty":
					return listSuccess(loaded.delivery, []);
				case "ready":
					return listSuccess(loaded.delivery, loaded.files);
				default: {
					const _exhaustive: never = loaded;
					return _exhaustive;
				}
			}
		},
		(message) => fail(message),
	);
}

/**
 * Same exposure rules as `request_export`, then the file byte read.
 * Failure throws. The rejection message is non-empty and carries no file bytes.
 */
export async function handleGetDownloadExportFile(
	input: unknown,
	settings: ListExportDefinitionsToolSettings | undefined,
	deps: DownloadExportDeps,
): Promise<IToolsApiGetDownloadExportFileResult> {
	const parsed = parseFileInput(input);
	if (settings === undefined) {
		throw new Error("list_export_definitions is not available.");
	}
	const loaded = await loadKeptDownloadFiles(
		deps,
		settings,
		parsed.name,
		parsed.sessionId,
	);
	switch (loaded.kind) {
		case "failure":
			throw new Error(loaded.message);
		case "empty":
			assertSameVersion(parsed.version, loaded.delivery.version);
			throw new Error(
				`Export file index ${parsed.index} is out of range.`,
			);
		case "ready":
			assertSameVersion(parsed.version, loaded.delivery.version);
			return readKeptFile(loaded, parsed.index, parsed.maximumBytes);
		default: {
			const _exhaustive: never = loaded;
			return _exhaustive;
		}
	}
}

function parseFileInput(input: unknown): z.infer<typeof fileInputSchema> {
	const parsed = fileInputSchema.safeParse(input);
	if (!parsed.success) {
		throw new Error(inputErrorMessage(parsed.error));
	}
	return parsed.data;
}

function inputErrorMessage(error: unknown): string {
	const message = formatToolInputError(error).errors[0]?.message;
	return message !== undefined && message.length > 0
		? message
		: "Download export failed.";
}

function assertSameVersion(caller: string, actual: string): void {
	if (caller !== actual) {
		throw new Error("Export version does not match.");
	}
}

function fail(message: string): RequestExportFailure {
	return {
		success: false,
		message: message.length > 0 ? message : "Download export failed.",
	};
}

async function openExportBody(
	handle: DownloadExportHandle,
	href: ExportHref,
): Promise<
	| {readonly kind: "stream"; readonly stream: ExportBodyStream}
	| {readonly kind: "error"; readonly message: string}
> {
	try {
		return {kind: "stream", stream: await handle.fetch(href)};
	} catch (error) {
		return {
			kind: "error",
			message: publicFailureMessage(
				error,
				"Export file download failed.",
			),
		};
	}
}

function publicFailureMessage(error: unknown, fallback: string): string {
	if (
		error instanceof Error &&
		error.message.length > 0 &&
		!error.message.includes("http://") &&
		!error.message.includes("https://")
	) {
		return error.message;
	}
	return fallback;
}

/** First non-empty of filename, export name, export id. Does not trim. */
function fileBase(
	filename: string | undefined,
	exportName: string,
	exportId: string,
): string {
	if (filename !== undefined && filename.length > 0) return filename;
	if (exportName.length > 0) return exportName;
	return exportId;
}

/**
 * Empty format returns base. Otherwise append "." + format when
 * base.endsWith(format) is false. Case-sensitive.
 */
function fileName(base: string, format: string): string {
	if (format.length === 0) return base;
	if (base.endsWith(format)) return base;
	return `${base}.${format}`;
}

function byteLengthOf(size: number | undefined): FileByteLength {
	if (size !== undefined && Number.isFinite(size) && size >= 0) {
		return {kind: "known", bytes: size};
	}
	return {kind: "unknown"};
}

/** The only ExportHref cast. */
function exportHref(href: string): ExportHref | undefined {
	if (href.length === 0) return undefined;
	return href as ExportHref;
}

function exportMessage(msg: string | undefined): string | undefined {
	if (msg !== undefined && msg.length > 0) return msg;
	return undefined;
}

function partContentType(value: string | undefined): string | undefined {
	if (value !== undefined && value.length > 0) return value;
	return undefined;
}

function keepFiles(
	delivery: DownloadExportDelivery,
	target: {readonly id: string; readonly name: string},
): readonly KeptDownloadFile[] {
	const base = fileBase(delivery.filename, target.name, target.id);
	const kept: KeptDownloadFile[] = [];
	for (const part of delivery.parts) {
		const href = exportHref(part.href);
		if (href === undefined) continue;
		kept.push({
			name: fileName(base, part.format),
			href,
			byteLength: byteLengthOf(part.size),
			contentType: partContentType(part.contentType),
		});
	}
	return kept;
}

function nonEmptyFiles(
	files: readonly KeptDownloadFile[],
): readonly [KeptDownloadFile, ...KeptDownloadFile[]] | undefined {
	const [head, ...tail] = files;
	if (head === undefined) return undefined;
	return [head, ...tail];
}

function classifyKept(
	name: string,
	files: readonly KeptDownloadFile[],
	message: string | undefined,
):
	| {
			readonly kind: "ready";
			readonly files: readonly [KeptDownloadFile, ...KeptDownloadFile[]];
			readonly message: string | undefined;
	  }
	| {readonly kind: "empty"; readonly message: string}
	| {readonly kind: "failure"; readonly message: string} {
	const readyFiles = nonEmptyFiles(files);
	if (readyFiles) {
		return {kind: "ready", files: readyFiles, message};
	}
	if (message !== undefined) {
		return {kind: "empty", message};
	}
	return {
		kind: "failure",
		message: `Export "${name}" returned no files.`,
	};
}

function exportNamespaces(
	settings: ListExportDefinitionsToolSettings,
	controllerNamespace: string,
): string[] {
	if (settings.exports !== undefined) {
		return [
			...new Set(
				settings.exports.map(
					(ref) => ref.sessionId ?? controllerNamespace,
				),
			),
		];
	}
	return settings.filter?.sessionIds ?? [controllerNamespace];
}

function namespacedExports(
	deps: DownloadExportDeps,
	settings: ListExportDefinitionsToolSettings,
): NamespacedExport[] {
	return exportNamespaces(settings, deps.controllerNamespace).flatMap(
		(namespace) =>
			deps.listExports(namespace).map((definition) => ({
				namespace,
				definition,
			})),
	);
}

function exposedExports(
	deps: DownloadExportDeps,
	settings: ListExportDefinitionsToolSettings,
): NamespacedExport[] {
	return filterExportsForAgent({
		exports: namespacedExports(deps, settings),
		controllerNamespace: deps.controllerNamespace,
		settings,
	});
}

function isExposedDownload(
	deps: DownloadExportDeps,
	settings: ListExportDefinitionsToolSettings,
	namespace: string,
	handle: DownloadExportHandle,
): boolean {
	return exposedExports(deps, settings).some(
		(item) =>
			item.namespace === namespace && item.definition.id === handle.id,
	);
}

function toListedExport(item: NamespacedExport): ListedExportDefinition {
	const listed: ListedExportDefinition = {
		id: item.definition.id,
		name: item.definition.name,
		type: item.definition.type,
		hidden: item.definition.hidden,
		namespace: item.namespace,
	};
	if (item.definition.uid !== undefined) {
		listed.uid = item.definition.uid;
	}
	if (item.definition.displayname !== undefined) {
		listed.displayname = item.definition.displayname;
	}
	if (item.description !== undefined) {
		listed.description = item.description;
	}
	return listed;
}

/**
 * Lookup, then reject a non-download even when it is outside the exposed set.
 * A download that is not exposed is reported as not found and is not requested.
 */
async function loadKeptDownloadFiles(
	deps: DownloadExportDeps,
	settings: ListExportDefinitionsToolSettings,
	name: string,
	namespace: string | undefined,
): Promise<LoadedDownload> {
	const selectedNamespace = namespace ?? deps.controllerNamespace;
	const handle = deps.getExportByName(selectedNamespace, name);
	if (!handle) {
		return {kind: "failure", message: `Export "${name}" was not found.`};
	}
	if (handle.type !== "download") {
		return {
			kind: "failure",
			message: `Export "${name}" is not a download export.`,
		};
	}
	if (!isExposedDownload(deps, settings, selectedNamespace, handle)) {
		return {kind: "failure", message: `Export "${name}" was not found.`};
	}
	let delivery: DownloadExportDelivery;
	try {
		delivery = await handle.request();
	} catch (error) {
		return {
			kind: "failure",
			message: publicFailureMessage(error, "Export request failed."),
		};
	}
	const classified = classifyKept(
		name,
		keepFiles(delivery, {id: handle.id, name: delivery.name}),
		exportMessage(delivery.msg),
	);
	if (classified.kind === "failure") return classified;
	if (classified.kind === "empty") return {kind: "empty", delivery};
	return {
		kind: "ready",
		files: classified.files,
		delivery,
		handle,
	};
}

function byteCap(maximumBytes: number | undefined): ByteCap {
	if (maximumBytes === undefined) return {kind: "unlimited"};
	return {kind: "maximum", maximumBytes};
}

/**
 * A known size within maximumBytes is whole, so the body is not measured again.
 */
function planBodyRead(byteLength: FileByteLength, cap: ByteCap): BodyRead {
	switch (cap.kind) {
		case "unlimited":
			return {kind: "whole"};
		case "maximum":
			switch (byteLength.kind) {
				case "known":
					if (byteLength.bytes <= cap.maximumBytes) {
						return {kind: "whole"};
					}
					return {
						kind: "refuse",
						bytes: byteLength.bytes,
						maximumBytes: cap.maximumBytes,
					};
				case "unknown":
					return {
						kind: "stop-after",
						maximumBytes: cap.maximumBytes,
					};
				default: {
					const _exhaustive: never = byteLength;
					return _exhaustive;
				}
			}
		default: {
			const _exhaustive: never = cap;
			return _exhaustive;
		}
	}
}

async function readExportBytes(
	stream: Extract<ExportBodyStream, {ok: true}>,
	plan: Extract<BodyRead, {kind: "whole"} | {kind: "stop-after"}>,
): Promise<ReadBytes> {
	const chunks: Uint8Array[] = [];
	let counted = 0;
	const limit = plan.kind === "stop-after" ? plan.maximumBytes : undefined;
	try {
		for (;;) {
			const chunk = await stream.read();
			if (chunk === null) break;
			if (limit !== undefined && counted + chunk.byteLength > limit) {
				try {
					await stream.cancel();
				} catch {
					// Cancel is best-effort.
				}
				return {kind: "too-big"};
			}
			chunks.push(chunk);
			counted += chunk.byteLength;
		}
	} catch (error) {
		try {
			await stream.cancel();
		} catch {
			// The read already failed.
		}
		return {
			kind: "error",
			message: publicFailureMessage(
				error,
				"Export file download failed.",
			),
		};
	}
	return {kind: "bytes", bytes: concatBytes(chunks)};
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
	let total = 0;
	for (const chunk of chunks) total += chunk.byteLength;
	const out = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return out;
}

const BASE64_ALPHABET =
	"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function bytesToBase64(bytes: Uint8Array): string {
	if (bytes.length === 0) return "";
	let out = "";
	for (let i = 0; i < bytes.length; i += 3) {
		const b0 = bytes[i];
		if (b0 === undefined) break;
		const b1 = bytes[i + 1];
		const b2 = bytes[i + 2];
		const n = (b0 << 16) | ((b1 ?? 0) << 8) | (b2 ?? 0);
		out += BASE64_ALPHABET.charAt((n >> 18) & 63);
		out += BASE64_ALPHABET.charAt((n >> 12) & 63);
		out += b1 === undefined ? "=" : BASE64_ALPHABET.charAt((n >> 6) & 63);
		out += b2 === undefined ? "=" : BASE64_ALPHABET.charAt(n & 63);
	}
	return out;
}

function listSuccess(
	delivery: DownloadExportDelivery,
	files: readonly KeptDownloadFile[],
): RequestExportSuccess {
	const listed = files.map((file): RequestedExportFile => {
		const item: RequestedExportFile = {filename: file.name};
		if (file.byteLength.kind === "known") {
			item.size = file.byteLength.bytes;
		}
		if (file.contentType !== undefined) {
			item.contentType = file.contentType;
		}
		return item;
	});
	const result: RequestExportSuccess = {
		success: true,
		version: delivery.version,
		name: delivery.name,
		count: listed.length,
		files: listed,
	};
	if (delivery.uid !== undefined) {
		result.uid = delivery.uid;
	}
	if (delivery.displayname !== undefined) {
		result.displayname = delivery.displayname;
	}
	const message = exportMessage(delivery.msg);
	if (message !== undefined) {
		result.message = message;
	}
	return result;
}

function fileSuccess(
	file: KeptDownloadFile,
	contents: string,
): IToolsApiGetDownloadExportFileResult {
	if (file.contentType !== undefined) {
		return {
			filename: file.name,
			contents,
			contentType: file.contentType,
		};
	}
	return {filename: file.name, contents};
}

async function readKeptFile(
	loaded: Extract<LoadedDownload, {kind: "ready"}>,
	index: number,
	maximumBytes: number | undefined,
): Promise<IToolsApiGetDownloadExportFileResult> {
	const file = loaded.files[index];
	if (file === undefined) {
		throw new Error(`Export file index ${index} is out of range.`);
	}
	const plan = planBodyRead(file.byteLength, byteCap(maximumBytes));
	if (plan.kind === "refuse") {
		throw new Error(
			`Export file is ${plan.bytes} bytes, above the maximum of ${plan.maximumBytes}.`,
		);
	}
	const opened = await openExportBody(loaded.handle, file.href);
	if (opened.kind === "error") {
		throw new Error(opened.message);
	}
	const stream = opened.stream;
	if (!stream.ok) {
		throw new Error(`Export file download failed (${stream.status}).`);
	}
	const read = await readExportBytes(stream, plan);
	switch (read.kind) {
		case "bytes":
			return fileSuccess(file, bytesToBase64(read.bytes));
		case "error":
			throw new Error(read.message);
		case "too-big":
			if (plan.kind !== "stop-after") {
				throw new Error("Export file download failed.");
			}
			throw new Error(
				`Export file exceeded the maximum of ${plan.maximumBytes} bytes.`,
			);
		default: {
			const _exhaustive: never = read;
			return _exhaustive;
		}
	}
}
