/** The CSS custom property that holds the site's ASCII art for Scalar's empty response area. */
export const ASCII_ART_PROPERTY = "--sn-ascii-art";

/**
 * Make a CSS string from text, for a `content` value: line breaks become `\A`.
 *
 * @param text - the text
 * @returns the CSS string, in double quotes
 */
export function cssString(text: string): string {
	const escaped = text
		.replace(/\r\n?/g, "\n")
		.replace(/\n+$/, "")
		.replace(/\\/g, "\\\\")
		.replace(/"/g, '\\"')
		.replace(/\n/g, "\\A ");
	return `"${escaped}"`;
}

/**
 * Set the ASCII art Scalar's empty response area shows (see `scalar-theme.css`).
 *
 * @param art - the art, as lines of text
 * @param root - the element to set the property on
 */
export function setAsciiArt(
	art: string,
	root: HTMLElement = document.documentElement,
): void {
	root.style.setProperty(ASCII_ART_PROPERTY, cssString(art));
}
