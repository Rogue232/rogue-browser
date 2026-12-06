// Records that a client started checkout for a plan or an add-on (so an abandoned payment shows as
// "payment pending"), then returns the Stripe payment link with their account attached.
const sb = require('../lib/supabase');
const { PLANS, ADDONS, checkoutUrl, upgradeTargets } = require('../lib/catalog');
const { canSubmit } = require('../lib/validate');
const { json, bearer, parseBody } = require('../lib/http');

// Add-ons go with an active plan and can be bought once.
async function startAddon(profile, addon) {
  if (!canSubmit(profile)) return json(422, { error: `${addon.name} goes with an active plan. Activate a plan first, then add it.` });
  if (profile.portal_addon_status === 'active') return json(422, { error: `${addon.name} is already active on your account.` });
  if (!addon.link) return json(422, { error: `Checkout for ${addon.name} isn't open yet. Email hello@sunsteadstudio.com and we'll set it up.` });
  await sb.updateProfile(profile.id, { portal_addon_status: 'pending' });
  return json(200, { url: checkoutUrl(addon.link, { accountId: profile.id, email: profile.email }) });
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const user = await sb.userFromToken(bearer(event));
  if (!user) return json(401, { error: 'Please sign in again.' });
  const profile = await sb.getProfile(user.id);
  if (!profile) return json(404, { error: 'We couldn\'t find your account. Email hello@sunsteadstudio.com.' });

  const body = parseBody(event) || {};
  if (body.addon !== undefined) {
    const addon = ADDONS[body.addon];
    if (!addon) return json(422, { error: 'Pick an add-on.' });
    return startAddon(profile, addon);
  }
  const plan = PLANS[body.plan];
  if (!plan) return json(422, { error: 'Pick a plan.' });
  // Only offered plans are sold. A grandfathered client may restart their own legacy plan.
  if (!plan.offered && profile.plan !== plan.key) return json(422, { error: `${plan.name} isn't offered any more. Email hello@sunsteadstudio.com if you need help choosing.` });
  if (!plan.link) return json(422, { error: `Checkout for ${plan.name} isn't open yet. Email hello@sunsteadstudio.com and we'll set it up.` });

  // Only offer moves that make sense: a new plan, or an upgrade from the current one.
  const isUpgrade = profile.plan_status === 'active' && profile.plan;
  if (isUpgrade && profile.plan !== plan.key && !upgradeTargets(profile.plan).some((p) => p.key === plan.key)) {
    return json(422, { error: 'That\'s not an upgrade from your current plan. Email hello@sunsteadstudio.com to change plans down.' });
  }
  if (isUpgrade && profile.plan === plan.key) {
    return json(422, { error: `You're already on ${plan.name}.` });
  }

  const patch = { pending_plan: plan.key };
  if (!isUpgrade) patch.plan_status = 'pending';
  await sb.updateProfile(profile.id, patch);

  return json(200, { url: checkoutUrl(plan.link, { accountId: profile.id, email: profile.email }) });
};
