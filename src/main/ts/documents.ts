/**
 * Get a URL-safe slug for a spec name: Scalar's document ID, used in its links.
 *
 * @param name - the spec name
 * @returns the slug
 */
export function slugOf(name: string): string {
	return name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}

/**
 * Adjust a link's hash to the number of specs configured.
 *
 * Scalar's links name the document only when there are several: `#tag/datum/GET/datum/list`
 * with one spec, `#solarquery/tag/datum/GET/datum/list` with more. A link made with one form does
 * not work with the other, so a link shared before a second spec is added would break. This
 * turns either form into the one Scalar expects: a link without a document gets the first spec's
 * slug, and with one spec a link's own slug is removed.
 *
 * @param hash - the location hash, with or without `#`
 * @param slugs - the slugs of the configured specs, the default first
 * @returns the hash to use, with `#` (or `""` for none), or `undefined` if it is fine as it is
 */
export function documentHash(
	hash: string,
	slugs: readonly string[],
): string | undefined {
	const id = hash.startsWith("#") ? hash.slice(1) : hash;
	if (!id || slugs.length < 1) {
		return undefined;
	}
	const first = id.split("/")[0];
	if (slugs.length > 1) {
		return slugs.includes(first) ? undefined : `#${slugs[0]}/${id}`;
	}
	if (first !== slugs[0]) {
		return undefined;
	}
	const rest = id.slice(first.length + 1);
	return rest ? `#${rest}` : "";
}
