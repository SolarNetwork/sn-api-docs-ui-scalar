import test from "ava";
import { createHash } from "node:crypto";

import {
	AuthorizationV2Builder,
	Environment,
	HttpMessageSignatureBuilder,
} from "solarnetwork-api-core/net";
import { MultiMap } from "solarnetwork-api-core/util";
import {
	headerValue,
	interceptRequest,
	isSecurePath,
	RequestRefusedError,
	setHeader,
	signRequest,
	SignableRequest,
	TokenCredentials,
} from "../../main/ts/signing.js";

/** The token from the `sn-api-core-js` SNWS2 tests, which have known signatures. */
const SNWS2_TEST_CREDENTIALS: TokenCredentials = {
	tokenId: "test-token-id",
	secret: "test-token-secret",
	method: "SNWS2",
	keyMode: "derived",
};

/** The `sn-api-core-js` SNWS2 test date. */
const SNWS2_TEST_DATE = new Date("Tue, 25 Apr 2017 14:30:00 GMT");

/** The token from the wiki's RFC 9421 worked example. */
const RFC9421_TEST_CREDENTIALS: TokenCredentials = {
	tokenId: "12345678901234567890",
	secret: "lsdjfpse9jfoeijfe09j",
	method: "RFC9421",
	keyMode: "derived",
};

/** The wiki's RFC 9421 worked example `created` date. */
const RFC9421_TEST_DATE = new Date(1789761471 * 1000);

/** The wiki's RFC 9421 worked example request URL. */
const RFC9421_TEST_URL =
	"http://localhost:9082/solarquery/api/v1/sec/datum/stream/datum?nodeId=123&sourceId=meter";

const TEST_ORIGINS = ["http://localhost:9082"];

const JSON_BODY = '{"nodeIds":[1,2],"sourceId":"meter"}';

function sha256Base64(content: string): string {
	return createHash("sha256").update(content, "utf8").digest("base64");
}

function signedHeaderNames(authorization: string | undefined): string[] {
	const m = authorization?.match(/SignedHeaders=([^,]+)/);
	return m ? m[1].split(";") : [];
}

function coveredComponents(signatureInput: string | undefined): string[] {
	const m = signatureInput?.match(/\(([^)]*)\)/);
	return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((c) => c[1]) : [];
}

// isSecurePath

test("isSecurePath:secure", (t) => {
	for (const path of [
		"/solarquery/api/v1/sec/nodes",
		"/api/v1/sec",
		"sec/nodes",
	]) {
		t.true(isSecurePath(path), path);
	}
});

test("isSecurePath:notSecure", (t) => {
	for (const path of [
		"/solarquery/api/v1/pub/nodes",
		"/solarquery/api/v1/secure/nodes",
		"/solarquery/api/v1/nodes/sec-ret",
		"/solarquery/api-docs",
		"/",
		"",
	]) {
		t.false(isSecurePath(path), path);
	}
});

// headers

test("headerValue:ignoresCase", (t) => {
	const headers = { "content-TYPE": "text/plain" };
	t.is(headerValue(headers, "Content-Type"), "text/plain");
	t.is(headerValue(headers, "Accept"), undefined);
	t.is(headerValue(undefined, "Accept"), undefined);
});

test("setHeader:replacesEveryCase", (t) => {
	const headers: Record<string, string> = {
		authorization: "a",
		AUTHORIZATION: "b",
		accept: "*/*",
	};
	setHeader(headers, "Authorization", "c");
	t.deepEqual(headers, { accept: "*/*", Authorization: "c" });
});

// SNWS2 signing

test("snws2:knownSignature", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "http://localhost/api/test",
		method: "GET",
		headers: {},
	};

	// WHEN
	const result = signRequest(req, SNWS2_TEST_CREDENTIALS, SNWS2_TEST_DATE);

	// THEN
	t.is(
		result.headers?.["Authorization"],
		"SNWS2 Credential=test-token-id,SignedHeaders=host;x-sn-date,Signature=c14fe9f67560fb9a37d2aa7c40b40c260a5936f999877e2469b8ddb1da7c0eb9",
		"signature matches the sn-api-core-js test vector",
	);
	t.is(result.headers?.["X-SN-Date"], "Tue, 25 Apr 2017 14:30:00 GMT");
	t.is(result.headers?.["Digest"], undefined, "no digest without a body");
});

test("snws2:knownSignature:https", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "https://data.solarnetwork.net/api/test",
	};

	// WHEN
	const result = signRequest(req, SNWS2_TEST_CREDENTIALS, SNWS2_TEST_DATE);

	// THEN
	t.is(
		result.headers?.["Authorization"],
		"SNWS2 Credential=test-token-id,SignedHeaders=host;x-sn-date,Signature=e70f99fd237e74912ac594b70bda27a84c1d41c4a3c7050d80c729496c7bff1f",
		"signature matches the sn-api-core-js test vector, with the default port omitted",
	);
});

test("snws2:sameAsBuilder", (t) => {
	// GIVEN
	const url =
		"http://localhost:9082/solarquery/api/v1/sec/datum/stream/datum?nodeId=123&sourceId=meter";
	const req: SignableRequest = { url, method: "get" };

	// WHEN
	const result = signRequest(req, SNWS2_TEST_CREDENTIALS, SNWS2_TEST_DATE);

	// THEN
	const expected = new AuthorizationV2Builder(
		SNWS2_TEST_CREDENTIALS.tokenId,
		new Environment(new URL(url)),
	)
		.method("GET")
		.url(url)
		.snDate(true)
		.date(SNWS2_TEST_DATE)
		.build(SNWS2_TEST_CREDENTIALS.secret);
	t.is(result.headers?.["Authorization"], expected);
});

test("snws2:queryDecodedAsServer", (t) => {
	// GIVEN
	const url =
		"http://localhost:9082/solarquery/api/v1/sec/x?b=2&a=x%20y&a=z+w&c=p=q&flag&d=%2B%26";
	const req: SignableRequest = { url };

	// WHEN
	const result = signRequest(req, SNWS2_TEST_CREDENTIALS, SNWS2_TEST_DATE);

	// THEN
	// the server decodes `+` as a space, keeps `=` in a value, gives a bare name an empty value,
	// and keeps repeated values in order; its canonical query sorts the names
	const params = new MultiMap();
	params.add("b", "2");
	params.add("a", "x y");
	params.add("a", "z w");
	params.add("c", "p=q");
	params.add("flag", "");
	params.add("d", "+&");
	const builder = new AuthorizationV2Builder(SNWS2_TEST_CREDENTIALS.tokenId)
		.method("GET")
		.url("http://localhost:9082/solarquery/api/v1/sec/x")
		.queryParams(params)
		.snDate(true)
		.date(SNWS2_TEST_DATE);
	t.is(
		builder.canonicalQueryParameters(),
		"a=x%20y&a=z%20w&b=2&c=p%3Dq&d=%2B%26&flag=",
		"expected canonical query",
	);
	t.is(
		result.headers?.["Authorization"],
		builder.build(SNWS2_TEST_CREDENTIALS.secret),
	);
});

test("snws2:jsonBody", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "http://localhost:9082/solaruser/api/v1/sec/thing",
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON_BODY,
	};

	// WHEN
	const result = signRequest(req, SNWS2_TEST_CREDENTIALS, SNWS2_TEST_DATE);

	// THEN
	t.is(result.headers?.["Digest"], "sha-256=" + sha256Base64(JSON_BODY));
	t.deepEqual(signedHeaderNames(result.headers?.["Authorization"]), [
		"content-type",
		"digest",
		"host",
		"x-sn-date",
	]);
	const expected = new AuthorizationV2Builder(SNWS2_TEST_CREDENTIALS.tokenId)
		.method("POST")
		.url(req.url)
		.contentType("application/json")
		.computeContentDigest(JSON_BODY)
		.snDate(true)
		.date(SNWS2_TEST_DATE)
		.build(SNWS2_TEST_CREDENTIALS.secret);
	t.is(result.headers?.["Authorization"], expected);
	t.is(result.body, JSON_BODY);
});

test("snws2:formBody", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "http://localhost:9082/solaruser/api/v1/sec/thing?a=1",
		method: "POST",
		headers: {
			"content-type": "application/x-www-form-urlencoded; charset=UTF-8",
		},
		body: "b=hello+world&a=2",
	};

	// WHEN
	const result = signRequest(req, SNWS2_TEST_CREDENTIALS, SNWS2_TEST_DATE);

	// THEN
	t.is(result.headers?.["Digest"], undefined, "no digest for a form");
	t.deepEqual(signedHeaderNames(result.headers?.["Authorization"]), [
		"content-type",
		"host",
		"x-sn-date",
	]);
	const params = new MultiMap();
	params.add("a", "1");
	params.add("a", "2");
	params.add("b", "hello world");
	const expected = new AuthorizationV2Builder(SNWS2_TEST_CREDENTIALS.tokenId)
		.method("POST")
		.url("http://localhost:9082/solaruser/api/v1/sec/thing")
		.queryParams(params)
		.contentType("application/x-www-form-urlencoded; charset=UTF-8")
		.snDate(true)
		.date(SNWS2_TEST_DATE)
		.build(SNWS2_TEST_CREDENTIALS.secret);
	t.is(
		result.headers?.["Authorization"],
		expected,
		"form parameters signed as query parameters, after those in the URL",
	);
});

test("snws2:snHeaders", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "http://localhost:9082/solarquery/api/v1/sec/nodes",
		headers: { "x-sn-foo": "bar", "X-SN-Date": "stale" },
	};

	// WHEN
	const result = signRequest(req, SNWS2_TEST_CREDENTIALS, SNWS2_TEST_DATE);

	// THEN
	t.deepEqual(signedHeaderNames(result.headers?.["Authorization"]), [
		"host",
		"x-sn-date",
		"x-sn-foo",
	]);
	t.is(result.headers?.["x-sn-foo"], "bar");
	t.is(result.headers?.["X-SN-Date"], "Tue, 25 Apr 2017 14:30:00 GMT");
	t.falsy(result.headers?.["x-sn-date"]);
});

// RFC 9421 signing

test("rfc9421:wikiExample:derivedKey", (t) => {
	// GIVEN
	const req: SignableRequest = { url: RFC9421_TEST_URL, method: "GET" };

	// WHEN
	const result = signRequest(
		req,
		RFC9421_TEST_CREDENTIALS,
		RFC9421_TEST_DATE,
	);

	// THEN
	t.is(
		result.headers?.["Signature"],
		"sn=:8gcZ/Rdd932qOF1Cm+hpu7M/hQQ92A3dCffFxtyTSWg=:",
		"signature matches the wiki example",
	);
	t.deepEqual(coveredComponents(result.headers?.["Signature-Input"]), [
		"@method",
		"@authority",
		"@path",
		"@query",
	]);
	t.regex(
		result.headers?.["Signature-Input"] ?? "",
		/;created=1789761471;keyid="12345678901234567890:20260918"/,
	);
	t.is(result.headers?.["Authorization"], undefined);
	t.is(result.headers?.["X-SN-Date"], undefined);
});

test("rfc9421:wikiExample:secretKey", (t) => {
	// GIVEN
	const req: SignableRequest = { url: RFC9421_TEST_URL, method: "GET" };

	// WHEN
	const result = signRequest(
		req,
		{ ...RFC9421_TEST_CREDENTIALS, keyMode: "secret" },
		RFC9421_TEST_DATE,
	);

	// THEN
	t.is(
		result.headers?.["Signature"],
		"sn=:yt00kJV0rsRBmP7Pu7C8J2f+avzPAAzv1vEGX+SrCd8=:",
		"signature matches the wiki example",
	);
	t.regex(
		result.headers?.["Signature-Input"] ?? "",
		/;keyid="12345678901234567890";/,
	);
});

test("rfc9421:queryCoveredAsSent", (t) => {
	// GIVEN
	const url =
		"http://localhost:9082/solarquery/api/v1/sec/x?b=2&a=x%20y&a=z+w&flag";
	const req: SignableRequest = { url };

	// WHEN
	const result = signRequest(
		req,
		RFC9421_TEST_CREDENTIALS,
		RFC9421_TEST_DATE,
	);

	// THEN
	const builder = new HttpMessageSignatureBuilder(
		RFC9421_TEST_CREDENTIALS.tokenId,
	)
		.method("GET")
		.url(url)
		.date(RFC9421_TEST_DATE)
		.derivedSigningKey(true)
		.coverRequiredComponents();
	t.is(
		result.headers?.["Signature"],
		builder.signatureHeaderValue(RFC9421_TEST_CREDENTIALS.secret),
	);
	t.is(result.url, url, "URL sent as signed");
});

test("rfc9421:jsonBody", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "http://localhost:9082/solaruser/api/v1/sec/thing",
		method: "PUT",
		headers: { "content-type": "application/json" },
		body: JSON_BODY,
	};

	// WHEN
	const result = signRequest(
		req,
		RFC9421_TEST_CREDENTIALS,
		RFC9421_TEST_DATE,
	);

	// THEN
	t.is(
		result.headers?.["Content-Digest"],
		"sha-256=:" + sha256Base64(JSON_BODY) + ":",
	);
	t.deepEqual(coveredComponents(result.headers?.["Signature-Input"]), [
		"@method",
		"@authority",
		"@path",
		"content-type",
		"content-digest",
	]);
	t.is(result.headers?.["Digest"], undefined);
});

test("rfc9421:formBody", (t) => {
	// GIVEN
	const body = "b=hello+world&a=2";
	const req: SignableRequest = {
		url: "http://localhost:9082/solaruser/api/v1/sec/thing",
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body,
	};

	// WHEN
	const result = signRequest(
		req,
		RFC9421_TEST_CREDENTIALS,
		RFC9421_TEST_DATE,
	);

	// THEN
	t.is(
		result.headers?.["Content-Digest"],
		"sha-256=:" + sha256Base64(body) + ":",
		"form content digested like any body",
	);
	t.true(
		coveredComponents(result.headers?.["Signature-Input"]).includes(
			"content-digest",
		),
	);
});

test("rfc9421:snHeaders", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "http://localhost:9082/solarquery/api/v1/sec/nodes",
		headers: { "X-SN-Foo": "bar" },
	};

	// WHEN
	const result = signRequest(
		req,
		RFC9421_TEST_CREDENTIALS,
		RFC9421_TEST_DATE,
	);

	// THEN
	t.deepEqual(coveredComponents(result.headers?.["Signature-Input"]), [
		"@method",
		"@authority",
		"@path",
		"x-sn-foo",
	]);
});

// bodies and headers in general

test("sign:urlSearchParamsBody", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "http://localhost:9082/solaruser/api/v1/sec/thing",
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams([["a", "1 2"]]),
	};

	// WHEN
	const result = signRequest(
		req,
		RFC9421_TEST_CREDENTIALS,
		RFC9421_TEST_DATE,
	);

	// THEN
	t.is(result.body, "a=1+2", "body sent as the text that was signed");
	t.is(
		result.headers?.["Content-Digest"],
		"sha-256=:" + sha256Base64("a=1+2") + ":",
	);
});

test("sign:multipartRefused", (t) => {
	for (const credentials of [
		SNWS2_TEST_CREDENTIALS,
		RFC9421_TEST_CREDENTIALS,
	]) {
		const form = new FormData();
		form.append("a", "1");
		t.throws(
			() =>
				signRequest(
					{
						url: "http://localhost:9082/solaruser/api/v1/sec/thing",
						method: "POST",
						body: form,
					},
					credentials,
					RFC9421_TEST_DATE,
				),
			{ message: /Multipart/ },
		);
		t.throws(
			() =>
				signRequest(
					{
						url: "http://localhost:9082/solaruser/api/v1/sec/thing",
						method: "POST",
						headers: {
							"Content-Type": "multipart/form-data; boundary=x",
						},
						body: "--x--",
					},
					credentials,
					RFC9421_TEST_DATE,
				),
			{ message: /Multipart/ },
		);
	}
});

test("sign:binaryBodyRefused", (t) => {
	t.throws(
		() =>
			signRequest(
				{
					url: "http://localhost:9082/solaruser/api/v1/sec/thing",
					method: "POST",
					body: new Uint8Array([1, 2, 3]),
				},
				SNWS2_TEST_CREDENTIALS,
				SNWS2_TEST_DATE,
			),
		{ message: /text request bodies/ },
	);
});

test("sign:getBodyIgnored", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "http://localhost:9082/solarquery/api/v1/sec/nodes",
		method: "GET",
		body: "ignored",
	};

	// WHEN
	const result = signRequest(
		req,
		RFC9421_TEST_CREDENTIALS,
		RFC9421_TEST_DATE,
	);

	// THEN
	t.is(result.headers?.["Content-Digest"], undefined);
});

test("sign:mixedCaseHeadersReplaced", (t) => {
	for (const credentials of [
		SNWS2_TEST_CREDENTIALS,
		RFC9421_TEST_CREDENTIALS,
	]) {
		// GIVEN
		const req: SignableRequest = {
			url: "http://localhost:9082/solaruser/api/v1/sec/thing",
			method: "POST",
			headers: {
				accept: "application/json",
				"content-type": "application/json",
				authorization: "old",
				"x-sn-date": "old",
				digest: "old",
				"content-digest": "old",
				signature: "old",
				"signature-input": "old",
			},
			body: JSON_BODY,
		};

		// WHEN
		const result = signRequest(req, credentials, RFC9421_TEST_DATE);

		// THEN
		const names = Object.keys(result.headers ?? {}).map((n) =>
			n.toLowerCase(),
		);
		t.is(new Set(names).size, names.length, "no duplicate headers");
		t.is(headerValue(result.headers, "accept"), "application/json");
		for (const name of credentials.method === "SNWS2"
			? ["authorization", "x-sn-date", "digest"]
			: ["signature", "signature-input", "content-digest"]) {
			t.not(headerValue(result.headers, name), "old", name);
		}
	}
});

test("sign:requestNotChanged", (t) => {
	// GIVEN
	const headers = { accept: "*/*" };
	const req: SignableRequest = {
		url: "http://localhost:9082/solarquery/api/v1/sec/nodes",
		headers,
		other: 1,
	};

	// WHEN
	const result = signRequest(req, SNWS2_TEST_CREDENTIALS, SNWS2_TEST_DATE);

	// THEN
	t.deepEqual(headers, { accept: "*/*" }, "original headers unchanged");
	t.not(result, req);
	t.is(result.other, 1, "other properties copied");
});

test("sign:urlNormalized", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "http://LOCALHOST:9082/solarquery/api/v1/sec/x?a=b c",
	};

	// WHEN
	const result = signRequest(
		req,
		RFC9421_TEST_CREDENTIALS,
		RFC9421_TEST_DATE,
	);

	// THEN
	t.is(result.url, "http://localhost:9082/solarquery/api/v1/sec/x?a=b%20c");
});

// interceptRequest

test("intercept:noCredentials", (t) => {
	const req: SignableRequest = {
		url: "http://localhost:9082/solarquery/api/v1/sec/nodes",
	};
	t.is(interceptRequest(req, undefined, TEST_ORIGINS, new Date()), req);
});

test("intercept:publicPath", (t) => {
	const req: SignableRequest = {
		url: "http://localhost:9082/solarquery/api/v1/pub/nodes",
	};
	t.is(
		interceptRequest(req, SNWS2_TEST_CREDENTIALS, TEST_ORIGINS, new Date()),
		req,
	);
});

test("intercept:specDownload", (t) => {
	for (const url of [
		"http://localhost:9082/solarquery/api-docs",
		"https://example.com/docs/api-docs.yaml",
	]) {
		const req: SignableRequest = { url, loadSpec: true };
		t.is(
			interceptRequest(
				req,
				SNWS2_TEST_CREDENTIALS,
				TEST_ORIGINS,
				new Date(),
			),
			req,
			url,
		);
	}
});

test("intercept:otherOrigin", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "https://example.com/solarquery/api/v1/sec/nodes",
	};

	// WHEN
	const err = t.throws(
		() =>
			interceptRequest(
				req,
				SNWS2_TEST_CREDENTIALS,
				TEST_ORIGINS,
				new Date(),
			),
		{ instanceOf: RequestRefusedError },
	);

	// THEN
	t.regex(err!.message, /^Not sent: example\.com is not a configured/);
});

test("intercept:otherPort", (t) => {
	const req: SignableRequest = {
		url: "http://localhost:9999/solarquery/api/v1/sec/nodes",
	};
	const err = t.throws(
		() =>
			interceptRequest(
				req,
				SNWS2_TEST_CREDENTIALS,
				TEST_ORIGINS,
				new Date(),
			),
		{ instanceOf: RequestRefusedError },
	);
	t.regex(err!.message, /localhost:9999 is not a configured/);
});

test("intercept:unsignableBody", (t) => {
	// GIVEN
	const form = new FormData();
	form.append("a", "1");
	const req: SignableRequest = {
		url: "http://localhost:9082/solaruser/api/v1/sec/thing",
		method: "POST",
		headers: { accept: "*/*" },
		body: form,
	};

	// WHEN
	const err = t.throws(
		() =>
			interceptRequest(
				req,
				RFC9421_TEST_CREDENTIALS,
				TEST_ORIGINS,
				new Date(),
			),
		{ instanceOf: RequestRefusedError },
	);

	// THEN
	t.is(err!.message, "Not sent: Multipart request bodies cannot be signed.");
	t.deepEqual(req.headers, { accept: "*/*" }, "request not changed");
});

test("intercept:signs", (t) => {
	// GIVEN
	const req: SignableRequest = {
		url: "http://localhost:9082/solarquery/api/v1/sec/nodes",
	};

	// WHEN
	const result = interceptRequest(
		req,
		SNWS2_TEST_CREDENTIALS,
		TEST_ORIGINS,
		SNWS2_TEST_DATE,
	);

	// THEN
	t.deepEqual(
		result,
		signRequest(req, SNWS2_TEST_CREDENTIALS, SNWS2_TEST_DATE),
	);
});
