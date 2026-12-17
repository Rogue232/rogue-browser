// Daily (netlify.toml): no monthly charge may land before the website (Front Desk: the phone line) is
// live. For each paid client still waiting on us whose checkout hold ends within 5 days, the hold is
// pushed out 30 days, flagged in the exception queue and emailed to the owner (netlify/lib/billing-guard.js).
// The Stripe webhook does the same on customer.subscription.trial_will_end; this run is the net under it.
// Does nothing until STRIPE_SECRET_KEY is set and migration-finish-dec13.sql has been run.
// The same daily run keeps the unpaid-invoice clock (netlify/lib/dunning.js): day 14 pauses plan services
// and emails the client, day 30 puts one item in the owner's queue. It needs migration-legal-dec17.sql.
const guard = require('../lib/billing-guard');
const dunning = require('../lib/dunning');
const { json } = require('../lib/http');

exports.handler = async () => {
  try {
    const out = await guard.run();
    try { out.dunning = await dunning.run(); } catch (e) { out.dunning = { error: 'failed' }; console.error('dunning', e.message); }
    console.log('billing-guard-run', JSON.stringify(out));
    return json(200, out);
  } catch (e) {
    console.error('billing-guard-run', e.message);
    return json(500, { error: 'failed' });
  }
};
