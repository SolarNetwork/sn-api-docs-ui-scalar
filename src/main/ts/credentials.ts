import { SigningKeyMode, SigningMethod, TokenCredentials } from "./signing.js";

/** The signing choices the panel offers, by select option value. */
const SIGNING_CHOICES: Record<
	string,
	{ method: SigningMethod; keyMode: SigningKeyMode; label: string }
> = {
	snws2: { method: "SNWS2", keyMode: "derived", label: "SNWS2" },
	"rfc9421-derived": {
		method: "RFC9421",
		keyMode: "derived",
		label: "RFC 9421 (derived key)",
	},
	"rfc9421-secret": {
		method: "RFC9421",
		keyMode: "secret",
		label: "RFC 9421 (token secret)",
	},
};

/**
 * Set up the credentials panel.
 *
 * Authorize keeps the values in memory only; Logout forgets them. Nothing is written to browser
 * storage, so a reload forgets them too.
 *
 * @param form - the panel's form
 * @returns a function that gets the authorized credentials, or `undefined` if there are none
 */
export function setupCredentialsPanel(
	form: HTMLFormElement,
): () => TokenCredentials | undefined {
	let credentials: TokenCredentials | undefined = undefined;

	const tokenInput = form.querySelector<HTMLInputElement>(
		"input[name=tokenId]",
	)!;
	const secretInput =
		form.querySelector<HTMLInputElement>("input[name=secret]")!;
	const methodSelect = form.querySelector<HTMLSelectElement>(
		"select[name=method]",
	)!;
	const status = form.querySelector<HTMLElement>(".sn-creds-status")!;
	const editFields = form.querySelector<HTMLElement>(".sn-creds-edit")!;
	const authorizedFields = form.querySelector<HTMLElement>(
		".sn-creds-authorized",
	)!;

	for (const [value, choice] of Object.entries(SIGNING_CHOICES)) {
		const opt = document.createElement("option");
		opt.value = value;
		opt.textContent = choice.label;
		methodSelect.appendChild(opt);
	}

	const render = () => {
		editFields.hidden = !!credentials;
		authorizedFields.hidden = !credentials;
		if (credentials) {
			const choice = Object.values(SIGNING_CHOICES).find(
				(c) =>
					c.method === credentials!.method &&
					(c.method === "SNWS2" ||
						c.keyMode === credentials!.keyMode),
			);
			status.textContent = `${credentials.tokenId} · ${choice?.label ?? credentials.method}`;
		} else {
			status.textContent = "";
		}
	};

	form.addEventListener("submit", (event) => {
		event.preventDefault();
		if (credentials) {
			credentials = undefined;
		} else {
			const tokenId = tokenInput.value.trim();
			const secret = secretInput.value;
			if (!tokenId || !secret) {
				return;
			}
			const choice = SIGNING_CHOICES[methodSelect.value];
			credentials = Object.freeze({
				tokenId,
				secret,
				method: choice.method,
				keyMode: choice.keyMode,
			});
		}
		tokenInput.value = "";
		secretInput.value = "";
		render();
	});

	render();
	return () => credentials;
}
