import { defineComponent, h, PropType, ref, shallowReactive, toRaw } from "vue";
import { curlCommand } from "./curl.js";
import { SiteSignatures } from "./requestSigner.js";

/** How long SolarNetwork accepts a signature after its date, in minutes. */
export const SIGNATURE_LIFETIME_MINUTES = 15;

/** The last signed request of an operation. */
export interface SignedRequest {
	/** The request as a `curl` command. */
	readonly curl: string;

	/** When it was signed. */
	readonly date: Date;
}

/** The argument of the Scalar client's `requestBuilt` hook, as far as this plugin uses it. */
interface RequestBuiltInput {
	readonly request: Request;
	readonly operation: object;
}

/**
 * Format a time of day for the section's note.
 *
 * @param date - the date
 * @returns the local time, such as `14:03:27`
 */
function timeOf(date: Date): string {
	return date.toLocaleTimeString(undefined, { hour12: false });
}

/**
 * Create the "Signed request" section: a Vue component for the Scalar client's request area
 * that shows the last signed request of the operation as a `curl` command, with a copy button.
 *
 * @param signed - the last signed request of each operation
 * @returns the component
 */
function signedRequestSection(signed: Map<object, SignedRequest>) {
	return defineComponent({
		name: "SolarNetworkSignedRequest",
		props: {
			operation: { type: Object as PropType<object>, required: false },
		},
		setup(props) {
			const copied = ref(false);
			return () => {
				const info = props.operation
					? signed.get(toRaw(props.operation))
					: undefined;
				if (!info) {
					return null;
				}
				const copy = async () => {
					await navigator.clipboard.writeText(info.curl);
					copied.value = true;
					setTimeout(() => (copied.value = false), 1500);
				};
				return h("section", { class: "sn-signed-request" }, [
					h("div", { class: "sn-signed-request-head" }, [
						h(
							"span",
							{ class: "sn-signed-request-title" },
							"Signed request",
						),
						h(
							"button",
							{ type: "button", onClick: copy },
							copied.value ? "Copied" : "Copy",
						),
					]),
					h(
						"p",
						{ class: "sn-signed-request-note" },
						`The last request sent, as curl with its signature, made at ${timeOf(info.date)}. ` +
							`SolarNetwork accepts a signature for ${SIGNATURE_LIFETIME_MINUTES} minutes; ` +
							"send again for a fresh one.",
					),
					h("pre", { class: "sn-signed-request-code" }, [
						h("code", info.curl),
					]),
				]);
			};
		},
	});
}

/**
 * Create the Scalar plugin that shows each operation's last signed request as a `curl` command,
 * above Scalar's own code snippet in the request client.
 *
 * Scalar's snippet is made from the form before a request is signed, so it cannot show the
 * signature; this section shows the request as it was sent.
 *
 * @param signatures - the signatures the site made, to tell signed requests from others
 * @returns the plugin, for Scalar's `plugins` option
 */
export function createSignedRequestPlugin(signatures: SiteSignatures) {
	const signed = shallowReactive(new Map<object, SignedRequest>());
	const clientPlugin = {
		hooks: {
			requestBuilt: async ({ request, operation }: RequestBuiltInput) => {
				const key = toRaw(operation);
				if (!signatures.signed(request.headers)) {
					signed.delete(key);
					return;
				}
				// read the body rather than test request.body, which Firefox's Request lacks
				const body =
					request.method === "GET" || request.method === "HEAD"
						? undefined
						: (await request.clone().text()) || undefined;
				signed.set(key, {
					curl: curlCommand(
						request.method,
						request.url,
						request.headers,
						body,
					),
					date: new Date(),
				});
			},
		},
		components: {
			request: { component: signedRequestSection(signed) },
		},
	};
	return () => ({
		name: "solarnetwork-signed-request",
		extensions: [],
		apiClientPlugins: [clientPlugin],
	});
}
