// Validation for change requests. Messages are plain, say what to fix, and never show raw errors.
// The guided editors (hours, price list, special, photo drop) are checked by portal/lib/request-core.js,
// the same file the browser uses, so both sides always apply identical rules.
const core = require('../../portal/lib/request-core.js');

const TYPES = {
  menu_update: { label: 'Menu update', fields: [
    { k: 'what', label: 'Which items or section change?', req: true, max: 200 },
    { k: 'change', label: 'What should change?', req: true, max: 2000, area: true },
    { k: 'new_text', label: 'New wording or price (if any)', req: false, max: 500 },
  ], title: (d) => `Menu update: ${d.what}` },
  pricing_change: { label: 'Pricing change', fields: [
    { k: 'item', label: 'Which item or service?', req: true, max: 200 },
    { k: 'old_price', label: 'What the price is now', req: false, max: 60 },
    { k: 'new_price', label: 'What it should be', req: true, max: 60 },
  ], title: (d) => `Price change: ${d.item}` },
  product_change: { label: 'Product change', fields: [
    { k: 'action', label: 'Add, remove, or edit?', req: true, options: ['Add', 'Remove', 'Edit'] },
    { k: 'product', label: 'Product name', req: true, max: 200 },
    { k: 'details', label: 'Details (price, description, where it goes)', req: true, max: 2000, area: true },
  ], title: (d) => `${d.action} product: ${d.product}` },
  fix_request: { label: 'Fix request', fields: [
    { k: 'page', label: 'Which page or part of the site?', req: true, max: 200 },
    { k: 'broken', label: "What's broken?", req: true, max: 2000, area: true },
    { k: 'expected', label: 'What should happen instead?', req: true, max: 1000, area: true },
  ], title: (d) => `Fix: ${d.page}` },
  blog_post: { label: 'New blog post', fields: [
    { k: 'post_title', label: 'Post title', req: true, max: 200 },
    { k: 'body', label: 'Your post', req: true, max: 20000 },
    { k: 'category', label: 'Category or tags', req: false, max: 200 },
    { k: 'notes', label: 'Anything else', req: false, max: 1000 },
  ], title: (d) => `New blog post: ${d.post_title}` },
  portal_service: { label: 'Portal help', fields: [
    { k: 'area', label: 'Which part of your portal', req: true, max: 200 },
    { k: 'need', label: 'What you need', req: true, max: 2000, area: true },
  ], title: (d) => `Portal: ${d.area}` },
  other: { label: 'Something else', fields: [
    { k: 'description', label: 'Describe what you need', req: true, max: 3000, area: true },
  ], title: (d) => `Request: ${String(d.description).slice(0, 60)}` },
};

// ctx: { today: 'YYYY-MM-DD', attachments: [paths] } — used by the guided editors.
function validateRequest(type, input, ctx) {
  if (core.EDITORS[type]) return core.validateEditor(type, input, ctx || {});
  const spec = TYPES[type];
  if (!spec) return { ok: false, errors: { type: 'Pick a request type to continue.' } };
  const errors = {};
  const clean = {};
  for (const f of spec.fields) {
    let v = typeof input[f.k] === 'string' ? input[f.k].trim() : '';
    if (f.req && !v) errors[f.k] = `Please add ${f.label.charAt(0).toLowerCase() + f.label.slice(1).replace(/\?$/, '')}.`;
    if (v && f.max && v.length > f.max) errors[f.k] = `That's a little long — keep it under ${f.max} characters.`;
    if (v && f.options && !f.options.includes(v)) errors[f.k] = 'Pick one of the options.';
    clean[f.k] = v;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, clean, title: spec.title(clean), label: spec.label };
}

// How many files each request type takes (photo drop takes a batch; the rest up to 3).
function maxFilesFor(type) {
  return core.EDITORS[type] ? core.EDITORS[type].maxFiles : 3;
}

// Attachments must be files this client uploaded into their own folder.
function validateAttachments(paths, userId, max) {
  const limit = max == null ? 3 : max;
  if (!Array.isArray(paths)) return { ok: true, clean: [] };
  if (paths.length > limit) return { ok: false, error: limit ? `Up to ${limit} file${limit === 1 ? '' : 's'} for this kind of request.` : 'This kind of request doesn\'t take files.' };
  for (const p of paths) {
    if (typeof p !== 'string' || !p.startsWith(`${userId}/`) || p.includes('..')) {
      return { ok: false, error: 'One of the files didn\'t upload correctly. Please attach it again.' };
    }
  }
  if (new Set(paths).size !== paths.length) return { ok: false, error: 'The same file is attached twice.' };
  return { ok: true, clean: paths };
}

// Submitted → In progress → Preview ready → Approved → Done. The two preview steps are optional.
const STATUSES = core.STATUSES;

function canMoveStatus(from, to) {
  return STATUSES.includes(to) && from !== to;
}

// A client can submit only when their plan is active (or they are a comped account with an active plan).
function canSubmit(profile) {
  return !!profile && profile.plan_status === 'active' && !!profile.plan;
}

// Comments on a request and general messages: plain text, 1–4000 characters.
function validateMessage(body) {
  const v = typeof body === 'string' ? body.trim() : '';
  if (!v) return { ok: false, error: 'Write a message first.' };
  if (v.length > 4000) return { ok: false, error: 'That\'s a little long — keep it under 4000 characters.' };
  return { ok: true, clean: v };
}

// A preview link must be a real web address (https, or http for a local preview server).
function validatePreviewUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return { ok: false, error: 'Add the preview link.' };
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('scheme');
    if (url.trim().length > 500) return { ok: false, error: 'That link is too long.' };
    return { ok: true, clean: u.toString() };
  } catch {
    return { ok: false, error: 'That doesn\'t look like a web address. It should start with https://' };
  }
}

module.exports = { TYPES, EDITORS: core.EDITORS, validateRequest, validateAttachments, maxFilesFor, canMoveStatus, canSubmit, validateMessage, validatePreviewUrl, STATUSES };
