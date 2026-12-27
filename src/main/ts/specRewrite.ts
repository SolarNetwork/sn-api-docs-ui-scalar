/**
 * The badge for operations that take a token but also work without one.
 *
 * Operations that need a token get no badge: in SolarUser almost all do, so a badge on each
 * would say nothing.
 */
export const TOKEN_OPTIONAL_BADGE = Object.freeze({
	name: "Token optional",
	color: "#6b6b6b",
});

/** The HTTP methods an OpenAPI path item can hold. */
const HTTP_METHODS = [
	"get",
	"put",
	"post",
	"delete",
	"options",
	"head",
	"patch",
	"trace",
];

/** The name of the example the rewrite adds to parameters. */
export const DISABLED_EXAMPLE_NAME = "example";

/** The content type of form bodies whose examples the rewrite changes. */
const FORM_CONTENT_TYPE = "application/x-www-form-urlencoded";

/** The start of a reference to one of a document's own schemas. */
const SCHEMA_REF_PREFIX = "#/components/schemas/";

type Json = Record<string, any>;

/** The options for {@link rewriteSpecDocument} and {@link rewriteSpec}. */
export interface SpecRewriteOptions {
	/** Markdown to add at the end of the document description, such as how to use the site. */
	readonly guide?: string;

	/**
	 * The document's slug, when the site shows several documents. Scalar's links then start with
	 * it, so it is added to the in-page links of the document's descriptions.
	 */
	readonly slug?: string;
}

/**
 * Get the badge for an operation's security requirements.
 *
 * Only an operation that both takes a token and works without one, as each `/pub/` and `/sec/`
 * pair does, gets a badge.
 *
 * @param security - the operation's security requirements
 * @returns the badge, or `undefined` for none
 */
function securityBadge(security: unknown): Json | undefined {
	if (!Array.isArray(security) || security.length < 1) {
		return undefined;
	}
	const isEmpty = (r: unknown) =>
		!r || typeof r !== "object" || Object.keys(r).length < 1;
	const optional = security.some(isEmpty);
	const required = security.some((r) => !isEmpty(r));
	if (!required || !optional) {
		return undefined;
	}
	return { ...TOKEN_OPTIONAL_BADGE };
}

/**
 * Get a parameter's authored value: one written in the spec, not generated from its schema.
 *
 * @param param - the parameter
 * @returns the value, or `undefined` if it has none
 */
function authoredValue(param: Json): unknown {
	if (param.examples && typeof param.examples === "object") {
		const first = Object.values(param.examples)[0] as Json | undefined;
		if (first && first.value !== undefined) {
			return first.value;
		}
	}
	if (param.example !== undefined) {
		return param.example;
	}
	const schema = param.schema as Json | undefined;
	if (schema) {
		if (Array.isArray(schema.examples) && schema.examples.length) {
			return schema.examples[0];
		}
		if (schema.example !== undefined) {
			return schema.example;
		}
		if (schema.default !== undefined) {
			return schema.default;
		}
	}
	return undefined;
}

/**
 * Keep an optional query parameter's authored value from being sent until the user ticks it.
 *
 * Scalar fills in and sends an authored value; an example marked `x-disabled` is filled in but
 * not sent.
 *
 * @param param - the parameter to change
 */
function disableAuthoredExample(param: Json): void {
	if (!param || param.in !== "query" || param.required) {
		return;
	}
	const value = authoredValue(param);
	if (value === undefined) {
		return;
	}
	delete param.example;
	param.examples = {
		[DISABLED_EXAMPLE_NAME]: { value, "x-disabled": true },
	};
}

/**
 * Get a list as SolarNetwork accepts it in a form field, comma-delimited.
 *
 * @param value - the value
 * @returns the delimited list, or `undefined` if the value is not a list of plain values
 */
function delimitedList(value: unknown): string | undefined {
	return Array.isArray(value) &&
		!value.some((v) => v !== null && typeof v === "object")
		? value.join(",")
		: undefined;
}

/**
 * Write the example of a form body's array fields as a comma-delimited list.
 *
 * Scalar fills in and sends a form's array example as JSON text, `[123,234]`, which SolarNetwork
 * does not accept as a list; `123,234` it does. The form gets its own copy of a referenced
 * schema, so that a JSON body with the same schema keeps its array.
 *
 * @param api - the document
 * @param body - the request body to change, if any
 */
function delimitFormArrayExamples(api: Json, body: Json | undefined): void {
	const media = body?.content?.[FORM_CONTENT_TYPE] as Json | undefined;
	const ref = media?.schema?.$ref;
	const schema: Json | undefined =
		typeof ref === "string" && ref.startsWith(SCHEMA_REF_PREFIX)
			? api.components?.schemas?.[ref.slice(SCHEMA_REF_PREFIX.length)]
			: media?.schema;
	if (!media || !schema?.properties) {
		return;
	}
	const changed: Json = {};
	for (const [name, prop] of Object.entries(schema.properties as Json)) {
		if (!prop || ![prop.type].flat().includes("array")) {
			continue;
		}
		const list = delimitedList(authoredValue({ schema: prop }));
		if (list !== undefined) {
			changed[name] = { ...prop, example: list };
			delete changed[name].examples;
		}
	}
	if (Object.keys(changed).length) {
		media.schema = {
			...schema,
			properties: { ...schema.properties, ...changed },
		};
	}
}

/**
 * Get a form example as a list of form rows, each one ticked.
 *
 * @param value - the example's value
 * @returns the rows, or the value unchanged if it is not a set of fields
 */
function tickedFormRows(value: unknown): unknown {
	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return value;
	}
	return Object.entries(value).map(([name, v]) => ({
		name,
		value:
			delimitedList(v) ??
			(v !== null && typeof v === "object" ? JSON.stringify(v) : v),
		isDisabled: false,
	}));
}

/**
 * Make a form body's request example be sent in full.
 *
 * Scalar fills in each field of a form example, but ticks, and so sends, only the required ones.
 * It sends an example written as rows, as it keeps an edited form, by each row's own tick.
 *
 * Only an example of the whole form is changed. A form without one is filled in from the examples
 * of its fields, which need not make one complete request, so those stay unticked.
 *
 * @param body - the request body to change, if any
 */
function tickFormExamples(body: Json | undefined): void {
	const media = body?.content?.[FORM_CONTENT_TYPE] as Json | undefined;
	if (!media) {
		return;
	}
	if (media.example !== undefined) {
		media.example = tickedFormRows(media.example);
	}
	for (const example of Object.values((media.examples ?? {}) as Json)) {
		if (example?.value !== undefined) {
			example.value = tickedFormRows(example.value);
		}
	}
}

/**
 * Add the document's slug to the in-page links of its descriptions.
 *
 * A description links to another operation as Scalar does with one document,
 * `[renew](#tag/node/POST/nodes/cert/renew/{nodeId})`, which goes nowhere when there are several.
 *
 * @param node - the part of the document to change, with everything in it
 * @param slug - the document's slug
 */
function prefixInPageLinks(node: unknown, slug: string): void {
	if (!node || typeof node !== "object") {
		return;
	}
	for (const [key, value] of Object.entries(node)) {
		if (key === "description" && typeof value === "string") {
			(node as Json)[key] = value.replaceAll("](#", `](#${slug}/`);
		} else {
			prefixInPageLinks(value, slug);
		}
	}
}

/**
 * Change a parsed OpenAPI document for the site.
 *
 * - Operations whose token is optional get a "Token optional" badge. Every security
 *   requirement and scheme is removed, and the schemes' descriptions move to the document
 *   description.
 * - Authored values of optional query parameters are filled in but not sent.
 * - Array examples in form bodies are written as comma-delimited lists.
 * - The fields of a form body's request examples are all sent.
 * - The guide, if given, is added at the end of the document description.
 * - The document's slug, if given, is added to the in-page links of descriptions.
 *
 * @param api - the document, which is changed
 * @param options - the options
 * @returns the document
 */
export function rewriteSpecDocument(
	api: Json,
	options: SpecRewriteOptions = {},
): Json {
	const docSecurity = api.security;
	for (const item of Object.values((api.paths ?? {}) as Json)) {
		if (!item || typeof item !== "object") {
			continue;
		}
		for (const p of item.parameters ?? []) {
			disableAuthoredExample(p);
		}
		for (const method of HTTP_METHODS) {
			const op = item[method] as Json | undefined;
			if (!op || typeof op !== "object") {
				continue;
			}
			const badge = securityBadge(op.security ?? docSecurity);
			if (badge) {
				op["x-badges"] = [...(op["x-badges"] ?? []), badge];
			}
			delete op.security;
			for (const p of op.parameters ?? []) {
				disableAuthoredExample(p);
			}
			delimitFormArrayExamples(api, op.requestBody);
			tickFormExamples(op.requestBody);
		}
	}
	delete api.security;

	const additions: string[] = [];
	const schemes = api.components?.securitySchemes as Json | undefined;
	if (schemes) {
		const descriptions = Object.values(schemes)
			.map((s: Json) => s?.description)
			.filter((d): d is string => typeof d === "string" && !!d);
		if (descriptions.length) {
			additions.push("## Authentication", ...descriptions);
		}
		delete api.components.securitySchemes;
	}
	const guide = options.guide?.trim();
	if (guide) {
		additions.push(guide);
	}
	if (additions.length) {
		api.info ??= {};
		api.info.description = [api.info.description, ...additions]
			.filter((d) => typeof d === "string" && !!d)
			.join("\n\n");
	}
	if (options.slug) {
		prefixInPageLinks(api, options.slug);
	}
	return api;
}

/**
 * Change an OpenAPI document response for the site.
 *
 * A response that is not JSON, or does not parse, is returned unchanged.
 *
 * @param res - the spec download response
 * @param options - the options
 * @returns the response to give Scalar
 */
export async function rewriteSpec(
	res: Response,
	options: SpecRewriteOptions = {},
): Promise<Response> {
	const contentType = res.headers.get("Content-Type") ?? "";
	if (!res.ok || !/[/+]json\b/i.test(contentType)) {
		return res;
	}
	const text = await res.text();
	let api: unknown;
	try {
		api = JSON.parse(text);
	} catch {
		return new Response(text, {
			status: res.status,
			statusText: res.statusText,
			headers: { "Content-Type": contentType },
		});
	}
	if (!api || typeof api !== "object" || Array.isArray(api)) {
		return new Response(text, {
			status: res.status,
			statusText: res.statusText,
			headers: { "Content-Type": contentType },
		});
	}
	return new Response(
		JSON.stringify(rewriteSpecDocument(api as Json, options)),
		{
			status: res.status,
			statusText: res.statusText,
			headers: { "Content-Type": "application/json" },
		},
	);
}
