// Scheduled (netlify.toml): sends emails held during a Fleet Pause once the fleet is running again,
// in case the resume call didn't get through all of them.
const fleet = require('../lib/fleet');
const { deliver } = require('../lib/email');

exports.handler = async () => {
  try {
    const r = await fleet.flushOutbox({ deliver, limit: 100 });
    if (r.sent || r.failed) console.log('fleet-outbox-run', JSON.stringify(r));
  } catch (e) {
    console.error('fleet-outbox-run', e.message);
  }
  return { statusCode: 200, body: 'ok' };
};
