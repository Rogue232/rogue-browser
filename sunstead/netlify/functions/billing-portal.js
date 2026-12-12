// Opens Stripe's customer billing portal (update card, cancel) for the signed-in client.
// Billing needs a fresh step-up (a code, or the password for accounts without two-step sign-in): the
// portal opens the step-up sheet on { step_up } and tries again.
const sb = require('../lib/supabase');
const mfa = require('../lib/mfa');
const { stripeRequest } = require('../lib/stripe');
const { json, bearer } = require('../lib/http');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });
  const gate = await mfa.stepUpGate(user);
  if (gate) return json(403, gate);
  const profile = await sb.getProfile(user.id);
  if (!profile || !profile.stripe_customer_id) {
    return json(400, { error: 'No billing account yet. Once you choose a plan, billing appears here.' });
  }
  const site = (process.env.SITE_URL || 'https://sunsteadstudio.com').replace(/\/$/, '');
  try {
    const session = await stripeRequest('POST', 'billing_portal/sessions', {
      customer: profile.stripe_customer_id,
      return_url: `${site}/portal/dashboard.html`,
    }, process.env.STRIPE_SECRET_KEY);
    return json(200, { url: session.url });
  } catch (e) {
    console.error('billing-portal', e.message);
    return json(502, { error: 'Billing is unavailable right now. Please try again in a minute, or email hello@sunsteadstudio.com.' });
  }
};
