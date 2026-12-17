import { dom } from "./dom.js";

import test from "ava";
import { createApp, nextTick } from "vue";

import { SiteSignatures } from "../../main/ts/requestSigner.js";
import { createSignedRequestPlugin } from "../../main/ts/signedRequestPlugin.js";

const serial = test.serial;

const URL_SEC = "http://localhost:9082/solarquery/api/v1/sec/nodes";

/** The plugin's hook and component, with the signatures it trusts. */
function setup() {
	const signatures = new SiteSignatures();
	signatures.add("SNWS2 site-made");
	const plugin = createSignedRequestPlugin(signatures)();
	const client = plugin.apiClientPlugins[0];
	return {
		plugin,
		requestBuilt: client.hooks.requestBuilt,
		component: client.components.request.component,
	};
}

/**
 * Mount the section for an operation.
 *
 * @param component - the component
 * @param operation - the operation
 * @returns the element it is mounted in
 */
function mount(component: object, operation: object): HTMLElement {
	const el = dom.window.document.createElement("div");
	dom.window.document.body.replaceChildren(el);
	createApp(component, { operation }).mount(el);
	return el;
}

serial("plugin:shape", (t) => {
	const { plugin } = setup();
	t.is(plugin.name, "solarnetwork-signed-request");
	t.deepEqual(plugin.extensions, []);
});

serial("section:signedRequest", async (t) => {
	// GIVEN
	const { requestBuilt, component } = setup();
	const operation = { operationId: "nodes" };
	const el = mount(component, operation);
	t.is(el.textContent, "", "nothing before a request");

	// WHEN
	await requestBuilt({
		operation,
		request: new Request(URL_SEC, {
			headers: { authorization: "SNWS2 site-made", "x-sn-date": "then" },
		}),
	});
	await nextTick();

	// THEN
	t.is(
		el.querySelector(".sn-signed-request-title")?.textContent,
		"Signed request",
	);
	t.is(
		el.querySelector("code")?.textContent,
		[
			`curl '${URL_SEC}'`,
			"  --header 'authorization: SNWS2 site-made'",
			"  --header 'x-sn-date: then'",
		].join(" \\\n"),
	);
	t.regex(el.textContent!, /15 minutes/);
});

serial("section:body", async (t) => {
	const { requestBuilt, component } = setup();
	const operation = {};
	const el = mount(component, operation);
	await requestBuilt({
		operation,
		request: new Request(URL_SEC, {
			method: "POST",
			headers: {
				authorization: "SNWS2 site-made",
				"content-type": "application/json",
			},
			body: `{"a":1}`,
		}),
	});
	await nextTick();
	t.regex(el.querySelector("code")!.textContent!, /--request POST/);
	t.regex(el.querySelector("code")!.textContent!, /--data-raw '\{"a":1\}'$/);
});

serial("section:bodyWithoutBodyProperty", async (t) => {
	// Firefox's Request has no body property
	const { requestBuilt, component } = setup();
	const operation = {};
	const el = mount(component, operation);
	const request = new Request(URL_SEC, {
		method: "POST",
		headers: {
			authorization: "SNWS2 site-made",
			"content-type": "application/json",
		},
		body: `{"a":1}`,
	});
	Object.defineProperty(request, "body", { value: undefined });
	await requestBuilt({ operation, request });
	await nextTick();
	t.regex(el.querySelector("code")!.textContent!, /--data-raw '\{"a":1\}'$/);
});

serial("section:otherOperation", async (t) => {
	const { requestBuilt, component } = setup();
	const el = mount(component, { operationId: "shown" });
	await requestBuilt({
		operation: { operationId: "other" },
		request: new Request(URL_SEC, {
			headers: { authorization: "SNWS2 site-made" },
		}),
	});
	await nextTick();
	t.is(el.textContent, "", "only the operation's own request");
});

serial("section:unsignedForgets", async (t) => {
	// GIVEN a signed request shown
	const { requestBuilt, component } = setup();
	const operation = {};
	const el = mount(component, operation);
	await requestBuilt({
		operation,
		request: new Request(URL_SEC, {
			headers: { authorization: "SNWS2 site-made" },
		}),
	});
	await nextTick();
	t.truthy(el.querySelector(".sn-signed-request"));

	// WHEN an unsigned one follows, or one with a signature the site did not make
	const cases: Record<string, string>[] = [
		{},
		{ authorization: "SNWS2 typed" },
	];
	for (const headers of cases) {
		await requestBuilt({
			operation,
			request: new Request(URL_SEC, { headers }),
		});
		await nextTick();

		// THEN
		t.is(el.textContent, "", JSON.stringify(headers));
	}
});

serial("section:copy", async (t) => {
	// GIVEN
	let copied: string | undefined;
	Object.defineProperty(globalThis.navigator, "clipboard", {
		value: { writeText: async (text: string) => void (copied = text) },
		configurable: true,
	});
	const { requestBuilt, component } = setup();
	const operation = {};
	const el = mount(component, operation);
	await requestBuilt({
		operation,
		request: new Request(URL_SEC, {
			headers: { authorization: "SNWS2 site-made" },
		}),
	});
	await nextTick();
	const button = el.querySelector("button")!;

	// WHEN
	button.click();
	await new Promise((resolve) => setTimeout(resolve, 0));
	await nextTick();

	// THEN
	t.is(copied, el.querySelector("code")!.textContent);
	t.is(button.textContent, "Copied");
});
