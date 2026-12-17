// The stations that exist in code, one entry per ORCHESTRA.md heading (`### D8.1 · value-report`).
// ORCHESTRA.md is the map; this file is what is built. They must agree in both directions
// (tests/orchestra-registry.test.js): every entry here has a heading whose Code line is tagged `[exists`,
// and every heading that names a file under netlify/lib/stations/ as `[exists` has an entry here.
// When you build a station, add it here and retag its heading in the same commit.
//
// `parts` says which half is built when a station is only partly built (the rest stays `to build` in
// the map). `dark` names the environment switch a station waits for before it sends anything.

const STATIONS = [
  { id: 'D0.7', name: 'live-form-probe', files: ['netlify/lib/pods/form-test.js'], parts: 'the daily wiring check and the weekly TEST-SWEEP through the real form handler, traced to the mail service; the probe through the live site\'s own form is to build' },
  { id: 'D0.21', name: 'fleet-checks', files: ['netlify/functions/fleet-pods-run.js', 'netlify/lib/fleet-pods.js', 'netlify/functions/fleet-admin.js'], dark: 'the deploy and section 10 of supabase/migration-finish-dec13.sql; Google reviews also wait for Google\'s API approval, the spam-folder leg for NETLIFY_API_TOKEN' },
  { id: 'D4.13', name: 'gbp-checklist', files: ['netlify/functions/gbp-profile.js', 'netlify/lib/gbp.js'], parts: 'the three-step card, the packs and the owner\'s Manager confirmation; the site embeds are added by hand and the Google API sync stays to build' },
  { id: 'D6.3', name: 'call-summary-routing', files: ['netlify/functions/retell-webhook.js', 'netlify/lib/stations/frontdesk/call-record.js'] },
  { id: 'D7.3', name: 'payment-recorded', files: ['netlify/functions/stripe-webhook.js', 'netlify/lib/stations/billing/billing-events.js'] },
  { id: 'D7.4', name: 'dunning', files: ['netlify/lib/stations/billing/billing-events.js', 'netlify/lib/dunning.js'], parts: 'recording and the exception-queue flag; the 14-day pause with its client email and the 30-day owner item (Dec 17, 2026); the day 3 and day 7 reminders are to build' },
  { id: 'D7.5', name: 'refund-request', files: ['netlify/lib/stations/billing/billing-events.js'], parts: 'recording Stripe refunds and flagging them; issuing a refund stays to build' },
  { id: 'D7.6', name: 'dispute', files: ['netlify/lib/stations/billing/billing-events.js'], parts: 'recording and flagging; the evidence pack stays to build' },
  { id: 'D8.0', name: 'google-pull', files: ['netlify/functions/google-pull-run.js', 'netlify/lib/stations/product/google-pull.js'], dark: 'GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REFRESH_TOKEN' },
  { id: 'D8.1', name: 'value-report', files: ['netlify/functions/report-run.js', 'netlify/lib/stations/retention/value-report.js'], dark: 'REPORTS_EMAIL=on (reports are always stored; only the emails wait)' },
  { id: 'D11.2', name: 'lead-record', files: ['netlify/functions/form-forward.js', 'netlify/lib/stations/product/lead-record.js'] },
  { id: 'D11.3', name: 'site-health', files: ['netlify/functions/health-check-run.js', 'netlify/lib/health.js', 'netlify/lib/pods/site-health.js'] },
  { id: 'D11.4', name: 'site-down-alert', files: ['netlify/functions/incident-run.js', 'netlify/lib/stations/product/site-down.js'] },
  { id: 'D11.5', name: 'expiry-watch', files: ['netlify/lib/pods/site-health.js'], parts: 'certificate and domain dates raise a queue item (today, then now); the auto-renew note is to build' },
];

module.exports = { STATIONS };
