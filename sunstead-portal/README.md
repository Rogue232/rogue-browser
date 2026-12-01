# Sunstead client portal, reskinned

`portal/` is the deployable portal (served at `/portal/`), reskinned to match the rebuilt sunsteadstudio.com:
Hanken Grotesk, the site's cream and ink with deep teal for every action, block buttons, a light sidebar and the
four-colour sunset stripe under the top bars. No behaviour changed except the fixes listed below.

What changed
- `portal.css`: new tokens (`--action`, `--danger`, `--stripe`, `--r-btn`), Hanken type, light sidebar, solid bars,
  no caps labels above headings, no sparklines in stat tiles, one-accent charts, sentence-case labels, tabular numbers.
- `config.js` and `lib/config-core.js`: Sunstead's default `brand.colors.primary` is now `#1D7F71` (the action colour);
  muted text and hairlines adjusted for contrast. White-label portals still theme from their own `primary`.
- The five HTML pages: Hanken font link, background colour washes and stacked shadows removed.
- Fixes: a special without dates showed "Invalid Date – Invalid Date"; insights showed the home page as "/";
  "November 2026" and the plan name now say what they are; emoji and glyph icons replaced with line SVGs.

`dev/` is local-only: `node dev/shoot.cjs <tag>` screenshots every screen at 1440 and 390 using `dev/supabase-stub.js`,
a fake Supabase client with sample café data. It never ships.
