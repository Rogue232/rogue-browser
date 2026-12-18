# Templates: one folder per trade

A template is the look. It holds no facts: every name, number, service and sentence on the page comes
from the client's `client.json`. A fact that isn't there leaves its section off the page.

| Folder | Look | Built from |
| --- | --- | --- |
| `hvac/` | NorthPeak | `hvac-northpeak-v2` (Dec 14, 2026) |
| `roofing/` | Ridgeline | `roofing-ridgeline-v1` (Dec 14, 2026) |
| `_approved-heroes/` | The approved hero images | Preview only. A live build with one of these fails. |

Each template folder has:

- `template.mjs`: `meta` (palette, fonts, photo slots, form fields, the wording it needs), `chrome()` (header, footer, phone bar) and `pages()` (one entry per page).
- `styles.css`, `script.js`, `fonts/` (self-hosted, licence in `fonts/OFL.txt`).
- `standins/`: the template's own stand-in photos. Preview only.
- `starter.json`: the starting services and wording `npm run client:new` copies into a new client's file.

## Photo slots

A photo in `proof.photos` names the slot it fills. A slot with no photo is left off the page.

- `hvac`: `hero`, `promise`, `services`, `area`, `contact`
- `roofing`: `hero`, `services`, `storm`, `insurance`, and `project-<id>` for each project in `content.projects`

## Each client's own look

`brand.palette` is five hex colours in this order: dark, accent, background, surface, muted text.
Leave it out to keep the template's own colours. `brand.logo` replaces the wordmark. The hero photo is
the client's own: a live build fails if two clients share one.

## Adding a trade

Make `templates/<trade>/` with the same files, and export the same three things from `template.mjs`.
Nothing in `scripts/client-kit/` names a trade, so a new folder is all it takes. Add its slots here.
