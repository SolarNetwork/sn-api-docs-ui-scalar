import { readFileSync } from "node:fs";
import test from "ava";

import { parseConfig, selectSpec } from "../../main/ts/config.js";

const BASE_URL = "https://go.solarnetwork.net/dev/openapi/config.json";

test("parseConfig", (t) => {
	// WHEN
	const config = parseConfig(
		{
			specs: [
				{
					name: "SolarQuery",
					url: "https://data.solarnetwork.net/solarquery/api-docs",
				},
				{ name: "Local", url: "specs/local.json" },
			],
			signingOrigins: ["https://data.solarnetwork.net/"],
		},
		BASE_URL,
	);

	// THEN
	t.deepEqual(config, {
		specs: [
			{
				name: "SolarQuery",
				url: "https://data.solarnetwork.net/solarquery/api-docs",
			},
			{
				name: "Local",
				url: "https://go.solarnetwork.net/dev/openapi/specs/local.json",
			},
		],
		signingOrigins: ["https://data.solarnetwork.net"],
	});
});

test("parseConfig:siteFiles", (t) => {
	for (const file of ["public/config.json", "src/main/config.dev.json"]) {
		const config = parseConfig(
			JSON.parse(readFileSync(file, "utf8")),
			BASE_URL,
		);
		t.deepEqual(
			config.specs.map((s) => s.name),
			["SolarQuery", "SolarUser"],
			file,
		);
		for (const spec of config.specs) {
			t.true(
				config.signingOrigins.includes(new URL(spec.url).origin),
				`${file}: requests to ${spec.name} can be signed`,
			);
		}
	}
});

test("parseConfig:noSigningOrigins", (t) => {
	const config = parseConfig(
		{ specs: [{ name: "A", url: "https://example.com/a" }] },
		BASE_URL,
	);
	t.deepEqual(config.signingOrigins, []);
});

test("parseConfig:invalid", (t) => {
	for (const [data, message] of [
		[null, /not an object/],
		[{}, /no specs/],
		[{ specs: [] }, /no specs/],
		[{ specs: [{ name: "A" }] }, /Spec 1 needs/],
		[{ specs: [{ url: "https://example.com/a" }] }, /Spec 1 needs/],
		[
			{
				specs: [{ name: "A", url: "https://example.com/a" }],
				signingOrigins: "https://example.com",
			},
			/must be an array/,
		],
		[
			{
				specs: [{ name: "A", url: "https://example.com/a" }],
				signingOrigins: [1],
			},
			/must be a string/,
		],
		[
			{
				specs: [{ name: "A", url: "https://example.com/a" }],
				signingOrigins: ["https://example.com/solarquery"],
			},
			/must be an origin/,
		],
	] as [unknown, RegExp][]) {
		t.throws(
			() => parseConfig(data, BASE_URL),
			{ message },
			String(message),
		);
	}
});

test("selectSpec", (t) => {
	// GIVEN
	const config = parseConfig(
		{
			specs: [
				{ name: "SolarQuery", url: "https://example.com/q" },
				{ name: "SolarUser", url: "https://example.com/u" },
			],
		},
		BASE_URL,
	);

	// THEN
	t.is(selectSpec(config, null).name, "SolarQuery", "default is first");
	t.is(selectSpec(config, "solaruser").name, "SolarUser", "case ignored");
	t.is(selectSpec(config, "nope").name, "SolarQuery", "unknown is default");
});
