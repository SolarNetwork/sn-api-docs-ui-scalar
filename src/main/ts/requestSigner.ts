import {
	CONTENT_DIGEST_HEADER,
	HttpHeaders,
	SIGNATURE_HEADER,
	SIGNATURE_INPUT_HEADER,
} from "solarnetwork-api-core/net";
import {
	headerValue,
	isSecurePath,
	signableBody,
	signRequest,
	TokenCredentials,
} from "./signing.js";

/** The headers signing adds to a request, under either scheme. */
export const SIGNATURE_HEADERS: readonly string[] = [
	HttpHeaders.AUTHORIZATION,
	HttpHeaders.X_SN_DATE,
	HttpHeaders.DIGEST,
	CONTENT_DIGEST_HEADER,
	SIGNATURE_INPUT_HEADER,
	SIGNATURE_HEADER,
];

/**
 * Get the signature a request carries: its SNWS2 `Authorization` or RFC 9421 `Signature` value.
 *
 * @param headers - the request headers
 * @returns the signature, or `undefined` if there is none
 */
export function signatureOf(headers: Headers): string | undefined {
	return (
		headers.get(HttpHeaders.AUTHORIZATION) ??
		headers.get(SIGNATURE_HEADER) ??
		undefined
	);
}

/**
 * The signatures the site made recently, so that a signed request can be told from one with an
 * `Authorization` header a user typed into Scalar.
 */
export class SiteSignatures {
	readonly #limit: number;
	readonly #values: string[] = [];

	/**
	 * Constructor.
	 *
	 * @param limit - how many signatures to remember
	 */
	constructor(limit = 50) {
		this.#limit = limit;
	}

	/**
	 * Remember a signature.
	 *
	 * @param signature - the signature
	 */
	add(signature: string): void {
		this.#values.push(signature);
		if (this.#values.length > this.#limit) {
			this.#values.shift();
		}
	}

	/**
	 * Test if a request carries a signature the site made.
	 *
	 * @param headers - the request headers
	 * @returns `true` if the request's signature is one the site made
	 */
	signed(headers: Headers): boolean {
		const signature = signatureOf(headers);
		return signature !== undefined && this.#values.includes(signature);
	}
}

/** The argument of Scalar's `onBeforeRequest` option, as far as signing uses it. */
export interface BeforeRequestInput {
	/** The request, built from the builder the way Scalar is about to build it. */
	readonly request: Request;

	/** Scalar's request builder: headers set on it go into the request Scalar sends. */
	readonly requestBuilder: { readonly headers: Headers };
}

/** The options for {@link createBeforeRequestSigner}. */
export interface BeforeRequestSignerOptions {
	/** The origins that may receive signed requests. */
	readonly signingOrigins: readonly string[];

	/** Get the authorized credentials, or `undefined` if there are none. */
	readonly credentials: () => TokenCredentials | undefined;

	/** Where to remember the signatures made. */
	readonly signatures: SiteSignatures;

	/** Get the request date; the current time by default. */
	readonly now?: () => Date;
}

/**
 * Create the function for Scalar's `onBeforeRequest` option, which signs requests in Scalar's
 * request builder.
 *
 * Headers set on the builder go into the request Scalar sends, and into the request headers it
 * shows with the response. A request that needs no signing is left alone, as is one that cannot
 * be signed here (an origin not configured for signing, or a body that is not text):
 * `customFetch` refuses those with a message.
 *
 * @param options - the options
 * @returns the `onBeforeRequest` function
 */
export function createBeforeRequestSigner(
	options: BeforeRequestSignerOptions,
): (input: BeforeRequestInput) => Promise<void> {
	const now = options.now ?? (() => new Date());
	return async ({ request, requestBuilder }) => {
		const credentials = options.credentials();
		if (!credentials) {
			return;
		}
		const url = new URL(request.url);
		if (
			!isSecurePath(url.pathname) ||
			!options.signingOrigins.includes(url.origin)
		) {
			return;
		}
		let body: string | undefined;
		try {
			body = await signableBody(request);
		} catch {
			return;
		}
		const headers: Record<string, string> = {};
		request.headers.forEach((value, name) => {
			if (name !== "authorization") {
				headers[name] = value;
			}
		});
		const signed = signRequest(
			{ url: request.url, method: request.method, headers, body },
			credentials,
			now(),
		);
		requestBuilder.headers.delete(HttpHeaders.AUTHORIZATION);
		for (const name of SIGNATURE_HEADERS) {
			const value = headerValue(signed.headers, name);
			if (value !== undefined) {
				requestBuilder.headers.set(name, value);
			}
		}
		const signature =
			headerValue(signed.headers, HttpHeaders.AUTHORIZATION) ??
			headerValue(signed.headers, SIGNATURE_HEADER);
		if (signature) {
			options.signatures.add(signature);
		}
	};
}
