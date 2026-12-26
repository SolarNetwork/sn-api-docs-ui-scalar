## Using this page

- **Authorize first.** Enter a security token's ID and secret at the top of the page, choose a
  signing method, and click **Authorize**, before you open **Test Request**: while its window is
  open, the rest of the page cannot be used. The secret stays in this page: it is never sent, and
  it is forgotten when you log out or reload the page.
- **Signing.** Requests to a `/sec/` path are signed with your token. Methods marked **Token
  optional** work under both paths: choose with the `access` server variable, where `sec` signs
  the request and `pub` sends it without a signature, for public data. The other methods have
  only one path.
- **Requests are real.** **Send** changes your account when a method creates, updates or deletes
  something. Request bodies and required values are filled in with examples, so check them first.
- **Copying a request.** After a signed request, **Signed request**, above the code snippet,
  shows it as a `curl` command you can copy. SolarNetwork accepts a signature for 15 minutes.
- **Response formats.** To ask for another format that a method offers, such as XML or CSV, untick
  the `accept` header and add an `Accept` header of your own.
