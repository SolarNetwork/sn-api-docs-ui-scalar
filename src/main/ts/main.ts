import { createApiReference } from "@scalar/api-reference";
import "@scalar/api-reference/style.css";
import "../css/app.css";
import solarNetworkTheme from "../css/scalar-theme.css?raw";
import sunArt from "../img/sun.ascii?raw";
import guide from "../guide.md?raw";
import { setAsciiArt } from "./asciiArt.js";
import { loadConfig } from "./config.js";
import { setupCredentialsPanel } from "./credentials.js";
import { documentHash, slugOf } from "./documents.js";
import { hideCookieParts } from "./hideCookies.js";
import { createBeforeRequestSigner, SiteSignatures } from "./requestSigner.js";
import { createSignedRequestPlugin } from "./signedRequestPlugin.js";
import { createSigningFetch } from "./signingFetch.js";

/** The configuration URL: `config.dev.json` when run by the Vite dev server. */
const CONFIG_URL =
	import.meta.env.VITE_CONFIG_URL ||
	(import.meta.env.DEV ? "config.dev.json" : "config.json");

/**
 * Show an error in place of the API reference.
 *
 * @param msg - the message
 */
function showError(msg: string) {
	const el = document.createElement("p");
	el.className = "sn-error";
	el.textContent = msg;
	document.querySelector("#app")!.replaceChildren(el);
}

async function start() {
	document.querySelector(".sn-version")!.textContent = APP_VERSION;
	const credentials = setupCredentialsPanel(
		document.querySelector<HTMLFormElement>("form.sn-creds")!,
	);
	const config = await loadConfig(CONFIG_URL);
	const signatures = new SiteSignatures();

	const slugs = config.specs.map((s) => slugOf(s.name));

	// keep links working whether one spec or several are configured
	const hash = documentHash(window.location.hash, slugs);
	if (hash !== undefined) {
		const url = new URL(window.location.href);
		url.hash = hash;
		window.history.replaceState(null, "", url.href);
	}

	hideCookieParts(document.querySelector<HTMLElement>("#app")!);
	// the logo's sun "o" in place of Scalar's computer, in the empty response area
	setAsciiArt(sunArt);
	createApiReference("#app", {
		sources: config.specs.map((s, i) => ({
			title: s.name,
			slug: slugs[i],
			url: s.url,
		})),
		customFetch: createSigningFetch({
			specUrls: config.specs.map((s) => s.url),
			specRewrite: (url) => ({
				guide,
				// Scalar's links name the document only when there are several
				slug:
					slugs.length > 1
						? slugs[config.specs.findIndex((s) => s.url === url)]
						: undefined,
			}),
			signingOrigins: config.signingOrigins,
			credentials,
			signatures,
		}),
		// sign in Scalar's request builder, so the signature headers show with the response
		onBeforeRequest: createBeforeRequestSigner({
			signingOrigins: config.signingOrigins,
			credentials,
			signatures,
		}),
		// show each operation's last signed request as curl, above Scalar's code snippet
		plugins: [createSignedRequestPlugin(signatures)],
		authentication: { allowedSecuritySchemes: [] },
		persistAuth: false,
		persistSelectedClient: false,
		agent: { disabled: true },
		showDeveloperTools: "never",
		telemetry: false,
		hideClientButton: true,
		documentDownloadType: "direct",
		showBadgesInSidebar: true,
		defaultHttpClient: { targetKey: "shell", clientKey: "curl" },
		theme: "default",
		customCss: solarNetworkTheme,
		forceDarkModeState: "light",
		hideDarkModeToggle: true,
		metaData: { title: "SolarNetwork API Docs" },
	});
}

start().catch((e: unknown) => {
	console.error("Error starting the API Docs", e);
	showError(e instanceof Error ? e.message : String(e));
});
