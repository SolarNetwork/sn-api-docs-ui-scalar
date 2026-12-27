# SolarNetwork API Docs

This project is a static website that shows the OpenAPI specs of SolarNetwork's SolarQuery and
SolarUser APIs in [Scalar][scalar], and runs their operations with **Test Request**. Requests to
secured API paths are signed in the browser with a SolarNetwork security token, using either the
[SNWS2][snws2] scheme or [RFC 9421 HTTP message signatures][rfc9421].

# Use

Operations under a `/sec/` path need a SolarNetwork security token. Enter the token ID and secret
at the top of the page, pick a signing method, and click **Authorize**, before opening **Test
Request**: Scalar's request window covers the page while it is open.

| Signing method | Headers sent |
|:---------------|:-------------|
| SNWS2 | `Authorization` and `X-SN-Date`, plus `Digest` for a body other than a form |
| RFC 9421 | `Signature-Input` and `Signature`, plus `Content-Digest` for any body |

RFC 9421 signs with a key derived from the token secret, or with the secret itself.

- **Token optional** marks an operation available under both `/pub/` and `/sec/`. Choose between
  them with the `access` server variable, in the introduction or in the request window's address
  bar: `sec` signs the request, `pub` sends it without a signature.
- After a signed request, **Request Headers** (with the response) lists the signature headers, and
  **Signed request**, above Scalar's code snippet, shows the request as a `curl` command to copy.
  It works in a terminal until the signature expires, 15 minutes later. Scalar's own code snippet
  is made before signing, so it has no signature.
- Scalar asks for the response types the spec declares, JSON first. For another, such as XML or
  CSV, untick the `accept` header and add an `Accept` header of your own.
- **Send** is a real request: SolarUser's methods can change the account. Scalar fills in request
  bodies and required values with examples, so check them first.

The secret is never sent, and is kept only in memory: **Logout** or reloading the page clears it.
Nothing is saved in browser storage, and nothing is sent to Scalar's services.

Signing is limited by these rules:

- Only requests to a `/sec/` path are signed; the spec itself, and `/pub/` paths, are requested
  as they are.
- Only requests to a configured signing origin (see below) are signed. A `/sec/` request to any
  other host is not sent, and Scalar shows why.
- Multipart and binary request bodies cannot be signed yet, so such requests are not sent either.

# Configuration

The site loads `config.json` from its own directory, which lists the specs to show and the
origins that may receive signed requests:

```json
{
	"specs": [
		{
			"name": "SolarQuery",
			"url": "https://data.solarnetwork.net/solarquery/api-docs"
		},
		{
			"name": "SolarUser",
			"url": "https://data.solarnetwork.net/solaruser/api-docs"
		}
	],
	"signingOrigins": ["https://data.solarnetwork.net"]
}
```

The first spec is shown by default. When more than one is listed, Scalar shows a selector above
the sidebar, and its links name the spec (`#solarquery/tag/...`). The site adjusts a link of either
form to the number of specs configured, so links keep working when a spec is added. Specs are only
ever loaded from this file: Scalar's `?api=` parameter only picks one of them.

The production file is [`public/config.json`](public/config.json). The development server loads
[`src/main/config.dev.json`](src/main/config.dev.json) instead, which lists a SolarQuery running
locally on port 9082 and a SolarUser on port 9081, their default ports. To load some other file
during development, set `VITE_CONFIG_URL`, for example in a git-ignored `.env.local` file:

```sh
VITE_CONFIG_URL=config.local.json
```

# What the site changes in Scalar

Scalar is used as published, with no fork. The site:

- signs requests in Scalar's `onBeforeRequest` hook, and in its `customFetch` for anything the hook
  did not sign ([`requestSigner.ts`](src/main/ts/requestSigner.ts),
  [`signingFetch.ts`](src/main/ts/signingFetch.ts));
- adds the **Signed request** section with a Scalar client plugin
  ([`signedRequestPlugin.ts`](src/main/ts/signedRequestPlugin.ts));
- rewrites each spec as it is downloaded ([`specRewrite.ts`](src/main/ts/specRewrite.ts)): the
  security scheme is removed, so Scalar shows no login form and its snippets no credentials;
  operations whose token is optional get a **Token optional** badge; parameter examples are filled
  in but not sent until ticked; array examples in form bodies are written as `123,234`, as
  Scalar would send them as JSON text, which SolarNetwork refuses; the fields of a form's request
  example are all ticked, so that it is sent in full; in-page links in descriptions get the spec's
  name when several specs are listed; and
  [`src/main/guide.md`](src/main/guide.md) is added to the introduction;
- styles Scalar with the SolarNetwork theme, in light mode only
  ([`scalar-theme.css`](src/main/css/scalar-theme.css));
- hides Scalar's "Open API Client" button, its "Powered by Scalar" footer, and its cookie
  sections, which SolarNetwork's APIs do not use ([`hideCookies.ts`](src/main/ts/hideCookies.ts));
- hides the **Restore original body** button of Scalar's request window, which in Scalar 1.88.1
  loses the example and can send a body other than the one shown;
- shows the SolarNetwork logo's sun "o", [`src/main/img/sun.ascii`](src/main/img/sun.ascii), in
  place of Scalar's ASCII computer in the empty response area.

# Building from source

To build yourself, clone or download this repository. You need to have Node 24+ installed. Then:

```sh
# initialize dependencies
npm ci

# run development live server on http://localhost:8091
npm run dev

# run the unit tests, with coverage
npm test

# build for production
npm run build
```

Running the `build` script will generate the application into the `dist/` directory, with
`third-party-licenses.md` listing the licences of the bundled packages.

The unit tests run in Node with [ava][ava]. Those for the credentials panel, the cookie hiding and
the **Signed request** section run in [jsdom][jsdom], on the page's own `src/main/index.html`.

`@scalar/api-reference` is pinned to an exact version, and `vue` to the version Scalar uses. Scalar
releases often, and some of what the site relies on can change in a minor release. After upgrading
it, run the end-to-end checks below again, and check in particular:

- the experimental `onBeforeRequest` option and client plugin components (signing, the signature
  headers with the response, and the **Signed request** section);
- the `x-badges` and `x-disabled` OpenAPI extensions (badges, and examples not being sent);
- the `name`, `value` and `isDisabled` rows Scalar keeps an edited form as, which the site writes
  form examples as (all their fields being sent);
- the markup the site's CSS and `hideCookies.ts` depend on: the `darklight-reference`,
  `ascii-art`, `request-section-content`, `response-section-content-cookies`, `app-exit-button`
  and `scalar-dialog` classes, and the "Cookies" and "Restore original body" labels. If any of
  these change, that part looks as Scalar made it again;
- whether **Restore original body** works again. If it does, for a form and for JSON, remove its
  rule from [`app.css`](src/main/css/app.css).

The `overrides` in `package.json` lift three development-only dependencies past security
advisories that their latest parents still pin: `tar` 8 under ava's `@mapbox/node-pre-gyp`, and
`glob` 14 and `minimatch` 11 under c8's `test-exclude`. Remove each one once its parent depends on
a fixed version, and check that `npm audit` stays clean.

# End-to-end checks

[`src/test/e2e/seed-dev-db.sql`](src/test/e2e/seed-dev-db.sql) adds two nodes, two security tokens
and two days of datum to the `tester@localhost` account of a SolarNet development database, for
checking the site against a local SolarQuery and SolarUser. The account must exist already:

```sh
psql -h localhost -U solarnet -d solarnetwork -f src/test/e2e/seed-dev-db.sql
```

The token IDs and secrets are in the script. Run SolarQuery with the `development` profile on port
9082, and SolarUser with the `development` and `user-secrets` profiles on port 9081. Run
`npm run dev`, and check, with each signing method:

- in SolarQuery, `/sec/nodes`, `/sec/datum/stream/datum` and `/sec/range/interval` return the
  seeded data;
- in SolarUser, `/sec/nodes` returns the seeded nodes; a JSON body (`PUT` and `DELETE
  /nodes/meta/{nodeId}`) and a form (`POST /nodes/archived`, with `archived` as `false`) are
  accepted;
- the selector switches between the specs, and keeps the credentials;
- **Request Headers** lists the signature headers, and the **Signed request** `curl` command
  returns the same result in a terminal;
- a wrong secret is refused with a 403;
- `/pub/` operations work without authorizing, and with `access` on `pub` after authorizing;
- **Logout** and a reload both clear the credentials;
- no request goes to any host but the site's, SolarQuery's and SolarUser's.

# Releases

Releases are done using the gitflow branching model. [git-flow][git-flow] must be installed on your
host system. Then you can run

```sh
npm run release
```

to version, build, and commit the release. The release is orchestrated by [release-it][release-it],
configured in `.release-it.json`: it starts a `release/X.Y.Z` branch, writes the new version, builds
the application into `dist/`, commits, then hands off to `git flow release finish` to merge into
`main`, tag, merge back into `develop`, and push. Finally it bumps `develop` to the next `-dev.0`
version. Release commits and tags are GPG signed.

Nothing is published: once the release finishes, `dist/` holds the release build, ready to copy to
the web server. Copy it before running another build, which would replace it with a development
version. The asset file names are content-hashed, so they can be cached for a long time, but
`index.html` and `config.json` should not be cached.

Pass `--dry-run` to see every step without changing anything:

```sh
npm run release -- --dry-run
```

[ava]: https://github.com/avajs/ava
[git-flow]: https://github.com/gittower/git-flow-next
[jsdom]: https://github.com/jsdom/jsdom
[release-it]: https://github.com/release-it/release-it
[rfc9421]: https://github.com/SolarNetwork/solarnetwork/wiki/SolarNet-API-authentication-scheme-Message-Signatures
[scalar]: https://github.com/scalar/scalar
[snws2]: https://github.com/SolarNetwork/solarnetwork/wiki/SolarNet-API-authentication-scheme-V2
