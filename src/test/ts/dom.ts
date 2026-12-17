/**
 * A browser-like DOM for tests, from the site's own `index.html` (its scripts are not run).
 *
 * Import this module before any module that reads DOM globals when it loads, such as Vue.
 */
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

export const dom = new JSDOM(readFileSync("src/main/index.html", "utf8"), {
	url: "http://localhost:8091/",
	pretendToBeVisual: true,
});

const GLOBALS = [
	"window",
	"document",
	"Node",
	"Element",
	"HTMLElement",
	"SVGElement",
	"HTMLFormElement",
	"HTMLInputElement",
	"HTMLSelectElement",
	"HTMLButtonElement",
	"Event",
	"SubmitEvent",
	"MutationObserver",
	"requestAnimationFrame",
	"cancelAnimationFrame",
	"getComputedStyle",
	"localStorage",
	"sessionStorage",
];

const win = dom.window as unknown as Record<string, unknown>;
for (const name of GLOBALS) {
	Object.defineProperty(globalThis, name, {
		value: win[name],
		configurable: true,
		writable: true,
	});
}

/**
 * Restore the page body to the one `index.html` starts with.
 */
export function resetBody(): void {
	const fresh = new JSDOM(readFileSync("src/main/index.html", "utf8"));
	dom.window.document.body.innerHTML = fresh.window.document.body.innerHTML;
}

/**
 * Wait for the DOM's pending mutation observers and animation frames to run.
 */
export function settle(): Promise<void> {
	return new Promise((resolve) =>
		dom.window.requestAnimationFrame(() => setTimeout(resolve, 0)),
	);
}
