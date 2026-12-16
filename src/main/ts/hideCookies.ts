/** The attribute that marks an element of Scalar's client for hiding; `app.css` hides it. */
export const HIDDEN_ATTRIBUTE = "data-sn-hidden";

/** The label Scalar gives its cookie sections and filter tabs. */
const COOKIES_LABEL = "Cookies";

/**
 * Mark the cookie parts of Scalar's request client for hiding.
 *
 * SolarNetwork's APIs use no cookies, and Scalar has no option to hide them. Its request
 * "Cookies" section and its "Cookies" filter tabs have no class of their own, so they are found
 * by their label: a request section whose heading is "Cookies", and a tab labelled "Cookies".
 * The response's cookie section has its own class, which `app.css` hides directly.
 *
 * If Scalar changes this markup, nothing is marked and the cookie parts simply show again.
 *
 * @param root - the element to search
 */
export function markCookieParts(root: ParentNode): void {
	for (const heading of root.querySelectorAll("h3")) {
		if (heading.textContent?.trim() !== COOKIES_LABEL) {
			continue;
		}
		const section = heading.closest(".request-section-content > *");
		section?.setAttribute(HIDDEN_ATTRIBUTE, "");
	}
	for (const tab of root.querySelectorAll('[role="tab"]')) {
		if (tab.textContent?.trim() === COOKIES_LABEL) {
			tab.setAttribute(HIDDEN_ATTRIBUTE, "");
		}
	}
}

/**
 * Keep the cookie parts of Scalar's client hidden as Scalar renders it.
 *
 * A data attribute is used because Vue leaves attributes it does not manage alone, while it
 * rewrites `class` and the `display` style.
 *
 * @param root - the element Scalar renders into
 * @returns a function that stops watching
 */
export function hideCookieParts(root: HTMLElement): () => void {
	let scheduled = false;
	const observer = new MutationObserver(() => {
		if (scheduled) {
			return;
		}
		scheduled = true;
		requestAnimationFrame(() => {
			scheduled = false;
			markCookieParts(root);
		});
	});
	observer.observe(root, { childList: true, subtree: true });
	markCookieParts(root);
	return () => observer.disconnect();
}
