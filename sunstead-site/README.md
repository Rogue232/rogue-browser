# sunsteadstudio.com, rebuilt

Static marketing site for Sunstead Studio: five pages (`index`, `work`, `pricing`, `faq`, `quote`), no build step needed to serve.

- Edit copy and structure in `src/build.mjs`, then run `node src/build.mjs` to regenerate the five HTML files.
- Page styling lives in `site.css`; the shared system (grid, type, buttons, motion, scroll moments) is in `assets/`.
- `src/dashboard-mock.html` is the source of the four dashboard screenshots in `img/dash-*.webp` (`node src/shoot-dash.cjs` re-renders them).
- `src/shoot.cjs page.html 1440,390` takes full-page screenshots into `src/shots/` for review.

Deploy notes
- The quote form is the existing Netlify form `sunstead-inquiry` (posted to `/`), so submissions keep arriving where they do today. It now asks 6 fields; phone, budget and timing were dropped.
- `terms.html`, `privacy.html`, `favicon.ico`, the client portal app (`/#/portal`) must be deployed alongside these pages. `share.jpg` is new; it is rendered from the hero by `node src/share.cjs`.
