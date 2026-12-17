/** An OpenAPI spec the site can show. */
export interface SpecConfig {
	/** The name shown in the spec selector, and used by the `spec` query parameter. */
	readonly name: string;

	/** The absolute URL of the spec. */
	readonly url: string;
}

/** The site configuration. */
export interface SiteConfig {
	/** The specs, the first being the default. */
	readonly specs: readonly SpecConfig[];

	/** The origins that may receive signed requests. */
	readonly signingOrigins: readonly string[];
}

/**
 * Parse and validate the site configuration.
 *
 * Spec URLs are resolved against a base URL, and signing origins are normalized.
 *
 * @param data - the parsed configuration JSON
 * @param baseUrl - the URL to resolve relative spec URLs against
 * @returns the configuration
 * @throws Error if the configuration is not valid
 */
export function parseConfig(data: unknown, baseUrl: string): SiteConfig {
	const obj = data as Record<string, unknown> | null;
	if (!obj || typeof obj !== "object") {
		throw new Error("The configuration is not an object.");
	}
	if (!Array.isArray(obj.specs) || obj.specs.length < 1) {
		throw new Error("The configuration has no specs.");
	}
	const specs = obj.specs.map((s: unknown, i: number): SpecConfig => {
		const spec = s as Record<string, unknown> | null;
		if (
			!spec ||
			typeof spec.name !== "string" ||
			!spec.name ||
			typeof spec.url !== "string" ||
			!spec.url
		) {
			throw new Error(`Spec ${i + 1} needs a name and a URL.`);
		}
		return { name: spec.name, url: new URL(spec.url, baseUrl).href };
	});
	const origins = obj.signingOrigins ?? [];
	if (!Array.isArray(origins)) {
		throw new Error("The signing origins must be an array.");
	}
	const signingOrigins = origins.map((o: unknown) => {
		if (typeof o !== "string") {
			throw new Error("Each signing origin must be a string.");
		}
		const url = new URL(o);
		if (url.href !== url.origin + "/") {
			throw new Error(
				`The signing origin ${o} must be an origin, with no path.`,
			);
		}
		return url.origin;
	});
	return { specs, signingOrigins };
}

/**
 * Select a spec by name.
 *
 * @param config - the configuration
 * @param name - the spec name, compared without case, or `null` for the default
 * @returns the spec with the given name, or the first spec if none has that name
 */
export function selectSpec(
	config: SiteConfig,
	name: string | null,
): SpecConfig {
	if (name) {
		const lc = name.toLowerCase();
		const spec = config.specs.find((s) => s.name.toLowerCase() === lc);
		if (spec) {
			return spec;
		}
	}
	return config.specs[0];
}

/**
 * Load the site configuration.
 *
 * @param url - the configuration URL, resolved against the page URL
 * @returns the configuration
 */
export async function loadConfig(url: string): Promise<SiteConfig> {
	const configUrl = new URL(url, document.baseURI).href;
	const res = await fetch(configUrl, { cache: "no-cache" });
	if (!res.ok) {
		throw new Error(
			`Error loading the configuration ${configUrl}: ${res.status} ${res.statusText}`,
		);
	}
	return parseConfig(await res.json(), configUrl);
}
