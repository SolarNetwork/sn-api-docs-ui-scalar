import { dom, settle } from "./dom.js";

import test from "ava";

import {
	HIDDEN_ATTRIBUTE,
	hideCookieParts,
	markCookieParts,
} from "../../main/ts/hideCookies.js";

const serial = test.serial;

/**
 * Create markup shaped like Scalar's request client: sections under `.request-section-content`
 * headed by an `h3`, and a filter of `role="tab"` buttons.
 *
 * @returns the root element
 */
function client(): HTMLElement {
	const root = dom.window.document.createElement("div");
	root.innerHTML = `
		<div role="tablist">
			<button role="tab">All</button>
			<button role="tab"> Cookies </button>
			<button role="tab">Headers</button>
		</div>
		<div class="request-section-content">
			<div id="cookies"><section><button><h3>Cookies</h3></button></section></div>
			<div id="headers"><section><button><h3>Headers</h3></button></section></div>
			<div id="other"><h3>Cookies</h3></div>
		</div>
		<h3 id="loose">Cookies</h3>`;
	dom.window.document.body.replaceChildren(root);
	return root;
}

/** The IDs or labels of the marked elements. */
function marked(root: HTMLElement): string[] {
	return [...root.querySelectorAll(`[${HIDDEN_ATTRIBUTE}]`)].map(
		(e) => e.id || e.textContent!.trim(),
	);
}

serial("mark", (t) => {
	const root = client();
	markCookieParts(root);
	t.deepEqual(marked(root), ["Cookies", "cookies", "other"]);
	t.is(
		root.querySelector("#loose")!.hasAttribute(HIDDEN_ATTRIBUTE),
		false,
		"a heading outside the request sections is left alone",
	);
});

serial("mark:again", (t) => {
	const root = client();
	markCookieParts(root);
	markCookieParts(root);
	t.deepEqual(marked(root), ["Cookies", "cookies", "other"]);
});

serial("watch", async (t) => {
	// GIVEN
	const root = dom.window.document.createElement("div");
	dom.window.document.body.replaceChildren(root);
	const stop = hideCookieParts(root);

	// WHEN Scalar renders its client later
	root.innerHTML = `<div class="request-section-content">
		<div id="cookies"><h3>Cookies</h3></div></div>`;
	await settle();

	// THEN
	t.deepEqual(marked(root), ["cookies"]);

	// AND WHEN stopped, nothing more is marked
	stop();
	root.insertAdjacentHTML("beforeend", `<button role="tab">Cookies</button>`);
	await settle();
	t.deepEqual(marked(root), ["cookies"]);
});
