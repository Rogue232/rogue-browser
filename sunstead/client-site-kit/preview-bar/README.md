# The free-preview bar

One script tag puts Sunstead's bar at the bottom of a client's preview: what approving costs, an
**Approve & launch** button and a **Request changes** button. The preview is free. Nothing on the bar
charges anything: the charge and the Terms box are on Stripe's page, after the client presses Approve.

## Putting it on a preview

1. Owner view → **Previews** → **New preview**. Fill in the business, the client's email, the preview's
   address, the build, the plan (or none, for build-only), extra pages, and whether this preview is
   **ready to launch** (live within 1 hour of payment) or a **mockup** (finished site for review in 5 or
   10 business days).
2. The send box shows two things: the client's link (`https://sunsteadstudio.com/preview/?p=TOKEN`) and
   this tag with the token filled in. `snippet.html` in this folder is the same tag.
3. Paste the tag before `</body>` on **every page** of the preview, then deploy the preview.
4. Send the client the preview's own address. The bar is on it.

If the preview can't carry a tag (a design file, a host you can't edit), send the
`sunsteadstudio.com/preview/?p=TOKEN` link instead: it has the same quote and the same two buttons, and
a button that opens the preview.

## What the client sees

- The price of approving, in the catalog's words (for example "$950 when you approve, for your
  one-pager."), then the plan and when its first charge lands.
- **Approve & launch** (build-only previews say **Approve & pay**): opens Stripe checkout with their email
  filled in. No signup first. The Terms box is required on Stripe's page. Their portal account is made
  by the payment, and the sign-in link is emailed.
- **Request changes**: a text box. The message goes to the studio inbox with reply-to set to the client,
  so a reply reaches them directly. Nothing is charged.
- "Site by Sunstead Studio", linking to sunsteadstudio.com.

## Rules it keeps

- The bar asks the server what the token is for and draws nothing unless that preview is **open**. Once
  the client has paid, or the preview is withdrawn, a leftover tag does nothing. Take the tag out at
  launch anyway: a live site should not load a script it doesn't use.
- It lives in a shadow root: the preview's styles can't change it, and its styles can't leak into the
  preview. It adds bottom padding to the page so the preview's footer is never covered.
- No cookies, no tracking, no storage beyond "hidden for this tab".
- Prices are never typed into the tag or stored on the preview record. The server reads them from
  `netlify/lib/catalog.js` each time, and checkout refuses to open if a Stripe price disagrees.
- Limits (per hour unless noted): looking, 300 per connection; approving, 10 per link and 20 per
  connection; change requests, 5 per link, 15 per link per day, 10 per connection. A blocked connection
  gets nothing.

## If the preview's host sets a Content-Security-Policy

Allow the studio's site for scripts and for requests:

    script-src  https://sunsteadstudio.com
    connect-src https://sunsteadstudio.com

Going to Stripe checkout is a page navigation, which a CSP does not restrict. Netlify previews have no
CSP unless one was added in `_headers` or `netlify.toml`.

## Why the tag has no `integrity` attribute

An integrity hash pins one exact file. This script is Sunstead's own, served from sunsteadstudio.com,
and it changes when the site is deployed; a pinned hash would switch the bar off on every preview the
moment the site is redeployed. The tag loads only from the studio's own domain over HTTPS.

## Keep previews out of search

A preview is not the client's live site. Put `<meta name="robots" content="noindex">` in the preview's
`<head>` (and take it out at launch), so the preview address is never what Google shows.
