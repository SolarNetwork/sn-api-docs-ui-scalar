import test from "ava";

import {
	createBeforeRequestSigner,
	signatureOf,
	SiteSignatures,
} from "../../main/ts/requestSigner.js";
import {
	SignableRequest,
	signRequest,
	TokenCredentials,
} from "../../main/ts/signing.js";
import { createSigningFetch } from "../../main/ts/signingFetch.js";

const ORIGINS = ["http://localhost:9082"];

const SNWS2: TokenCredentials = {
	tokenId: "test-token-id",
	secret: "test-token-secret",
	method: "SNWS2",
	keyMode: "derived",
};

const RFC9421: TokenCredentials = { ...SNWS2, method: "RFC9421" };

const DATE = new Date("Tue, 25 Apr 2017 14:30:00 GMT");

const SEC_URL = "http://localhost:9082/solarquery/api/v1/sec/nodes?a=1";

function signer(
	credentials: TokenCredentials | undefined,
	signatures = new SiteSignatures(),
) {
	return createBeforeRequestSigner({
		signingOrigins: ORIGINS,
		credentials: () => credentials,
		signatures,
		now: () => DATE,
	});
}

test("siteSignatures:remembers", (t) => {
	const sigs = new SiteSignatures(2);
	sigs.add("a");
	sigs.add("b");
	t.true(sigs.signed(new Headers({ authorization: "a" })));
	t.true(sigs.signed(new Headers({ signature: "b" })));
	t.false(sigs.signed(new Headers({ authorization: "c" })));
	t.false(sigs.signed(new Headers()));
});

test("siteSignatures:limit", (t) => {
	const sigs = new SiteSignatures(2);
	sigs.add("a");
	sigs.add("b");
	sigs.add("c");
	t.false(sigs.signed(new Headers({ authorization: "a" })), "oldest dropped");
	t.true(sigs.signed(new Headers({ authorization: "c" })));
});

test("beforeRequest:snws2", async (t) => {
	// GIVEN
	const sigs = new SiteSignatures();
	const request = new Request(SEC_URL, { headers: { accept: "*/*" } });
	const builder = { headers: new Headers({ accept: "*/*" }) };

	// WHEN
	await signer(SNWS2, sigs)({ request, requestBuilder: builder });

	// THEN
	const expected = signRequest<SignableRequest>(
		{ url: SEC_URL, method: "GET", headers: { accept: "*/*" } },
		SNWS2,
		DATE,
	);
	t.is(
		builder.headers.get("authorization"),
		expected.headers!["Authorization"],
		"same signature as signRequest()",
	);
	t.is(builder.headers.get("x-sn-date"), expected.headers!["X-SN-Date"]);
	t.true(sigs.signed(builder.headers), "signature remembered");
});

test("beforeRequest:rfc9421", async (t) => {
	const sigs = new SiteSignatures();
	const request = new Request(SEC_URL);
	const builder = {
		headers: new Headers({ authorization: "Bearer typed-by-user" }),
	};
	await signer(RFC9421, sigs)({ request, requestBuilder: builder });
	t.is(builder.headers.get("authorization"), null, "typed header removed");
	t.truthy(builder.headers.get("signature-input"));
	t.truthy(builder.headers.get("signature"));
	t.true(sigs.signed(builder.headers));
});

test("beforeRequest:jsonBody", async (t) => {
	const body = `{"a":1}`;
	const request = new Request(SEC_URL, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body,
	});
	const builder = { headers: new Headers() };
	await signer(SNWS2)({ request, requestBuilder: builder });
	t.truthy(builder.headers.get("digest"), "body digest added");
	t.regex(
		builder.headers.get("authorization")!,
		/SignedHeaders=content-type;digest;host;x-sn-date,/,
	);
});

test("beforeRequest:bodyWithoutBodyProperty", async (t) => {
	// Firefox's Request has no body property
	const request = new Request(SEC_URL, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: `{"a":1}`,
	});
	Object.defineProperty(request, "body", { value: undefined });
	const builder = { headers: new Headers() };
	await signer(SNWS2)({ request, requestBuilder: builder });
	t.truthy(builder.headers.get("digest"), "body digest added");
});

test("beforeRequest:notSigned", async (t) => {
	const cases: [string, TokenCredentials | undefined, RequestInit?][] = [
		["http://localhost:9082/solarquery/api/v1/pub/nodes", SNWS2],
		[SEC_URL, undefined],
		["http://example.com/solarquery/api/v1/sec/nodes", SNWS2],
		[
			SEC_URL,
			SNWS2,
			{
				method: "POST",
				headers: { "content-type": "application/octet-stream" },
				body: "x",
			},
		],
	];
	for (const [url, credentials, init] of cases) {
		const builder = { headers: new Headers() };
		await signer(credentials)({
			request: new Request(url, init),
			requestBuilder: builder,
		});
		t.is([...builder.headers.keys()].length, 0, url);
	}
});

test("fetch:siteSignedPassesThrough", async (t) => {
	// GIVEN
	const sigs = new SiteSignatures();
	sigs.add("SNWS2 signed-by-site");
	let sent: Request | undefined;
	const fetch = createSigningFetch({
		specUrls: [],
		signingOrigins: ORIGINS,
		credentials: () => SNWS2,
		signatures: sigs,
		fetch: async (input, init) => {
			sent = new Request(input, init);
			return new Response("ok");
		},
	});

	// WHEN
	await fetch(SEC_URL, {
		headers: {
			authorization: "SNWS2 signed-by-site",
			"x-sn-date": "then",
		},
	});

	// THEN
	t.is(sent?.headers.get("authorization"), "SNWS2 signed-by-site");
	t.is(sent?.headers.get("x-sn-date"), "then", "not signed again");
});

test("fetch:typedAuthorizationDropped", async (t) => {
	let sent: Request | undefined;
	const fetch = createSigningFetch({
		specUrls: [],
		signingOrigins: ORIGINS,
		credentials: () => undefined,
		signatures: new SiteSignatures(),
		fetch: async (input, init) => {
			sent = new Request(input, init);
			return new Response("ok");
		},
	});
	await fetch("http://localhost:9082/solarquery/api/v1/pub/nodes", {
		headers: { authorization: "Basic typed", accept: "*/*" },
	});
	t.is(sent?.headers.get("authorization"), null);
	t.is(sent?.headers.get("accept"), "*/*");
});

test("signatureOf", (t) => {
	t.is(signatureOf(new Headers({ authorization: "a" })), "a");
	t.is(signatureOf(new Headers({ signature: "s" })), "s");
	t.is(signatureOf(new Headers()), undefined);
});
