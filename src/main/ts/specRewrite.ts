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

type Json = Record<string, any>;

/** The options for {@link rewriteSpecDocument} and {@link rewriteSpec}. */
export interface SpecRewriteOptions {
	/** Markdown to add at the end of the document description, such as how to use the site. */
	readonly guide?: string;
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
 * Change a parsed OpenAPI document for the site.
 *
 * - Operations whose token is optional get a "Token optional" badge. Every security
 *   requirement and scheme is removed, and the schemes' descriptions move to the document
 *   description.
 * - Authored values of optional query parameters are filled in but not sent.
 * - The guide, if given, is added at the end of the document description.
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
