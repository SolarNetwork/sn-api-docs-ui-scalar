import test from "ava";

import {
	interceptRequest,
	RequestRefusedError,
	SignableRequest,
	signableBody,
	TokenCredentials,
} from "../../main/ts/signing.js";
import {
	FetchFunction,
	createSigningFetch,
} from "../../main/ts/signingFetch.js";

const ORIGINS = ["http://localhost:9082"];
const SPEC_URL = "http://localhost:9082/solarquery/api-docs";
const SEC_URL = "http://localhost:9082/solarquery/api/v1/sec/nodes";
const PUB_URL = "http://localhost:9082/solarquery/api/v1/pub/nodes";

const SNWS2: TokenCredentials = {
	tokenId: "test-token-id",
	secret: "test-token-secret",
	method: "SNWS2",
	keyMode: "derived",
};

const DATE = new Date("Tue, 25 Apr 2017 14:30:00 GMT");

/** A fetch call the mock received. */
interface Call {
	readonly request: Request;
	readonly init?: RequestInit;
}

/**
 * Create a signing fetch with a mock fetch that records its calls.
 *
 * @param credentials - the credentials
 * @param respond - the response to give
 * @returns the fetch and its calls
 */
function setup(
	credentials: TokenCredentials | undefined,
	respond: () => Response = () => new Response("ok"),
) {
	const calls: Call[] = [];
	const mock: FetchFunction = async (input, init) => {
		calls.push({ request: new Request(input, init), init });
		return respond();
	};
	const fetch = createSigningFetch({
		specUrls: [SPEC_URL],
		specRewrite: (url) => ({ guide: `## Guide to ${url}` }),
		signingOrigins: ORIGINS,
		credentials: () => credentials,
		fetch: mock,
		now: () => DATE,
	});
	return { fetch, calls };
}

test("fetch:specDownloadRewritten", async (t) => {
	// GIVEN
	const spec = {
		info: { title: "T" },
		paths: { "/sec/x": { get: { security: [{ Token: [] }] } } },
		components: { securitySchemes: { Token: { type: "http" } } },
	};
	const { fetch, calls } = setup(
		SNWS2,
		() =>
			new Response(JSON.stringify(spec), {
				headers: { "Content-Type": "application/json" },
			}),
	);

	// WHEN
	const res = await fetch(SPEC_URL);

	// THEN
	t.is(calls.length, 1);
	t.is(calls[0].request.url, SPEC_URL);
	t.is(calls[0].request.headers.get("authorization"), null, "not signed");
	const api = await res.json();
	t.is(api.components.securitySchemes, undefined, "rewritten");
	t.is(api.info.description, `## Guide to ${SPEC_URL}`);
});

test("fetch:publicUnchangedButAuthorization", async (t) => {
	// GIVEN
	const { fetch, calls } = setup(SNWS2);

	// WHEN
	await fetch(PUB_URL + "?a=1", {
		method: "POST",
		headers: {
			accept: "application/json",
			authorization: "Basic dXNlcjpwYXNz",
			"content-type": "application/json",
		},
		body: `{"a":1}`,
	});

	// THEN
	const sent = calls[0].request;
	t.is(sent.url, PUB_URL + "?a=1");
	t.is(sent.method, "POST");
	t.is(sent.headers.get("accept"), "application/json");
	t.is(sent.headers.get("authorization"), null, "Scalar's header dropped");
	t.is(sent.headers.get("x-sn-date"), null, "not signed");
	t.is(await sent.text(), `{"a":1}`);
});

test("fetch:noCredentialsUnsigned", async (t) => {
	const { fetch, calls } = setup(undefined);
	await fetch(SEC_URL, { headers: { authorization: "Bearer x" } });
	t.is(calls[0].request.url, SEC_URL);
	t.is(calls[0].request.headers.get("authorization"), null);
	t.is(calls[0].request.headers.get("x-sn-date"), null);
});

test("fetch:signsWhatTheHookDidNot", async (t) => {
	// GIVEN
	const { fetch, calls } = setup(SNWS2);

	// WHEN
	await fetch(SEC_URL, {
		headers: { accept: "application/json", authorization: "Basic typed" },
	});

	// THEN
	const expected = interceptRequest<SignableRequest>(
		{
			url: SEC_URL,
			method: "GET",
			headers: { accept: "application/json" },
		},
		SNWS2,
		ORIGINS,
		DATE,
	);
	const sent = calls[0].request;
	t.is(sent.headers.get("authorization"), expected.headers!["Authorization"]);
	t.is(sent.headers.get("x-sn-date"), expected.headers!["X-SN-Date"]);
	t.is(sent.headers.get("accept"), "application/json");
});

test("fetch:jsonBodySignedAndSent", async (t) => {
	// GIVEN
	const { fetch, calls } = setup({ ...SNWS2, method: "RFC9421" });
	const body = `{"name":"test"}`;

	// WHEN
	await fetch(SEC_URL, {
		method: "PUT",
		headers: { "content-type": "application/json" },
		body,
	});

	// THEN
	const sent = calls[0].request;
	t.is(sent.method, "PUT");
	t.truthy(sent.headers.get("content-digest"));
	t.truthy(sent.headers.get("signature"));
	t.regex(sent.headers.get("signature-input")!, /"content-digest"/);
	t.is(await sent.text(), body, "the same body");
});

test("fetch:signalAndCachePassed", async (t) => {
	// GIVEN
	const { fetch, calls } = setup(SNWS2);
	const controller = new AbortController();

	// WHEN
	await fetch(SEC_URL, { signal: controller.signal, cache: "no-store" });
	controller.abort();

	// THEN
	t.is(calls[0].init?.cache, "no-store");
	t.true(
		calls[0].init?.signal?.aborted,
		"cancelling the request cancels the fetch",
	);
});

test("fetch:otherOriginRefused", async (t) => {
	const { fetch, calls } = setup(SNWS2);
	const err = await t.throwsAsync(
		fetch("http://example.com/solarquery/api/v1/sec/nodes"),
		{ instanceOf: RequestRefusedError },
	);
	t.regex(err!.message, /^Not sent: example\.com is not a configured/);
	t.is(calls.length, 0, "nothing sent");
});

test("fetch:multipartRefused", async (t) => {
	const { fetch, calls } = setup(SNWS2);
	const form = new FormData();
	form.append("a", "1");
	const err = await t.throwsAsync(
		fetch(SEC_URL, { method: "POST", body: form }),
		{ instanceOf: RequestRefusedError },
	);
	t.regex(
		err!.message,
		/multipart\/form-data request bodies cannot be signed/,
	);
	t.is(calls.length, 0);
});

test("fetch:binaryRefused", async (t) => {
	const { fetch, calls } = setup(SNWS2);
	await t.throwsAsync(
		fetch(SEC_URL, {
			method: "POST",
			headers: { "content-type": "application/octet-stream" },
			body: new Uint8Array([1, 2, 3]),
		}),
		{ instanceOf: RequestRefusedError },
	);
	t.is(calls.length, 0);
});

test("signableBody:none", async (t) => {
	t.is(await signableBody(new Request(SEC_URL)), undefined);
});

test("signableBody:text", async (t) => {
	const cases: [string, string][] = [
		["text/plain;charset=UTF-8", "hello"],
		["application/json; charset=utf-8", `{"a":1}`],
		["application/vnd.thing+json", `{"b":2}`],
		["application/x-www-form-urlencoded", "a=1&b=2"],
		["application/xml", "<a/>"],
	];
	for (const [type, body] of cases) {
		const request = new Request(SEC_URL, {
			method: "POST",
			headers: { "content-type": type },
			body,
		});
		t.is(await signableBody(request), body, type);
		t.is(await request.text(), body, "still readable");
	}
});

test("signableBody:refused", async (t) => {
	const form = new FormData();
	form.append("a", "1");
	const cases: Request[] = [
		new Request(SEC_URL, { method: "POST", body: form }),
		new Request(SEC_URL, {
			method: "POST",
			headers: { "content-type": "image/png" },
			body: new Uint8Array([1]),
		}),
	];
	for (const request of cases) {
		await t.throwsAsync(signableBody(request), {
			instanceOf: RequestRefusedError,
		});
	}
});

/**
 * Hide a request's `body` property, as Firefox's `Request` has none.
 *
 * @param request - the request
 * @returns the request
 */
function firefoxLike(request: Request): Request {
	Object.defineProperty(request, "body", { value: undefined });
	return request;
}

test("signableBody:noBodyProperty", async (t) => {
	const request = firefoxLike(
		new Request(SEC_URL, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: `{"a":1}`,
		}),
	);
	t.is(await signableBody(request), `{"a":1}`, "read without request.body");
});

test("signableBody:emptyPost", async (t) => {
	t.is(
		await signableBody(new Request(SEC_URL, { method: "POST" })),
		undefined,
	);
	t.is(
		await signableBody(
			new Request(SEC_URL, {
				method: "POST",
				headers: { "content-type": "application/octet-stream" },
			}),
		),
		undefined,
		"no binary body to refuse",
	);
});

test("signableBody:binaryWithoutBodyProperty", async (t) => {
	const request = firefoxLike(
		new Request(SEC_URL, {
			method: "POST",
			headers: { "content-type": "application/octet-stream" },
			body: new Uint8Array([1, 2]),
		}),
	);
	await t.throwsAsync(signableBody(request), {
		instanceOf: RequestRefusedError,
	});
});
