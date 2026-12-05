import type {IShapeDiverParameter} from "@AppBuilderLib/entities/parameter/config/parameter";
import {GenericToolName} from "@AppBuilderLib/features/appbuilder/config/appbuilderagent";
import {ResParameterType} from "@shapediver/sdk.geometry-api-sdk-v2";
import type {IFileParameterApi, ISessionApi} from "@shapediver/viewer.session";
import {findParameterByName} from "./findParameterByName";

export type UploadParameterFileDependencies = {
	/** Live controller namespace. Empty means no session is open. */
	getControllerNamespace: () => string | undefined;
	/** Parameter list for a namespace, already read from the stores. */
	getParameters: (namespace: string) => IShapeDiverParameter<unknown>[];
	/** Open geometry session, or undefined when that namespace is closed. */
	getSession: (namespace: string) => ISessionApi | undefined;
	isExposed: (
		namespace: string,
		parameter: IShapeDiverParameter<unknown>,
	) => boolean;
};

type UploadParameterFileRequest = {
	name: string;
	url: string;
	sessionId?: string;
	filename?: string;
	size: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Name, url, and the optional strings. `size` stays unchecked so a missing
 * field is reported before a bad size.
 */
function parseUploadParameterFileRequest(
	input: unknown,
): UploadParameterFileRequest {
	if (!isRecord(input)) {
		throw new Error("File upload data must be an object.");
	}
	const {name, url} = input;
	if (typeof name !== "string" || name === "") {
		throw new Error("File upload name must be a non-empty string.");
	}
	if (typeof url !== "string") {
		throw new Error("File upload url must be a string.");
	}

	let sessionId: string | undefined;
	if ("sessionId" in input && input.sessionId !== undefined) {
		if (typeof input.sessionId !== "string") {
			throw new Error("File upload sessionId must be a string.");
		}
		sessionId = input.sessionId;
	}

	let filename: string | undefined;
	if ("filename" in input && input.filename !== undefined) {
		if (typeof input.filename !== "string") {
			throw new Error("File upload filename must be a string.");
		}
		filename = input.filename;
	}

	return {
		name,
		url,
		sessionId,
		filename,
		size: input.size,
	};
}

function assertFileSize(
	name: string,
	size: unknown,
	maximum: number | null | undefined,
): asserts size is number {
	if (typeof size !== "number" || !Number.isInteger(size) || size < 0) {
		throw new Error(
			"File size must be a whole number of bytes, zero or greater.",
		);
	}
	if (typeof maximum !== "number" || Number.isNaN(maximum) || maximum < 0) {
		throw new Error(`File parameter "${name}" has no maximum size.`);
	}
	if (size > maximum) {
		throw new Error(
			`File size ${size} exceeds the maximum of ${maximum} bytes.`,
		);
	}
}

function httpsUrl(url: string): string {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		throw new Error("File URL is not a valid URL.");
	}
	if (parsed.protocol !== "https:") {
		throw new Error("File URL must use https.");
	}
	return parsed.href;
}

async function downloadFile(url: string): Promise<Response> {
	try {
		return await fetch(url, {
			method: "GET",
			credentials: "omit",
			redirect: "error",
		});
	} catch {
		throw new Error("File download failed.");
	}
}

/**
 * Body chunks, read no further than the declared size. The upload slot is
 * an S3 PUT, which needs the length before the body, so the body cannot be
 * streamed through.
 */
async function readBody(
	body: NonNullable<Response["body"]>,
	size: number,
): Promise<BlobPart[]> {
	const reader = body.getReader();
	const chunks: BlobPart[] = [];
	let length = 0;
	for (;;) {
		const {done, value} = await reader.read().catch((): never => {
			throw new Error("File download failed.");
		});
		if (done) break;
		length += value.byteLength;
		if (length > size) {
			await reader.cancel().catch(() => undefined);
			throw new Error(
				`File download is larger than the declared size of ${size} bytes.`,
			);
		}
		chunks.push(value);
	}
	if (length !== size) {
		throw new Error(
			`File download has ${length} bytes, not the declared ${size}.`,
		);
	}
	return chunks;
}

/**
 * Download an https file and upload it to a file parameter.
 * Stops on the first failure and does not write the parameter value.
 */
export async function uploadParameterFile(
	input: unknown,
	dependencies: UploadParameterFileDependencies,
): Promise<{fileId: string}> {
	const request = parseUploadParameterFileRequest(input);
	const namespace =
		request.sessionId ?? dependencies.getControllerNamespace() ?? "";
	if (namespace === "") {
		throw new Error("No session is open.");
	}
	const session = dependencies.getSession(namespace);
	if (!session) {
		throw new Error(`Session "${namespace}" is not open.`);
	}

	const parameter = findParameterByName(
		dependencies.getParameters(namespace),
		request.name,
	);
	if (!parameter) {
		throw new Error(
			`Parameter with id/name/displayname "${request.name}" does not exist.`,
		);
	}
	if (parameter.definition.type !== ResParameterType.FILE) {
		throw new Error(`Parameter "${request.name}" is not a file parameter.`);
	}
	if (!dependencies.isExposed(namespace, parameter)) {
		throw new Error(
			`Parameter "${request.name}" is not exposed by ${GenericToolName.ListParameterDefinitions}.`,
		);
	}

	assertFileSize(request.name, request.size, parameter.definition.max);
	const url = httpsUrl(request.url);
	const response = await downloadFile(url);
	if (!response.ok) {
		await response.body?.cancel().catch(() => undefined);
		throw new Error(`File download failed (${response.status}).`);
	}
	if (response.body === null) {
		throw new Error("File download has no body.");
	}

	const format = mediaType(response.headers.get("Content-Type"));
	if (format === "") {
		await response.body.cancel().catch(() => undefined);
		throw new Error("File download has no Content-Type.");
	}

	const chunks = await readBody(response.body, request.size);
	const file = new File(chunks, request.filename ?? "", {type: format});
	const fileParameter = session.parameters[parameter.definition.id];
	const fileId = await (fileParameter as IFileParameterApi).upload(file);
	return {fileId};
}

/**
 * Media type from a Content-Type header.
 *
 * The session upload matches format against the parameter's MIME list.
 * That list has no parameters, so `text/plain; charset=utf-8` would be
 * rejected even though `text/plain` is allowed.
 */
function mediaType(header: string | null): string {
	return header?.split(";")[0]?.trim() ?? "";
}
