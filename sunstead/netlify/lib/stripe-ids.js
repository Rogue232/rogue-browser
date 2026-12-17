// THE ONE PLACE STRIPE IDS LIVE. Filled Dec 2, 2026 from the live Stripe dashboard session; restructured
// Dec 7, 2026 for the new price ladder (new prices waiting on Stripe, old ones kept under `retired`).
// The one other public setting (Sunstead's own sales phone number) sits next to this file: ./site-config.js.
//
// For every product, three values:
//   url     — the Payment Link's address (https://buy.stripe.com/...). Clients are sent here.
//   linkId  — the Payment Link's ID (starts plink_). Stripe → Payment Links → open the link; the ID
//             is in the page address and in the API object.
//   priceId — the Price's ID (starts price_). Stripe → Product catalog → open the product → the price row.
//             If one product has several prices (for example a yearly price later), use an array:
//             priceId: ['price_monthly…', 'price_yearly…'].
//
// The Stripe webhook recognises a purchase ONLY by these IDs (the Payment Link used, then the Price),
// never by the amount paid. A product whose IDs are blank is never matched: its payments land in
// "Unmatched payments" in the admin view, and the owner gets an email.
//
// These are not secrets (no keys here). Secret keys stay in Netlify environment variables.
module.exports = {
  // ---- Offered now (locked ladder, Dec 7 2026) ----
  // Builds: One-pager $950, Website $1,950 (up to 6 pages), Extra page $200. Plans: Lead Catch $150 (key `core`),
  // Front Desk $550 + $350 one-time phone setup. Revenue Recovery has no Stripe product (sold by hand). The Ambitious Build is quoted per project (Stripe invoice):
  // it has no Payment Link here.
  //
  // TO FILL IN (Codsworth): for each product below with a blank url, create the Price and its Payment Link in
  // Stripe and paste the three values into url / linkId / priceId. Touch nothing under `retired`.
  // Until a product's url is filled in, the client dashboard says its checkout "isn't open yet" and nobody
  // is sent to an old price. Keep the old links active in Stripe only for quotes already sent at the old
  // price; deactivate each once it has nothing outstanding.
  core:             { url: 'https://buy.stripe.com/00w5kw3nR1Doef92DN9Zm0q', linkId: 'plink_1Um0nI2OAFCAfHDM4kIn0kvx', priceId: ['price_1Um0mk2OAFCAfHDMJ7cNRpom', 'price_1UnSl12OAFCAfHDMz5qLnqBL'], // Lead Catch, $150/mo subscription, first month free (trial set at go-live)
    // The second price is $1,500 a year (Dec 17, 2026). Checkout uses the stored price, never a made-up one.
    retired: [{ linkId: 'plink_1UiNdZ2OAFCAfHDMpL36bxQw', priceId: 'price_1UiNch2OAFCAfHDMY7bnvP0b', note: '$130/mo, Dec 2 cohort. Renewals keep matching; their rate stays locked. Deactivate the link in Stripe.' }] },
  // Autopilot is no longer sold (Dec 16, 2026): no link is handed out. Its last link and price stay under
  // `retired` so a payment still in flight is recognised. Deactivate the link in Stripe once nothing is outstanding.
  autopilot:        { url: '', linkId: '', priceId: '',
    retired: [{ url: 'https://buy.stripe.com/14A28k9Mfgyi6MHfqz9Zm0r', linkId: 'plink_1Um0oC2OAFCAfHDMCKOam5EJ', priceId: 'price_1Um0ne2OAFCAfHDMIfG42AXr', note: '$250/mo, Dec 7 to Dec 16 2026. Not sold since.' }] },
  front_desk:       { url: 'https://buy.stripe.com/cNi28kaQj81MgnhguD9Zm0s', linkId: 'plink_1Um0pG2OAFCAfHDMJjAVTmkd', priceId: ['price_1Um0oa2OAFCAfHDMBedWAeMc', 'price_1Um0oo2OAFCAfHDM6etcFuPb'] }, // Front Desk, $550/mo subscription, NO free month: starts the day the phone line goes live
  phone_setup:      { url: '', linkId: '', priceId: '' }, // Front Desk phone setup, $350 one-time, charged with the build fee when the client approves their preview
  // Revenue Recovery is billed by hand (owner, Dec 17, 2026): a product and two prices exist in Stripe, with
  // NO payment link and no checkout. They are written down here so nobody creates them twice. This is not a
  // `revenue_recovery` entry on purpose: nothing matches a payment to these and no page hands them out.
  by_hand:          { url: '', linkId: '', priceId: '', revenueRecovery: { monthly: 'price_1UnSl12OAFCAfHDMRN6Rn9bp', setup: 'price_1UnSl22OAFCAfHDMM0QmxfKR' } },
  one_pager_launch: { url: 'https://buy.stripe.com/aFafZa0bF4PA4Ez6U39Zm0l', linkId: 'plink_1Um0jC2OAFCAfHDMIWBLqP1G', priceId: 'price_1Um0ht2OAFCAfHDM3gmfkhUH', // One-pager, $950 one-time, tax on top
    retired: [{ url: 'https://buy.stripe.com/aFa00c9Mf5TE1snfqz9Zm0e', linkId: 'plink_1UiNfS2OAFCAfHDMIXibTYvx', priceId: 'price_1UiNeS2OAFCAfHDMJ8UFkrX7', note: '$250 one-time, Dec 2 to Dec 7 2026' }] },
  website_launch:   { url: 'https://buy.stripe.com/6oU5kwcYr0zkef992b9Zm0m', linkId: 'plink_1Um0jz2OAFCAfHDMW2wUT0jb', priceId: 'price_1Um0jZ2OAFCAfHDMNJGPCx3h', // Website (up to 6 pages), $1,950 one-time, tax on top
    retired: [{ url: 'https://buy.stripe.com/bJe9AM1fJ5TE0jguD9Zm0f', linkId: 'plink_1UiNhU2OAFCAfHDMOwaFGJOM', priceId: 'price_1UiNgv2OAFCAfHDMdRLSfS5P', note: '$500 one-time, Dec 2 to Dec 7 2026' }] },
  extra_page:       { url: 'https://buy.stripe.com/8x2fZacYr4PA8UPguD9Zm0n', linkId: 'plink_1Um0kh2OAFCAfHDMJbWgy7E4', priceId: 'price_1Um0kG2OAFCAfHDMENLk3z8D', // Extra page beyond the six, $200 one-time each, adjustable quantity, tax on top
    retired: [{ url: 'https://buy.stripe.com/3cI6oAgaD81Mfjd4LV9Zm0g', linkId: 'plink_1UiNil2OAFCAfHDMFMHH4ECO', priceId: 'price_1UiNi92OAFCAfHDMPWEY9bIJ', note: '$100 one-time each, Dec 2 to Dec 7 2026' }] },

  // ---- The public checkout (Dec 12, 2026): one link per build and plan, plus the build-only links ----
  // Each link carries every line item it charges (catalog.js BUNDLES): the build fee, the plan (a
  // subscription), and on Front Desk the $350 phone setup. priceId lists the link's prices; the link
  // ID is what the webhook matches on. Filled by scripts/stripe-checkout.mjs.
  one_pager_core:       { url: '', linkId: '', priceId: '' }, // $950 now, then Lead Catch $150/mo after a 30-day free month
  one_pager_front_desk: { url: '', linkId: '', priceId: '' }, // $950 + $350 setup now, then Front Desk $550/mo from the day the line goes live
  website_core:         { url: '', linkId: '', priceId: '' }, // $1,950 now, then Lead Catch $150/mo after a 30-day free month
  website_front_desk:   { url: '', linkId: '', priceId: '' }, // $1,950 + $350 setup now, then Front Desk $550/mo from the day the line goes live
  one_pager_files:      { url: 'https://buy.stripe.com/00wfZa3nRa9U5ID92b9Zm0o', linkId: 'plink_1Um0lV2OAFCAfHDMaUzB7aEN', priceId: 'price_1Um0l02OAFCAfHDMqFlCUzWs' }, // $1,950 one-time, design and files only, no plan
  website_files:        { url: 'https://buy.stripe.com/aFacMYaQjbdY3Av7Y79Zm0p', linkId: 'plink_1Um0mN2OAFCAfHDM4dDsbXMQ', priceId: 'price_1Um0lo2OAFCAfHDM0p7dsgKL' }, // $3,350 one-time, design and files only, no plan

  // ---- Legacy: grandfathered clients only, never shown publicly ----
  // The Dec 1 cohort pays $150 on preview_build + $75/mo on upkeep.
  // Note: upkeep_large ('Priority', $150/mo) is legacy and shares the $150 amount with today's Lead Catch.
  // They never share a link or price ID, which is how the webhook tells them apart.
  // upkeep / upkeep_large / managed each have TWO live links (Nov 15 no-trial + Nov 16 with 30-day
  // trial) sharing ONE priceId — the priceId below matches payments from either link.
  upkeep:            { url: 'https://buy.stripe.com/eVq4gs9Mfdm6b2X4LV9Zm07', linkId: 'plink_1UcZhr2OAFCAfHDMlTLvD8Kf', priceId: 'price_1Uc67C2OAFCAfHDM9t5I94Hk' }, // $75/mo (trial link; no-trial twin plink_1Uc67J2OAFCAfHDM5mvX05Ou, same price)
  upkeep_large:      { url: 'https://buy.stripe.com/7sY14g3nRgyidb50vF9Zm08', linkId: 'plink_1UcZhx2OAFCAfHDMljSypVsg', priceId: 'price_1Uc67T2OAFCAfHDMN2ZUkeSs' }, // Priority $150/mo (trial link; no-trial twin plink_1Uc67Z2OAFCAfHDMPGv7FTjm, same price)
  managed:           { url: 'https://buy.stripe.com/00w8wI0bF81Mdb592b9Zm09', linkId: 'plink_1UcZi12OAFCAfHDMgvgcHXjA', priceId: 'price_1Uc67l2OAFCAfHDMrydqVxDF' }, // $399/mo (trial link; no-trial twin plink_1Uc67q2OAFCAfHDMczAFI9Ah, same price)
  preview_build:     { url: 'https://buy.stripe.com/7sYaEQ2jN5TEgnh0vF9Zm03', linkId: 'plink_1Uc6722OAFCAfHDMqadaGLjj', priceId: 'price_1Uc66w2OAFCAfHDMTIs8KUuy' }, // $150 one-time (Dec 1 cohort launch fee)
  one_pager:         { url: 'https://buy.stripe.com/aFa5kwcYr0zk8UPfqz9Zm00', linkId: 'plink_1Uc65P2OAFCAfHDMYuuIJJfd', priceId: 'price_1Uc65D2OAFCAfHDMHRTj1r2T' }, // $199 one-time (retired — link DEACTIVATED Dec 2)
  standard:          { url: 'https://buy.stripe.com/fZudR2bUn1Do0ojfqz9Zm01', linkId: 'plink_1Uc66R2OAFCAfHDMbfweluMK', priceId: 'price_1Uc66M2OAFCAfHDMcSQjVW9G' }, // $449 one-time (retired — link DEACTIVATED Dec 2)
  portal_build:      { url: 'https://buy.stripe.com/3cIdR29Mfeqa4EzguD9Zm0c', linkId: 'plink_1UctLW2OAFCAfHDMoQJwQhRE', priceId: 'price_1UctL72OAFCAfHDMgBFp72PC' }, // $1,299 one-time (retired — link DEACTIVATED Dec 2)
  portal_management: { url: 'https://buy.stripe.com/5kQfZa7E7bdY8UPa6f9Zm0b', linkId: 'plink_1Ucspj2OAFCAfHDMtnQ8K5Me', priceId: 'price_1Ucspj2OAFCAfHDMx21EsGP9' }, // $199/mo add-on (dormant)
};
