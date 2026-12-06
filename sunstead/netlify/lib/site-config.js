// Public site settings, next to the Stripe IDs (./stripe-ids.js). Not secrets: keys stay in Netlify env.
//
// SALES_PHONE: Sunstead's own phone number, answered by the same AI phone agent Front Desk clients get.
// The Plans page shows a "Call us and try it" block with a call button only when this is filled in.
// Leave it '' and the block is not built at all: no button, no placeholder number.
// Write it the way it should read on the page, for example '(813) 555-0123'. After changing it, run
// `npm run build` so the pages are written again, then deploy.
module.exports = {
  SALES_PHONE: '',
};
