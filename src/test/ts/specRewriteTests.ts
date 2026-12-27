import test from "ava";

import {
	DISABLED_EXAMPLE_NAME,
	rewriteSpec,
	rewriteSpecDocument,
	TOKEN_OPTIONAL_BADGE,
} from "../../main/ts/specRewrite.js";

type Json = Record<string, any>;

const SCHEME = "SolarNetworkToken";

/**
 * Create a test document, with one operation per security case.
 *
 * @returns the document
 */
function testDoc(): Json {
	return {
		openapi: "3.1.0",
		info: { title: "Test", description: "The API." },
		paths: {
			"/optional": {
				get: { security: [{ [SCHEME]: [] }, {}] },
			},
			"/required": {
				get: { security: [{ [SCHEME]: [] }] },
			},
			"/none": {
				get: {},
			},
			"/public": {
				get: { security: [{}] },
			},
			"/badged": {
				get: {
					security: [{ [SCHEME]: [] }, {}],
					"x-badges": [{ name: "Beta" }],
				},
			},
		},
		components: {
			securitySchemes: {
				[SCHEME]: {
					type: "http",
					scheme: "SNWS2",
					description: "Sign with a token.",
				},
			},
			schemas: { Thing: { type: "object" } },
		},
	};
}

test("badges", (t) => {
	// WHEN
	const api = rewriteSpecDocument(testDoc());

	// THEN
	t.deepEqual(api.paths["/optional"].get["x-badges"], [TOKEN_OPTIONAL_BADGE]);
	t.is(api.paths["/required"].get["x-badges"], undefined, "required: none");
	t.is(api.paths["/none"].get["x-badges"], undefined, "no security: none");
	t.is(api.paths["/public"].get["x-badges"], undefined, "only {}: none");
	t.deepEqual(
		api.paths["/badged"].get["x-badges"],
		[{ name: "Beta" }, TOKEN_OPTIONAL_BADGE],
		"existing badges kept",
	);
});

test("badges:documentSecurity", (t) => {
	// GIVEN
	const doc = testDoc();
	doc.security = [{ [SCHEME]: [] }, {}];

	// WHEN
	const api = rewriteSpecDocument(doc);

	// THEN
	t.deepEqual(
		api.paths["/none"].get["x-badges"],
		[TOKEN_OPTIONAL_BADGE],
		"inherits the document's security",
	);
	t.is(
		api.paths["/required"].get["x-badges"],
		undefined,
		"own security wins",
	);
	t.is(api.security, undefined, "document security removed");
});

test("securityRemoved", (t) => {
	// WHEN
	const api = rewriteSpecDocument(testDoc());

	// THEN
	for (const item of Object.values(api.paths as Json)) {
		t.is(item.get.security, undefined);
	}
	t.is(api.components.securitySchemes, undefined);
	t.deepEqual(api.components.schemas, { Thing: { type: "object" } });
	t.is(
		api.info.description,
		"The API.\n\n## Authentication\n\nSign with a token.",
	);
});

test("guide", (t) => {
	// WHEN
	const api = rewriteSpecDocument(testDoc(), { guide: "## Using\n\nHi.\n" });

	// THEN
	t.is(
		api.info.description,
		"The API.\n\n## Authentication\n\nSign with a token.\n\n## Using\n\nHi.",
	);
});

test("guide:noInfoOrSchemes", (t) => {
	const api = rewriteSpecDocument({ paths: {} }, { guide: "## Using" });
	t.deepEqual(api.info, { description: "## Using" });
});

test("noAdditions", (t) => {
	const api = rewriteSpecDocument({ info: { title: "T" }, paths: {} });
	t.deepEqual(api.info, { title: "T" }, "description not added");
});

test("examples:disabled", (t) => {
	// GIVEN
	const doc: Json = {
		paths: {
			"/things": {
				parameters: [{ name: "pathLevel", in: "query", example: "p" }],
				get: {
					parameters: [
						{ name: "country", in: "query", example: "NZ" },
						{
							name: "tolerance",
							in: "query",
							schema: { type: "string", default: "P1M" },
						},
						{
							name: "source",
							in: "query",
							examples: {
								first: { value: "/a" },
								second: { value: "/b" },
							},
						},
						{
							name: "kind",
							in: "query",
							schema: { type: "string", examples: ["Node"] },
						},
						{
							name: "date",
							in: "query",
							required: true,
							example: "2026-12-16",
						},
						{ name: "X-Thing", in: "header", example: "h" },
						{
							name: "plain",
							in: "query",
							schema: { type: "string" },
						},
						{
							name: "agg",
							in: "query",
							schema: { type: "string", enum: ["Hour", "Day"] },
						},
					],
				},
			},
		},
	};

	// WHEN
	const api = rewriteSpecDocument(doc);

	// THEN
	const disabled = (value: unknown) => ({
		[DISABLED_EXAMPLE_NAME]: { value, "x-disabled": true },
	});
	const params = api.paths["/things"].get.parameters;
	const byName = (name: string) => params.find((p: Json) => p.name === name);
	t.deepEqual(api.paths["/things"].parameters[0].examples, disabled("p"));
	t.deepEqual(byName("country").examples, disabled("NZ"));
	t.is(byName("country").example, undefined, "example replaced");
	t.deepEqual(byName("tolerance").examples, disabled("P1M"));
	t.is(byName("tolerance").schema.default, "P1M", "default kept");
	t.deepEqual(byName("source").examples, disabled("/a"), "first example");
	t.deepEqual(byName("kind").examples, disabled("Node"));
	t.is(byName("date").example, "2026-12-16", "required left alone");
	t.is(byName("date").examples, undefined);
	t.is(byName("X-Thing").example, "h", "header left alone");
	t.is(byName("plain").examples, undefined, "nothing authored");
	t.is(byName("agg").examples, undefined, "an enum is not authored");
});

/**
 * Create a test document with a form body and a JSON body that share a schema.
 *
 * @param properties - the schema's properties
 * @returns the document
 */
function bodyDoc(properties: Json): Json {
	const schema = { $ref: "#/components/schemas/Input" };
	const content = (type: string) => ({
		requestBody: { content: { [type]: { schema } } },
	});
	return {
		openapi: "3.1.0",
		info: { title: "Test" },
		paths: {
			"/form": { post: content("application/x-www-form-urlencoded") },
			"/json": { post: content("application/json") },
		},
		components: {
			schemas: {
				Input: { type: "object", required: ["ids"], properties },
			},
		},
	};
}

test("formArrays", (t) => {
	// GIVEN
	const properties = {
		ids: { type: "array", description: "The IDs.", example: [123, 234] },
		names: { type: ["array", "null"], examples: [["a", "b"]] },
		archived: { type: "boolean", example: true },
		objects: { type: "array", example: [{ a: 1 }] },
		noExample: { type: "array" },
	};

	// WHEN
	const api = rewriteSpecDocument(bodyDoc(properties));

	// THEN
	const body = (path: string, type: string) =>
		api.paths[path].post.requestBody.content[type].schema;
	t.deepEqual(
		body("/form", "application/x-www-form-urlencoded"),
		{
			type: "object",
			required: ["ids"],
			properties: {
				...properties,
				ids: {
					type: "array",
					description: "The IDs.",
					example: "123,234",
				},
				names: { type: ["array", "null"], example: "a,b" },
			},
		},
		"the form's own copy, with lists of plain values as text",
	);
	t.deepEqual(
		body("/json", "application/json"),
		{ $ref: "#/components/schemas/Input" },
		"a JSON body keeps the shared schema",
	);
	t.deepEqual(api.components.schemas.Input.properties, properties);
});

test("formArrays:unchanged", (t) => {
	for (const properties of [
		{ name: { type: "string", example: "a" } },
		undefined as unknown as Json,
	]) {
		const doc = bodyDoc(properties);
		const expected = structuredClone(doc);
		t.deepEqual(rewriteSpecDocument(doc), expected);
	}
	const noSchema = bodyDoc({});
	delete noSchema.components;
	t.deepEqual(
		rewriteSpecDocument(structuredClone(noSchema)),
		noSchema,
		"a reference to nothing",
	);
});

test("formExamples", (t) => {
	// GIVEN
	const form = "application/x-www-form-urlencoded";
	const properties = {
		state: { type: "string" },
		nodeIds: { type: "string", example: "5,6" },
	};
	const doc = bodyDoc(properties);
	const value = {
		state: "Declined",
		nodeId: 123,
		nodeIds: [123, 234],
		all: false,
		meta: { a: 1 },
		none: null,
	};
	const formMedia = doc.paths["/form"].post.requestBody.content[form];
	formMedia.examples = {
		one: { summary: "One", value: structuredClone(value) },
		text: { value: "state=Declined" },
		external: { externalValue: "https://example.com/form" },
	};
	const jsonMedia =
		doc.paths["/json"].post.requestBody.content["application/json"];
	jsonMedia.examples = { one: { value: structuredClone(value) } };
	doc.paths["/single"] = {
		post: { requestBody: { content: { [form]: { example: { a: "b" } } } } },
	};

	// WHEN
	const api = rewriteSpecDocument(doc);

	// THEN
	const media = (path: string, type: string) =>
		api.paths[path].post.requestBody.content[type];
	t.deepEqual(
		media("/form", form).examples,
		{
			one: {
				summary: "One",
				value: [
					{ name: "state", value: "Declined", isDisabled: false },
					{ name: "nodeId", value: 123, isDisabled: false },
					{ name: "nodeIds", value: "123,234", isDisabled: false },
					{ name: "all", value: false, isDisabled: false },
					{ name: "meta", value: '{"a":1}', isDisabled: false },
					{ name: "none", value: null, isDisabled: false },
				],
			},
			text: { value: "state=Declined" },
			external: { externalValue: "https://example.com/form" },
		},
		"every field of the example is sent, and no other",
	);
	t.deepEqual(media("/single", form).example, [
		{ name: "a", value: "b", isDisabled: false },
	]);
	t.deepEqual(
		media("/json", "application/json").examples,
		{ one: { value } },
		"a JSON body's example is unchanged",
	);
});

test("formExamples:fieldExamplesOnly", (t) => {
	// GIVEN a form with examples of its fields, but none of the whole form
	const doc = bodyDoc({
		nodeId: { type: "integer", example: 123 },
		localStartDate: { type: "string" },
	});
	const expected = structuredClone(doc);

	// THEN
	t.deepEqual(
		rewriteSpecDocument(doc),
		expected,
		"no field is made to be sent",
	);
});

test("inPageLinks", (t) => {
	// GIVEN
	const doc = () => {
		const api = testDoc();
		api.info.description = "See [paths](#description/access-paths).";
		api.components.schemas.Thing.properties = {
			date: {
				description:
					"Can be [renewed](#tag/node/POST/renew/{nodeId}) or [read](https://example.com/a#b).",
			},
		};
		return api;
	};
	const descriptions = (api: Json) => [
		api.info.description.split("\n")[0],
		api.components.schemas.Thing.properties.date.description,
	];

	// THEN
	t.deepEqual(
		descriptions(rewriteSpecDocument(doc(), { slug: "solaruser" })),
		[
			"See [paths](#solaruser/description/access-paths).",
			"Can be [renewed](#solaruser/tag/node/POST/renew/{nodeId}) or [read](https://example.com/a#b).",
		],
		"in-page links name the document",
	);
	t.deepEqual(
		descriptions(rewriteSpecDocument(doc())),
		descriptions(doc()),
		"unchanged with one document",
	);
});

test("rewriteSpec:json", async (t) => {
	// GIVEN
	const res = new Response(JSON.stringify(testDoc()), {
		headers: { "Content-Type": "application/json;charset=UTF-8" },
	});

	// WHEN
	const result = await rewriteSpec(res, { guide: "## Using" });

	// THEN
	t.is(result.headers.get("Content-Type"), "application/json");
	const api = await result.json();
	t.is(api.components.securitySchemes, undefined);
	t.true(api.info.description.endsWith("## Using"));
});

test("rewriteSpec:openApiJsonMediaType", async (t) => {
	const res = new Response(JSON.stringify(testDoc()), {
		headers: { "Content-Type": "application/vnd.oai.openapi+json" },
	});
	const api = await (await rewriteSpec(res)).json();
	t.is(api.components.securitySchemes, undefined);
});

test("rewriteSpec:yamlUnchanged", async (t) => {
	const res = new Response("openapi: 3.1.0\n", {
		headers: { "Content-Type": "application/yaml" },
	});
	t.is(await rewriteSpec(res), res);
});

test("rewriteSpec:errorUnchanged", async (t) => {
	const res = new Response("{}", {
		status: 404,
		headers: { "Content-Type": "application/json" },
	});
	t.is(await rewriteSpec(res), res);
});

test("rewriteSpec:notParsed", async (t) => {
	for (const text of ["{not json", "[1,2]", "null"]) {
		const res = new Response(text, {
			headers: { "Content-Type": "application/json" },
		});
		const result = await rewriteSpec(res);
		t.is(await result.text(), text, text);
		t.is(result.status, 200);
	}
});
