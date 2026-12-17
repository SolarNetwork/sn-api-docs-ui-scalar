import {
	AuthorizationV2Builder,
	CONTENT_DIGEST_HEADER,
	Environment,
	HttpContentType,
	HttpHeaders,
	HttpMessageSignatureBuilder,
	SIGNATURE_HEADER,
	SIGNATURE_INPUT_HEADER,
	Urls,
} from "solarnetwork-api-core/net";

/** The supported request signing methods. */
export type SigningMethod = "SNWS2" | "RFC9421";

/** The RFC 9421 signing key modes. */
export type SigningKeyMode = "derived" | "secret";

/** SolarNetwork security token credentials, with the signing options to use. */
export interface TokenCredentials {
	/** The token ID. */
	readonly tokenId: string;

	/** The token secret. */
	readonly secret: string;

	/** The signing method. */
	readonly method: SigningMethod;

	/** The RFC 9421 signing key mode; ignored for SNWS2. */
	readonly keyMode: SigningKeyMode;
}

/**
 * The parts of a request that signing reads and changes.
 *
 * Other properties are passed through unchanged.
 */
export interface SignableRequest {
	/** The absolute request URL, including any query parameters. */
	url: string;

	/** The HTTP method. */
	method?: string;

	/** The HTTP headers. */
	headers?: Record<string, string>;

	/** The request body. */
	body?: unknown;

	[key: string]: unknown;
}

/** The name of the path segment that marks an API path that requires a token. */
export const SECURE_PATH_SEGMENT = "sec";

/** The prefix of SolarNetwork headers that must be signed. */
const SN_HEADER_PREFIX = "x-sn-";

/**
 * Test if a URL path is a secure API path.
 *
 * A secure path has a `sec` path segment, the same rule SolarNet uses to declare the token
 * security requirement in its OpenAPI specs.
 *
 * @param path - the URL path
 * @returns `true` if the path has a `sec` segment
 */
export function isSecurePath(path: string): boolean {
	return path.split("/").includes(SECURE_PATH_SEGMENT);
}

/**
 * Get a header value, ignoring name case.
 *
 * @param headers - the headers
 * @param name - the header name
 * @returns the value, or `undefined` if not set
 */
export function headerValue(
	headers: Record<string, string> | undefined,
	name: string,
): string | undefined {
	if (!headers) {
		return undefined;
	}
	const lc = name.toLowerCase();
	for (const [k, v] of Object.entries(headers)) {
		if (k.toLowerCase() === lc) {
			return v;
		}
	}
	return undefined;
}

/**
 * Set a header value, replacing any existing value whatever the case of its name.
 *
 * @param headers - the headers to change
 * @param name - the header name
 * @param value - the header value
 */
export function setHeader(
	headers: Record<string, string>,
	name: string,
	value: string,
): void {
	const lc = name.toLowerCase();
	for (const k of Object.keys(headers)) {
		if (k.toLowerCase() === lc) {
			delete headers[k];
		}
	}
	headers[name] = value;
}

/**
 * Get the request body as text, if the request has a body that can be signed.
 *
 * @param method - the upper-case HTTP method
 * @param body - the request body
 * @returns the body text, or `undefined` if there is no body
 * @throws Error if the body is of a type that cannot be signed, such as multipart form data
 */
function bodyText(method: string, body: unknown): string | undefined {
	if (method === "GET" || method === "HEAD") {
		return undefined;
	}
	if (body === undefined || body === null || body === "") {
		return undefined;
	}
	if (typeof body === "string") {
		return body;
	}
	if (body instanceof URLSearchParams) {
		return body.toString();
	}
	if (typeof FormData !== "undefined" && body instanceof FormData) {
		throw new Error("Multipart request bodies cannot be signed.");
	}
	throw new Error("Only text request bodies can be signed.");
}

/**
 * Test if a content type is form-encoded.
 *
 * @param contentType - the content type
 * @returns `true` if the content type is `application/x-www-form-urlencoded`
 */
function isFormContent(contentType: string | undefined): boolean {
	return (
		!!contentType &&
		contentType.toLowerCase().startsWith(HttpContentType.FORM_URLENCODED)
	);
}

/** The prepared request details common to both signing methods. */
interface RequestDetails {
	readonly url: URL;
	readonly method: string;
	readonly headers: Record<string, string>;
	readonly contentType?: string;
	readonly body?: string;
	readonly snHeaders: [string, string][];
}

/**
 * Prepare a request for signing.
 *
 * @param request - the request
 * @returns the details
 */
function requestDetails(request: SignableRequest): RequestDetails {
	const url = new URL(request.url);
	const method = (request.method || "GET").toUpperCase();
	const headers = Object.assign({}, request.headers);
	const contentType = headerValue(headers, HttpHeaders.CONTENT_TYPE);
	if (contentType && contentType.toLowerCase().startsWith("multipart/")) {
		throw new Error("Multipart request bodies cannot be signed.");
	}
	const body = bodyText(method, request.body);
	const snHeaders: [string, string][] = [];
	for (const [k, v] of Object.entries(headers)) {
		const lc = k.toLowerCase();
		if (
			lc.startsWith(SN_HEADER_PREFIX) &&
			lc !== HttpHeaders.X_SN_DATE.toLowerCase()
		) {
			snHeaders.push([k, v]);
		}
	}
	return { url, method, headers, contentType, body, snHeaders };
}

/**
 * Create an SNWS2 authorization builder for a request.
 *
 * @param details - the request details
 * @param credentials - the credentials
 * @param date - the request date
 * @returns the builder
 */
function snws2Builder(
	details: RequestDetails,
	credentials: TokenCredentials,
	date: Date,
): AuthorizationV2Builder {
	const { url, method, contentType, body, snHeaders } = details;
	const builder = new AuthorizationV2Builder(
		credentials.tokenId,
		new Environment(url),
	);

	builder.method(method).url(url.href);
	const form = isFormContent(contentType);
	if (form && body) {
		// the server signs form parameters as request parameters, after any in the query
		const formParams = Urls.urlQueryParse(body);
		for (const name of Object.keys(formParams)) {
			builder.parameters.add(name, formParams[name]);
		}
	}
	if (snHeaders.length) {
		for (const [k, v] of snHeaders) {
			builder.header(k, v);
		}
		// set before snDate(), which adds X-SN-Date to the names this replaces
		builder.signedHttpHeaders(snHeaders.map(([k]) => k));
	}
	builder.snDate(true).date(date);
	if (contentType) {
		builder.contentType(contentType);
	}
	if (body && !form) {
		builder.computeContentDigest(body);
	}
	return builder;
}

/**
 * Create an RFC 9421 HTTP message signature builder for a request.
 *
 * @param details - the request details
 * @param credentials - the credentials
 * @param date - the signature creation date
 * @returns the builder
 */
function rfc9421Builder(
	details: RequestDetails,
	credentials: TokenCredentials,
	date: Date,
): HttpMessageSignatureBuilder {
	const { url, method, contentType, body, snHeaders } = details;
	const builder = new HttpMessageSignatureBuilder(credentials.tokenId)
		.method(method)
		.url(url.href)
		.date(date)
		.derivedSigningKey(credentials.keyMode !== "secret");
	if (contentType) {
		builder.contentType(contentType);
	}
	if (body) {
		// RFC 9421 covers any body, form content included, through Content-Digest
		builder.contentDigest(body);
	}
	for (const [k, v] of snHeaders) {
		builder.header(k, v);
	}
	return builder.coverRequiredComponents();
}

/**
 * Sign a request with SolarNetwork token credentials.
 *
 * The request is not changed: a copy is returned, with the authorization headers added. Its URL is
 * normalized, so that the URL signed is the URL sent. A URL-encoded parameters body is returned
 * as text.
 *
 * @param request - the request to sign
 * @param credentials - the credentials to sign with
 * @param date - the request date
 * @returns the signed request
 * @throws Error if the request has a body that cannot be signed
 */
export function signRequest<T extends SignableRequest>(
	request: T,
	credentials: TokenCredentials,
	date: Date,
): T {
	const details = requestDetails(request);
	const headers = details.headers;
	if (credentials.method === "RFC9421") {
		const builder = rfc9421Builder(details, credentials, date);
		const digest = builder.contentDigestHeaderValue();
		if (digest) {
			setHeader(headers, CONTENT_DIGEST_HEADER, digest);
		}
		setHeader(
			headers,
			SIGNATURE_INPUT_HEADER,
			builder.signatureInputHeaderValue(),
		);
		setHeader(
			headers,
			SIGNATURE_HEADER,
			builder.signatureHeaderValue(credentials.secret),
		);
	} else {
		const builder = snws2Builder(details, credentials, date);
		const digest = builder.httpHeaders.firstValue(HttpHeaders.DIGEST);
		if (digest) {
			setHeader(headers, HttpHeaders.DIGEST, digest);
		}
		setHeader(
			headers,
			HttpHeaders.X_SN_DATE,
			builder.requestDateHeaderValue!,
		);
		setHeader(
			headers,
			HttpHeaders.AUTHORIZATION,
			builder.build(credentials.secret),
		);
	}
	const result: T = { ...request, url: details.url.href, headers };
	if (details.body !== undefined) {
		result.body = details.body;
	}
	return result;
}

/**
 * An error for a request that needs signing but is not sent.
 *
 * Scalar shows the message in its response area.
 */
export class RequestRefusedError extends Error {
	constructor(message: string) {
		super(`Not sent: ${message}`);
		this.name = "RequestRefusedError";
	}
}

/**
 * Sign a request when it needs signing.
 *
 * A request is signed when credentials are given and its URL path is a secure path. Any other
 * request is returned unchanged.
 *
 * A request that needs signing but cannot be signed is refused with a
 * {@link RequestRefusedError}: one whose origin is not a signing origin, or that has a body
 * that cannot be signed.
 *
 * @param request - the request
 * @param credentials - the credentials, or `undefined` if none are authorized
 * @param signingOrigins - the origins that may receive signed requests
 * @param date - the request date
 * @returns the request: unchanged or signed
 * @throws RequestRefusedError if the request needs signing but cannot be signed
 */
export function interceptRequest<T extends SignableRequest>(
	request: T,
	credentials: TokenCredentials | undefined,
	signingOrigins: readonly string[],
	date: Date,
): T {
	if (!credentials) {
		return request;
	}
	const url = new URL(request.url);
	if (!isSecurePath(url.pathname)) {
		return request;
	}
	if (!signingOrigins.includes(url.origin)) {
		throw new RequestRefusedError(
			`${url.host} is not a configured signing origin, so requests to it are not signed.`,
		);
	}
	try {
		return signRequest(request, credentials, date);
	} catch (e: unknown) {
		throw new RequestRefusedError(
			e instanceof Error ? e.message : String(e),
		);
	}
}

/** Content types whose bodies are text, apart from `text/*`. */
const TEXT_CONTENT_TYPES = [
	"application/json",
	"application/x-www-form-urlencoded",
	"application/xml",
];

/**
 * Read a fetch request's body for signing.
 *
 * The request is cloned, so its body can still be read once more. The body is read to find out
 * whether there is one: Firefox's `Request` has no `body` property.
 *
 * @param request - the request
 * @returns the body text, or `undefined` if the request has no body
 * @throws RequestRefusedError if the body is not text, such as a multipart or binary body
 */
export async function signableBody(
	request: Request,
): Promise<string | undefined> {
	const method = request.method.toUpperCase();
	if (method === "GET" || method === "HEAD") {
		return undefined;
	}
	const contentType = (request.headers.get(HttpHeaders.CONTENT_TYPE) ?? "")
		.split(";")[0]
		.trim()
		.toLowerCase();
	if (
		contentType &&
		!contentType.startsWith("text/") &&
		!contentType.endsWith("+json") &&
		!TEXT_CONTENT_TYPES.includes(contentType)
	) {
		const bytes = await request.clone().arrayBuffer();
		if (bytes.byteLength === 0) {
			return undefined;
		}
		throw new RequestRefusedError(
			`${contentType} request bodies cannot be signed.`,
		);
	}
	const text = await request.clone().text();
	return text === "" ? undefined : text;
}
