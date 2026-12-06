// Scheduled (netlify.toml, every 15 minutes): sends the Autopilot follow-ups that are due (day 2 and
// day 7, and any instant reply that didn't go out at form time). Every stop condition is checked again
// right before each send: Won, Lost, Job done, a reply from the lead, the business's Autopilot flag,
// and Fleet Pause. With AUTOPILOT_ENABLED unset (today), it returns at once and reads nothing.
const autopilot = require('../lib/autopilot');

exports.handler = async () => {
  try {
    const r = await autopilot.runDue();
    if (!r.off) console.log('[autopilot-run]', JSON.stringify(r));
    return { statusCode: 200, body: JSON.stringify({ ok: true, ...r }) };
  } catch (e) {
    console.error('[autopilot-run]', e.message);
    return { statusCode: 200, body: JSON.stringify({ ok: false }) };
  }
};
