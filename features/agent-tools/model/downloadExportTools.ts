import {z} from "@AppBuilderLib/shared/lib/zod";
import {runParsedTool} from "../lib/runParsedTool";
import {zodToJsonSchema, type JsonSchema} from "../lib/zodToJsonSchema";

export const LIST_DOWNLOAD_EXPORT_FILES = "list_download_export_files";
export const GET_DOWNLOAD_EXPORT_FILE = "get_download_export_file";

export const DOWNLOAD_EXPORT_TOOL_NAMES = [
	LIST_DOWNLOAD_EXPORT_FILES,
	GET_DOWNLOAD_EXPORT_FILE,
] as const;

export type DownloadExportToolName =
	(typeof DOWNLOAD_EXPORT_TOOL_NAMES)[number];

export type DownloadExportListEntry = {
	name: DownloadExportToolName;
	description: string;
	inputSchema: JsonSchema;
};

/**
 * readOnlyHint stays false because request runs the export and can upload
 * file parameters. LIST_TOOLS does not copy this field.
 */
type DownloadExportTool = DownloadExportListEntry & {
	annotations: {readOnlyHint: false};
};

const listInputSchema = z.strictObject({
	name: z.string().min(1),
	namespace: z.string().optional(),
});

const fileInputSchema = z.strictObject({
	name: z.string().min(1),
	index: z.number().int().nonnegative(),
	namespace: z.string().optional(),
	maximumBytes: z.number().int().nonnegative().optional(),
});

const LIST_DESCRIPTION =
	"Lists the files of one download export. Returns the count, the name, and the size in bytes when the size is known. " +
	"Input: { name, namespace? }. name matches id, name, or displayname. " +
	"Omit namespace for the controller session. An empty namespace stays empty. " +
	"Success: { success: true, count, files: [{ name, size? }], message? }. " +
	"Failure: { success: false, message }. This tool runs the export.";

const FILE_DESCRIPTION =
	"Returns one file from a download export as base64. maximumBytes limits the file byte length, not the base64 length. " +
	"Omit maximumBytes to apply no limit. Input: { name, index, namespace?, maximumBytes? }. " +
	"index is the 0-based position in the kept file list. " +
	"Success: { success: true, name, contents, contentType? }. contents is standard base64 of the raw bytes. " +
	"Failure: { success: false, message }. This tool runs the export.";

const DOWNLOAD_EXPORT_TOOLS: readonly DownloadExportTool[] = [
	{
		name: LIST_DOWNLOAD_EXPORT_FILES,
		description: LIST_DESCRIPTION,
		inputSchema: zodToJsonSchema(listInputSchema),
		annotations: {readOnlyHint: false},
	},
	{
		name: GET_DOWNLOAD_EXPORT_FILE,
		description: FILE_DESCRIPTION,
		inputSchema: zodToJsonSchema(fileInputSchema),
		annotations: {readOnlyHint: false},
	},
];

export const DOWNLOAD_EXPORT_TOOL_DEFINITIONS: readonly DownloadExportListEntry[] =
	DOWNLOAD_EXPORT_TOOLS.map(({name, description, inputSchema}) => ({
		name,
		description,
		inputSchema,
	}));

export type ListedDownloadFile = {name: string; size: number} | {name: string};

export type ListDownloadExportFilesSuccess =
	| {
			success: true;
			count: number;
			files: ListedDownloadFile[];
			message: string;
	  }
	| {success: true; count: number; files: ListedDownloadFile[]};

export type GetDownloadExportFileSuccess =
	| {success: true; name: string; contents: string; contentType: string}
	| {success: true; name: string; contents: string};

export type DownloadExportFailure = {
	success: false;
	message: string;
};

export type ListDownloadExportFilesResult =
	ListDownloadExportFilesSuccess | DownloadExportFailure;

export type GetDownloadExportFileResult =
	GetDownloadExportFileSuccess | DownloadExportFailure;

export type DownloadExportHandlers = {
	[LIST_DOWNLOAD_EXPORT_FILES]: (
		input: unknown,
	) => Promise<ListDownloadExportFilesResult>;
	[GET_DOWNLOAD_EXPORT_FILE]: (
		input: unknown,
	) => Promise<GetDownloadExportFileResult>;
};

/** Empty href is legal here and is not fetched. */
export type DownloadExportPart = {
	readonly format: string;
	readonly href: string;
	readonly size: number | undefined;
	readonly contentType: string | undefined;
};

export type DownloadExportDelivery = {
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
			readonly message: string | undefined;
			readonly handle: DownloadExportHandle;
	  }
	| {readonly kind: "empty"; readonly message: string}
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

export function isDownloadExportToolName(
	name: string,
): name is DownloadExportToolName {
	return (
		name === LIST_DOWNLOAD_EXPORT_FILES || name === GET_DOWNLOAD_EXPORT_FILE
	);
}

export async function handleListDownloadExportFiles(
	input: unknown,
	deps: DownloadExportDeps,
): Promise<ListDownloadExportFilesResult> {
	return runParsedTool(
		listInputSchema,
		input,
		async (parsed) => {
			const loaded = await loadKeptDownloadFiles(
				deps,
				parsed.name,
				parsed.namespace,
			);
			switch (loaded.kind) {
				case "failure":
					return fail(loaded.message);
				case "empty":
					return listSuccess([], loaded.message);
				case "ready":
					return listSuccess(loaded.files, loaded.message);
				default: {
					const _exhaustive: never = loaded;
					return _exhaustive;
				}
			}
		},
		(message) => fail(message),
	);
}

export async function handleGetDownloadExportFile(
	input: unknown,
	deps: DownloadExportDeps,
): Promise<GetDownloadExportFileResult> {
	return runParsedTool(
		fileInputSchema,
		input,
		async (parsed) => {
			const loaded = await loadKeptDownloadFiles(
				deps,
				parsed.name,
				parsed.namespace,
			);
			switch (loaded.kind) {
				case "failure":
					return fail(loaded.message);
				case "empty":
					return fail(
						`Export file index ${parsed.index} is out of range.`,
					);
				case "ready":
					return readKeptFile(
						loaded,
						parsed.index,
						parsed.maximumBytes,
					);
				default: {
					const _exhaustive: never = loaded;
					return _exhaustive;
				}
			}
		},
		(message) => fail(message),
	);
}

function fail(message: string): DownloadExportFailure {
	return {
		success: false,
		message: message.length > 0 ? message : "Download export failed.",
	};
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

async function loadKeptDownloadFiles(
	deps: DownloadExportDeps,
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
		keepFiles(delivery, handle),
		exportMessage(delivery.msg),
	);
	if (classified.kind !== "ready") return classified;
	return {
		kind: "ready",
		files: classified.files,
		message: classified.message,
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
	files: readonly KeptDownloadFile[],
	message: string | undefined,
): ListDownloadExportFilesSuccess {
	const listed = files.map((file): ListedDownloadFile => {
		if (file.byteLength.kind === "known") {
			return {name: file.name, size: file.byteLength.bytes};
		}
		return {name: file.name};
	});
	if (message !== undefined) {
		return {success: true, count: listed.length, files: listed, message};
	}
	return {success: true, count: listed.length, files: listed};
}

function fileSuccess(
	file: KeptDownloadFile,
	contents: string,
): GetDownloadExportFileSuccess {
	if (file.contentType !== undefined) {
		return {
			success: true,
			name: file.name,
			contents,
			contentType: file.contentType,
		};
	}
	return {success: true, name: file.name, contents};
}

async function readKeptFile(
	loaded: Extract<LoadedDownload, {kind: "ready"}>,
	index: number,
	maximumBytes: number | undefined,
): Promise<GetDownloadExportFileResult> {
	const file = loaded.files[index];
	if (file === undefined) {
		return fail(`Export file index ${index} is out of range.`);
	}
	const plan = planBodyRead(file.byteLength, byteCap(maximumBytes));
	if (plan.kind === "refuse") {
		return fail(
			`Export file is ${plan.bytes} bytes, above the maximum of ${plan.maximumBytes}.`,
		);
	}
	let stream: ExportBodyStream;
	try {
		stream = await loaded.handle.fetch(file.href);
	} catch (error) {
		return fail(
			publicFailureMessage(error, "Export file download failed."),
		);
	}
	if (!stream.ok) {
		return fail(`Export file download failed (${stream.status}).`);
	}
	const read = await readExportBytes(stream, plan);
	switch (read.kind) {
		case "bytes":
			return fileSuccess(file, bytesToBase64(read.bytes));
		case "error":
			return fail(read.message);
		case "too-big":
			if (plan.kind !== "stop-after") {
				return fail("Export file download failed.");
			}
			return fail(
				`Export file exceeded the maximum of ${plan.maximumBytes} bytes.`,
			);
		default: {
			const _exhaustive: never = read;
			return _exhaustive;
		}
	}
}
