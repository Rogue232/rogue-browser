// Every three hours (netlify.toml): the emails a clock decides, and once a day the owner's digest.
//
//   - tries held and failed emails again with the record as it is now
//   - #20, the free-month reminder, as a net under Stripe's trial_will_end event; and the gate: a
//     first charge within two days whose reminder has not gone is flagged and emailed to the owner
//   - the site-live email for a client marked live whose email is still owed (Front Desk waits for
//     the phone line)
//   - F2 (two days after the payment email, something still missing), F3's reminder, F6 (last
//     week's fixed outages, Mondays), F7 (a change waiting two days for the client's OK), F8 (a
//     domain we hold renews within 30 days), F9 (an annual plan renews in 30 to 45 days)
//   - the daily digest to the owner: emails sent by text, lead alerts forwarded, what is held, who
//     is stalled, who has had no quote requests in 60 days. First run after 7am Eastern, once.
//
// Every send goes through netlify/lib/mailer.js: once per event, never with a blank. Does nothing
// until supabase/migration-finish-dec13.sql has been run (it needs the email log to promise "once").
const triggers = require('../lib/email-triggers');
const pack = require('../lib/email-pack');
const { json } = require('../lib/http');

exports.handler = async (event, context, deps = {}) => {
  const now = deps.now || Date.now();
  try {
    const out = await triggers.run({ now, ...(deps.io || {}) });
    const hour = Number(new Date(now).toLocaleString('en-US', { timeZone: pack.TZ, hour: 'numeric', hour12: false })) % 24;
    if (!out.skipped && hour >= 7) out.digest = (await triggers.digest({ now, ...(deps.io || {}) })).status;
    console.log('email-run', JSON.stringify(out));
    return json(200, out);
  } catch (e) {
    console.error('email-run', e.message);
    return json(500, { error: 'failed' });
  }
};
