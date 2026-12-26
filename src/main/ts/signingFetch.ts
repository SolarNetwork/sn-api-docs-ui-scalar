import {
	interceptRequest,
	isSecurePath,
	signableBody,
	TokenCredentials,
} from "./signing.js";
import { SiteSignatures } from "./requestSigner.js";
import { rewriteSpec, SpecRewriteOptions } from "./specRewrite.js";

/** The `fetch()` signature Scalar's `customFetch` option takes. */
export type FetchFunction = (
	input: RequestInfo | URL,
	init?: RequestInit,
) => Promise<Response>;

/** The options for {@link createSigningFetch}. */
export interface SigningFetchOptions {
	/** The absolute URLs of the configured specs, whose downloads are rewritten. */
	readonly specUrls: readonly string[];

	/** Get the options for rewriting a spec, given its URL as configured. */
	readonly specRewrite?: (specUrl: string) => SpecRewriteOptions;

	/** The origins that may receive signed requests. */
	readonly signingOrigins: readonly string[];

	/** Get the authorized credentials, or `undefined` if there are none. */
	readonly credentials: () => TokenCredentials | undefined;

	/**
	 * The signatures the site made in Scalar's `onBeforeRequest`: a request carrying one is sent
	 * as it is. Without it, every request is signed here.
	 */
	readonly signatures?: SiteSignatures;

	/** The `fetch()` to send requests with; the global one by default. */
	readonly fetch?: FetchFunction;

	/** Get the request date; the current time by default. */
	readonly now?: () => Date;
}

/**
 * Create the `fetch()` Scalar sends every request through.
 *
 * - A configured spec's download is rewritten for the site (see `rewriteSpec()`).
 * - Any `Authorization` header the site did not make is dropped: the site owns authentication.
 * - A request to a secure path, when credentials are authorized, is sent as it is if the site
 *   already signed it (see `createBeforeRequestSigner()`), and otherwise signed here, or refused
 *   with a `RequestRefusedError` when it cannot be signed.
 *
 * @param options - the options
 * @returns the fetch function
 */
export function createSigningFetch(
	options: SigningFetchOptions,
): FetchFunction {
	const doFetch: FetchFunction =
		options.fetch ?? ((input, init) => globalThis.fetch(input, init));
	const now = options.now ?? (() => new Date());
	const specUrls = new Map(options.specUrls.map((u) => [new URL(u).href, u]));

	return async (input, init) => {
		const request = new Request(input, init);
		const specUrl = specUrls.get(request.url);
		if (specUrl !== undefined) {
			return rewriteSpec(
				await doFetch(request),
				options.specRewrite?.(specUrl),
			);
		}

		const siteSigned = !!options.signatures?.signed(request.headers);
		const headers: Record<string, string> = {};
		request.headers.forEach((value, name) => {
			if (siteSigned || name !== "authorization") {
				headers[name] = value;
			}
		});

		const credentials = options.credentials();
		if (
			!credentials ||
			!isSecurePath(new URL(request.url).pathname) ||
			siteSigned
		) {
			return doFetch(new Request(request, { headers }));
		}

		const body = await signableBody(request);
		const signed = interceptRequest(
			{ url: request.url, method: request.method, headers, body },
			credentials,
			options.signingOrigins,
			now(),
		);
		return doFetch(signed.url, {
			method: signed.method,
			headers: signed.headers,
			body: signed.body as BodyInit | undefined,
			signal: request.signal,
			cache: request.cache,
			credentials: request.credentials,
			redirect: request.redirect,
		});
	};
}
