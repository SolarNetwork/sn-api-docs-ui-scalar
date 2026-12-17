import test from "ava";

import { curlCommand, shellQuote } from "../../main/ts/curl.js";

test("shellQuote:plain", (t) => {
	t.is(shellQuote("abc"), "'abc'");
});

test("shellQuote:singleQuote", (t) => {
	t.is(shellQuote("it's"), `'it'\\''s'`);
});

test("curl:get", (t) => {
	// GIVEN
	const headers = new Headers({
		accept: "application/json",
		"x-sn-date": "Wed, 16 Dec 2026 22:35:51 GMT",
	});

	// WHEN
	const result = curlCommand(
		"GET",
		"http://localhost:9082/solarquery/api/v1/sec/nodes?a=1&b=2",
		headers,
	);

	// THEN
	t.is(
		result,
		[
			"curl 'http://localhost:9082/solarquery/api/v1/sec/nodes?a=1&b=2'",
			"  --header 'accept: application/json'",
			"  --header 'x-sn-date: Wed, 16 Dec 2026 22:35:51 GMT'",
		].join(" \\\n"),
	);
});

test("curl:postBody", (t) => {
	const result = curlCommand(
		"post",
		"http://localhost/x",
		new Headers({ "content-type": "application/json" }),
		`{"name":"it's"}`,
	);
	t.is(
		result,
		[
			"curl 'http://localhost/x'",
			"  --request POST",
			"  --header 'content-type: application/json'",
			`  --data-raw '{"name":"it'\\''s"}'`,
		].join(" \\\n"),
	);
});
