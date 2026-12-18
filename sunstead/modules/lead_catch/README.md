# Lead Catch module

What every Lead Catch site gets, whatever the template. All of it reads `client.json`; nothing is typed here.

| Part | Where | Notes |
| --- | --- | --- |
| Quote form | `formOpen`, `consent` | Netlify form named `<slug>-quote`. Labelled fields, name plus phone or email, a consent line linking the client's own privacy page. The spam trap is a field hidden from people and from screen readers. |
| Lead alert | Sunstead's `form-forward` function | The site only posts the form. The email (to the client's `alert_emails`, copy to hello@, reply-to the customer) is sent by Sunstead's own site, which reads `netlify/lib/clients.generated.json`. A preview's form reaches hello@ only. |
| Leads log | the `leads` table | One row per submission, written by `netlify/lib/stations/product/lead-record.js` after the alert has gone. TEST-SWEEP rows are stored as tests and never counted. |
| Tap-to-call | the template's header, footer and phone bar; `kit.js` reports `phone_click` | The sticky bar on a phone steps aside while the form's send button is on screen. |
| GA4 | `ga4Head` | Live only, the client's own tag. `page_view`, `phone_click`, and `generate_lead` on the thanks page after a real send. |
| Google business info | `jsonLd` | LocalBusiness built from the same fields the Google Business Profile uses. A service-area business shows no street. |
| Sitemap, robots | `sitemap`, `robotsTxt`, `robotsMeta` | A preview is noindex and disallows everything. |
| Privacy page | `privacyBody` | The client's business name on Sunstead's data rules. |
| Footer credit | `credit` | "Site by Sunstead Studio". |
| Preview banner | `previewBanner`, `previewBar` | "Preview for <business>". The Approve bar shows only when `preview.bar_token` is set. |

`kit.js` and `kit.css` are copied into every site as `/assets/kit.js` and `/assets/kit.css`.
