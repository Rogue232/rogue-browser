# The client kit, on one page

Putting a client live means filling in one file and running one command. Every fact about a client
lives in `clients/<slug>/client.json` and nowhere else. The kit never makes a fact up: what is
missing is listed, and what is optional and empty is left off the page.

## Add a client (about 15 minutes)

1. `npm run client:new smith-heating hvac` (trades today: `hvac`, `roofing`; add `one_pager` for a one-page site).
   It makes `clients/smith-heating/` with `client.json`, `photos/` and `changes.md`.
2. Open `client.json` and type in what the owner told you: name, phone, town, state, services, hours,
   the one sentence about where they work, their alert email. Leave a fact empty if you don't have it.
3. Drop their photos in `photos/` and list each under `proof.photos` with a `slot` and `alt` text.
   Until they send photos, a preview may use `approved:<file>` (the approved hero folder) or `standin:<file>`.
4. `npm run client:check smith-heating` shows a pass/fail list. Fix what it names and run it again.
5. `npm run client:deploy smith-heating` builds, makes the client's own Netlify site
   (`sunstead-smith-heating`) and prints the preview link. It needs `NETLIFY_AUTH_TOKEN` in your shell.
   `npm run client:build smith-heating` builds `dist/smith-heating/` and its ZIP without uploading.
   If the last lines say `Access  LOCKED`, your Netlify account is asking visitors to sign in: open the
   site in Netlify → Site configuration → Access & security → Visitor access, and protect
   non-production deploys only. Until then the client can't open the link and the form can't send.

A preview is not indexed, has no Google tag, shows a small "Preview for <business>" banner, and its
form reaches hello@ only. Prices are never typed: the plan's price, setup fee and updates a month are
read from the catalog by the `tier`.

## Switch a preview to live

1. Replace every stand-in photo with the client's own. Read the wording under `copy` with the client,
   then set `copy.confirmed` to `true`. Fill in what `clients/<slug>/todo.md` lists under "before live".
2. Change `"stage": "preview"` to `"stage": "live"`. That is the only switch.
3. `npm run client:deploy <slug>`. It asks you to type the domain before it uploads.
4. In Netlify, add the domain to the client's site and point the DNS at it. The domain stays in the client's name.
5. Deploy Sunstead's own site once (`npm run build` first): that is what tells the form handler where
   this client's requests go. Until then they reach hello@ only.
6. In Owner view → the client → Lead form routes, save the form `<slug>-quote`, so requests land on
   the client's record. Then send one request from a phone with TEST-SWEEP in the message and check it arrives.

## Log a change

`npm run client:log <slug> "New Saturday hours" "Dana Smith, by text"`

It adds one dated line to `clients/<slug>/changes.md`: date, what, who asked, deploy link. A deploy
logs itself. Lines are only ever added, never edited.

## What the checker's messages mean

| Message | What to do |
| --- | --- |
| `… is missing` | A fact the site can't be built without. Type it in `client.json`. |
| `… should look like …` | The fact is there but in the wrong shape. The message shows the right one. |
| `… is not a field the kit knows` | A typo in a field name, or a price typed by hand. Take it out. |
| `Front Desk module not built yet (prompt 8)` | That plan can't be built yet. Set `tier` to `lead_catch`. |
| `reads as a list of towns` | The service area must be one honest sentence, not a list. |
| `… has a texting claim` / `discount wording` / `"ADA compliant"` | Take the phrase out. Also refused: lead or ranking promises, and any claim that Front Desk or Revenue Recovery is running. |
| `note: 5 stand-in images` | Fine in a preview. A live build stops on `… is a stand-in image` until they are the client's own photos. |
| `has another business’s name` | Text or alt text left over from another client. Fix it in `client.json`. |
| `Each client gets their own` | The hero photo or signature move is already used by another client. |
| `copy.confirmed` | The wording hasn't been read with the client yet. Needed before live. |
| `… the file is not there` / `an image without alt text` | The file isn't in `photos/`, or its `alt` is empty. |
| `weighs … MB (limit 2.5 MB)` | A page is too heavy. Use fewer photos on it. |

The checker never sends an email and never touches a live site. A failed check builds nothing, and
`todo.md` in the client's folder always holds the current list.

## Where things are

`clients/` the facts · `templates/<trade>/` the look · `modules/<plan>/` what each plan adds ·
`scripts/client-kit/` the commands and `client.schema.json` · `dist/` builds (not in git).
Moving Carone and Lincoln onto the kit: `docs/client-kit-moving-existing-sites.md`.
