/**
 * Quote a value for a POSIX shell, in single quotes.
 *
 * @param value - the value
 * @returns the quoted value
 */
export function shellQuote(value: string): string {
	return `'${value.replaceAll("'", `'\\''`)}'`;
}

/**
 * Make a `curl` command for a request.
 *
 * @param method - the HTTP method
 * @param url - the absolute request URL
 * @param headers - the request headers, all of which are included
 * @param body - the request body as text, if any
 * @returns the command, one option per line
 */
export function curlCommand(
	method: string,
	url: string,
	headers: Headers,
	body?: string,
): string {
	const lines = [`curl ${shellQuote(url)}`];
	const m = method.toUpperCase();
	if (m !== "GET") {
		lines.push(`  --request ${m}`);
	}
	headers.forEach((value, name) => {
		lines.push(`  --header ${shellQuote(`${name}: ${value}`)}`);
	});
	if (body) {
		lines.push(`  --data-raw ${shellQuote(body)}`);
	}
	return lines.join(" \\\n");
}
