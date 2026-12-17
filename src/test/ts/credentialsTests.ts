import { dom, resetBody } from "./dom.js";

import test from "ava";

import { setupCredentialsPanel } from "../../main/ts/credentials.js";

// the panel tests share one DOM, so they run one at a time
const serial = test.serial;

/** The panel's elements, from the site's `index.html`. */
function panel() {
	resetBody();
	const doc = dom.window.document;
	const form = doc.querySelector<HTMLFormElement>("form.sn-creds")!;
	const credentials = setupCredentialsPanel(form);
	const buttons = form.querySelectorAll<HTMLButtonElement>("button");
	return {
		doc,
		form,
		credentials,
		tokenInput: form.querySelector<HTMLInputElement>(
			"input[name=tokenId]",
		)!,
		secretInput:
			form.querySelector<HTMLInputElement>("input[name=secret]")!,
		method: form.querySelector<HTMLSelectElement>("select[name=method]")!,
		authorize: buttons[0],
		logout: buttons[1],
		edit: form.querySelector<HTMLElement>(".sn-creds-edit")!,
		authorized: form.querySelector<HTMLElement>(".sn-creds-authorized")!,
		status: form.querySelector<HTMLElement>(".sn-creds-status")!,
	};
}

serial("initial", (t) => {
	const p = panel();
	t.is(p.credentials(), undefined);
	t.false(p.edit.hidden);
	t.true(p.authorized.hidden);
	t.deepEqual(
		[...p.method.options].map((o) => [o.value, o.text]),
		[
			["snws2", "SNWS2"],
			["rfc9421-derived", "RFC 9421 (derived key)"],
			["rfc9421-secret", "RFC 9421 (token secret)"],
		],
	);
	t.is(p.method.value, "snws2", "SNWS2 by default");
	t.is(p.authorize.textContent, "Authorize");
	t.is(p.logout.textContent, "Logout");
});

serial("authorize", (t) => {
	// GIVEN
	const p = panel();
	p.tokenInput.value = "  my-token ";
	p.secretInput.value = "my-secret";

	// WHEN
	p.form.requestSubmit(p.authorize);

	// THEN
	t.deepEqual(p.credentials(), {
		tokenId: "my-token",
		secret: "my-secret",
		method: "SNWS2",
		keyMode: "derived",
	});
	t.true(Object.isFrozen(p.credentials()));
	t.true(p.edit.hidden);
	t.false(p.authorized.hidden);
	t.is(p.status.textContent, "my-token · SNWS2");
	t.is(p.tokenInput.value, "", "fields cleared");
	t.is(p.secretInput.value, "", "secret not left in the page");
	t.false(p.doc.body.innerHTML.includes("my-secret"), "secret never shown");
	t.is(p.doc.activeElement, p.logout, "focus on Logout");
});

serial("authorize:methods", (t) => {
	const cases: [string, string, string, string][] = [
		["rfc9421-derived", "RFC9421", "derived", "RFC 9421 (derived key)"],
		["rfc9421-secret", "RFC9421", "secret", "RFC 9421 (token secret)"],
	];
	for (const [value, method, keyMode, label] of cases) {
		const p = panel();
		p.tokenInput.value = "tok";
		p.secretInput.value = "sec";
		p.method.value = value;
		p.form.requestSubmit(p.authorize);
		t.like(p.credentials(), { method, keyMode }, value);
		t.is(p.status.textContent, `tok · ${label}`);
	}
});

serial("authorize:fieldsRequired", (t) => {
	const cases: [string, string][] = [
		["", "sec"],
		["tok", ""],
		["   ", "sec"],
	];
	for (const [token, secret] of cases) {
		const p = panel();
		p.tokenInput.value = token;
		p.secretInput.value = secret;
		p.form.requestSubmit(p.authorize);
		t.is(p.credentials(), undefined, JSON.stringify([token, secret]));
		t.false(p.edit.hidden);
	}
});

serial("logout", (t) => {
	// GIVEN
	const p = panel();
	p.tokenInput.value = "tok";
	p.secretInput.value = "sec";
	p.form.requestSubmit(p.authorize);

	// WHEN
	p.form.requestSubmit(p.logout);

	// THEN
	t.is(p.credentials(), undefined, "credentials forgotten");
	t.false(p.edit.hidden);
	t.true(p.authorized.hidden);
	t.is(p.status.textContent, "");
	t.is(p.doc.activeElement, p.tokenInput, "focus on the token ID");
});

serial("noStorage", (t) => {
	const p = panel();
	p.tokenInput.value = "tok";
	p.secretInput.value = "sec";
	p.form.requestSubmit(p.authorize);
	p.form.requestSubmit(p.logout);
	t.is(dom.window.localStorage.length, 0);
	t.is(dom.window.sessionStorage.length, 0);
	t.is(p.doc.cookie, "");
});
