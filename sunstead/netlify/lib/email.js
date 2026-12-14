// Sends transactional email through Resend. Default sender is Sunstead's
// hello@ address; form-lead alerts send from notifications@ instead (Nick,
// Dec 2, 2026) so automated alert volume never touches the human inbox's
// reputation. Reply-to on owner alerts is the customer, so the From change
// does not affect the owner's reply path.
const FROM = 'Sunstead Studio <hello@sunsteadstudio.com>';
const ALERT_FROM = 'Sunstead Studio <notifications@sunsteadstudio.com>';
// The approved lead-alert line, and the one true sentence that replaces it when the customer left no
// email address (a reply would reach nobody).
const REPLY_LINE = 'You can reply to this email to reach the customer directly.';
const NO_REPLY_LINE = "The customer didn't leave an email address, so a reply to this email won't reach them. Use the contact details above.";
const OWNER = 'hello@sunsteadstudio.com';
const pack = require('./email-pack');

// Fleet Pause (Dec 6, 2026): while the owner has paused the fleet, outbound emails are held in the
// outbox and sent in order on resume. Alerts to the owner and form-lead alerts (sent from the
// alerts address) are never held. If the pause state can't be read, the email sends as before.
async function sendEmail(msg) {
  const fleet = require('./fleet');
  if (!fleet.isExempt(msg, { owner: OWNER, alertFrom: ALERT_FROM })) {
    let state = null;
    try { state = await fleet.pauseState(); } catch (e) { state = null; }
    if (state && state.paused) {
      const row = await fleet.hold(msg);
      tell(msg, { held: true });
      return { held: true, id: row && row.id };
    }
  }
  try {
    const r = await deliver(msg);
    tell(msg, { id: r && r.id });
    return r;
  } catch (e) {
    tell(msg, { error: String(e.message || e).slice(0, 200) });
    throw e;
  }
}

// Watchers (the Autopilot activation test): told about each email after it was sent, held or refused,
// so a test run can report exactly what left. A watcher can't change or stop a send.
const watchers = new Set();
function watch(fn) { watchers.add(fn); return () => watchers.delete(fn); }
function tell(msg, result) { for (const fn of watchers) { try { fn(msg, result); } catch { /* a watcher never breaks a send */ } } }

async function deliver({ to, subject, text, replyTo, from }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: from || FROM, to: Array.isArray(to) ? to : [to], subject, text, reply_to: replyTo || OWNER }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Email send failed (${res.status}): ${detail.slice(0, 200)}`);
  }
  return res.json();
}

// Quotes a client's or Sunstead's message inside a plain-text email (capped so emails stay short).
function quote(body) {
  const t = String(body || '').trim();
  const cut = t.length > 1500 ? `${t.slice(0, 1500)}…` : t;
  return cut.split('\n').map((l) => `> ${l}`).join('\n');
}

const siteUrl = () => (process.env.SITE_URL || 'https://sunsteadstudio.com').replace(/\/$/, '');

// The words every client reads are the approved pack's (netlify/lib/email-pack.js), sent through
// netlify/lib/mailer.js. What is left here: notes to the studio inbox, the lead alert's wrapper, and
// four client emails the pack does not cover (the sign-in link after payment, a Front Desk call
// summary, the monthly report, and the trust emails in security-email.js).
const templates = {
  // After a paid checkout made the account: the one-time sign-in link, and nothing about what was
  // bought (the pack's emails say that). link: null when it could not be made.
  // launch 'ready': the preview goes live within the hour, and the site-live email follows.
  checkoutSignIn({ first, link, launch = null }) {
    const signIn = link
      ? `Sign in to your dashboard with this link (it works once):\n${link}\n\nIf it has expired, open ${siteUrl()}/portal/ and choose "Forgot your password?" to get a new one.`
      : `Open ${siteUrl()}/portal/ and choose "Forgot your password?" to set your password and sign in.`;
    return {
      subject: 'Your Sunstead sign-in link',
      text: `Hi ${first || 'there'},

Your payment went through. Stripe emails your receipt separately.
${launch === 'ready' ? '\nYour site goes live within 1 hour, and we\'ll email you when it is.\n' : ''}
${signIn}

— Sunstead Studio
${pack.ADDRESS}`,
    };
  },
  // ---- Free sales preview (Dec 13, 2026): notes to the studio inbox, reply-to the client ----
  ownerPreviewChanges(p, message) {
    const said = String(message || '').trim().split('\n').map((l) => `> ${l}`).join('\n');
    return {
      subject: `Changes requested on the preview for ${p.business_name}`,
      text: `${p.first_name || 'The client'} at ${p.business_name} (${p.email}) asked for changes to their free preview:

${said}

Preview: ${p.preview_url}
Reply to this email to answer them directly. Nothing has been charged.

Owner view: ${siteUrl()}/portal/admin.html#/previews`,
      replyTo: p.email,
    };
  },
  ownerPreviewCheckoutFailed(p, reason) {
    return {
      subject: `Checkout failed to open: ${p.business_name}`,
      text: `${p.business_name} (${p.email}) pressed "Approve & launch" on their preview and Stripe checkout could not be opened. Nothing was charged.

Reason: ${reason}

They were told to write to ${OWNER}. Fix the cause (a price ID in netlify/lib/stripe-ids.js, or the Stripe key in Netlify), or send them a Payment Link by hand.

Owner view: ${siteUrl()}/portal/admin.html#/previews`,
      replyTo: p.email,
    };
  },
  ownerChargeHeld({ business, email, plan, was, until, why, failed }) {
    if (failed) {
      return {
        subject: `Check this hold by hand: ${business || email}`,
        text: `${business || 'A client'} (${email}) is on ${plan} and is not marked live yet, but their checkout hold could not be checked just now (${failed}).

If the hold runs out, Stripe takes the first monthly charge before they are live. Open the subscription in Stripe and look at its trial end, or mark them live in Owner view: ${siteUrl()}/portal/admin.html`,
      };
    }
    return {
      subject: `First charge held: ${business || email}`,
      text: `${business || 'A client'} (${email}) paid their build fee and is on ${plan}, but ${why}. Their checkout hold was about to end on ${was}, so the first monthly charge was moved to ${until}. Nothing was charged.

The real date is set when you mark ${plan === 'Front Desk' ? 'the phone line' : 'the website'} live in Owner view: ${siteUrl()}/portal/admin.html`,
    };
  },
  // A client's plan was cancelled (their button, Stripe's billing page, an account deletion, or Stripe itself).
  ownerCancelled({ business, email, plan, source, what }) {
    return {
      subject: `Cancelled: ${business || email}`,
      text: `${business || 'A client'} (${email}) cancelled ${plan} (${source}).

${what}

Reply to this email to reach them. Owner view: ${siteUrl()}/portal/admin.html`,
    };
  },
  // The gate on the first monthly charge: it is close and the client has not been told.
  ownerChargeUnannounced({ business, email, date, why }) {
    return {
      subject: `URGENT: ${business || email} is charged on ${date} and has not been told`,
      text: `${business || 'A client'} (${email}) has their first monthly charge on ${date}, and ${why}.

The client must hear before the charge. Open their page in Owner view, look under Emails, and press Send now on the reminder; or write to them yourself; or move the charge date in Stripe.

Owner view: ${siteUrl()}/portal/admin.html`,
      replyTo: email,
    };
  },
  ownerCheckout({ email, business, name, created }) {
    return {
      subject: `New checkout: ${name}${business ? ` for ${business}` : ''}`,
      text: `${business || 'A client'} (${email}) paid for ${name}.

${created ? 'Their dashboard account was created from the checkout and the sign-in link emailed to them.' : 'This email already had a dashboard account; the purchase was added to it.'}

Owner view: ${siteUrl()}/portal/admin.html`,
    };
  },
  ownerNewRequest(business, title, type, email, id) {
    return {
      subject: `New request from ${business}: ${title}`,
      text: `${business} (${email}) sent a new request.

Type: ${type}
Title: ${title}
Reference: ${id}

Open the admin view: ${siteUrl()}/portal/admin.html`,
    };
  },
  ownerNewSignup(r) {
    const business = r.business_name || '(no business name)';
    return {
      subject: `New signup: ${business}`,
      text: `A new account just signed up.\n\nBusiness: ${business}\nName: ${r.owner_first_name || ''}\nEmail: ${r.email}\nPhone: ${r.phone || ''}\nDomain: ${r.domain || ''}\nAccount type: ${r.account_type || ''}\n\nOpen the admin view: ${siteUrl()}/portal/admin.html`,
    };
  },
  // ---- Phase 2: request threads, previews, messages, files, the Portal add-on ----
  ownerRequestComment(business, email, title, body, id) {
    return {
      subject: `${business} commented: ${title}`,
      text: `${business} (${email}) wrote on "${title}":

${quote(body)}

Reply in the admin view: ${siteUrl()}/portal/admin.html#r-${id}`,
      replyTo: email,
    };
  },
  ownerPreviewApproved(business, email, title, note, id) {
    return {
      subject: `Approved by ${business}: ${title}`,
      text: `${business} (${email}) approved the preview for "${title}".${note ? `\n\nTheir note:\n${quote(note)}` : ''}

Put it live, then mark it Done: ${siteUrl()}/portal/admin.html#r-${id}`,
      replyTo: email,
    };
  },
  ownerPreviewTweaks(business, email, title, note, id) {
    return {
      subject: `Tweaks requested by ${business}: ${title}`,
      text: `${business} (${email}) asked for tweaks to the preview for "${title}":

${quote(note)}

The request is back In progress: ${siteUrl()}/portal/admin.html#r-${id}`,
      replyTo: email,
    };
  },
  ownerNewMessage(business, email, body) {
    return {
      subject: `New message from ${business}`,
      text: `${business} (${email}) sent you a message:

${quote(body)}

Reply in the admin view: ${siteUrl()}/portal/admin.html`,
      replyTo: email,
    };
  },
  // "Email me this snapshot" from the owner view. lines: key numbers; items: what needs attention.
  ownerSnapshot(lines, items) {
    const day = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    const todo = items.length
      ? items.slice(0, 15).map((i) => `- ${i.title} (${i.detail})`).join('\n') + (items.length > 15 ? `\n- and ${items.length - 15} more` : '')
      : 'Nothing needs attention.';
    return {
      subject: `Sunstead snapshot — ${day}`,
      text: `${lines.join('\n')}

Needs attention:
${todo}

Open the owner view: ${siteUrl()}/portal/admin.html`,
    };
  },
  // ---- Form forwarding (client-site Netlify Forms -> owner inbox, instantly) ----
  // fieldLines is a pre-rendered "Label: value" block built by form-forward.js.
  // opts.links (Autopilot businesses only): signed WON / LOST / JOB DONE links, added below the reply
  // line. Without them the alert is exactly what it always was.
  formLeadOwner(submitterName, fieldLines, opts) {
    const links = opts && opts.links;
    const tapBlock = links ? `

When you know how this one went, tap one:
WON: ${links.won}
LOST: ${links.lost}
JOB DONE (sends the customer a review request): ${links.done}
Won, Lost or Job done stops the automatic follow-ups.` : '';
    // The approved text (pack #9), word for word. A submission with no readable field is still
    // forwarded: an alert is never held.
    const r = pack.render('formLeadOwner', { submitter_name: pack.submitterName(submitterName), submitted_fields: fieldLines || '(the form arrived with no fields filled in)' });
    let text = tapBlock ? r.text.replace(`\n\n${pack.ALERT_FOOTER}`, `${tapBlock}\n\n${pack.ALERT_FOOTER}`) : r.text;
    // opts.noReply: the customer left no email address, so the approved "reply to this email" line
    // would be false. It is swapped for one true sentence; everything else stays the approved text.
    if (opts && opts.noReply) text = text.replace(REPLY_LINE, NO_REPLY_LINE);
    return { from: ALERT_FROM, subject: r.subject, text };
  },
  // held: 'spam' (certain spam, kept from the owner) or 'flood' (too many alerts on one form in an hour).
  formLeadCopy({ business, formName, fieldLines, test = false, known = true, why = null, noReply = false, held = null }) {
    if (held === 'spam') {
      return {
        from: ALERT_FROM,
        subject: `Held as spam: ${business || 'Unknown form'} (${formName || 'no form name'})`,
        text: `A submission on the "${formName}" form${business ? ` for ${business}` : ''} looks like spam (${why || 'spam signs'}), so it was NOT sent to the owner. It is stored as spam and not counted as a lead.

If it is a real customer after all, forward this email to the owner.

${fieldLines}`,
      };
    }
    if (held === 'flood') {
      return {
        from: ALERT_FROM,
        subject: `Lead alerts paused for an hour: ${business || 'Unknown form'} (${formName || 'no form name'})`,
        text: `The "${formName}" form${business ? ` for ${business}` : ''} is getting more submissions than the limit (${why || 'too many in an hour'}), so alerts to the owner are paused until it slows down. Nothing is lost: every submission is stored on the client's record. This note is sent once an hour while it lasts.

The submission that tripped it:

${fieldLines}`,
      };
    }
    if (test) {
      return {
        from: ALERT_FROM,
        subject: `[TEST-SWEEP] Form probe — ${business || formName || 'unknown form'}`,
        text: `Scheduled health probe (tagged TEST-SWEEP) for the "${formName}" form${business ? ` (${business})` : ''}. It was NOT forwarded to the owner.

${fieldLines}

If this email arrived, the form path works end to end. The Sweep verifies arrival within the hour; a missing probe is a Now-tier alert.`,
      };
    }
    return {
      from: ALERT_FROM,
      subject: `Form forward copy: ${business || 'Unknown form'} (${formName || 'no form name'})`,
      text: `Sunstead copy — a submission on the "${formName}" form${business ? ` for ${business}` : ''} was ${known ? 'forwarded to the owner' : `NOT forwarded: ${why || 'no owner is configured for this form. Add it in Owner view → client → Lead form routes'}`}.${known && noReply ? '\nThe customer left no email address, so the owner was told a reply will not reach them.' : ''}

${fieldLines}`,
    };
  },
  // ---- Demo phone line (Retell): one summary per answered call, to hello@ ----
  demoCallSummary(c) {
    const mins = Math.floor((c.durationMs || 0) / 60000), secs = Math.round(((c.durationMs || 0) % 60000) / 1000);
    const pretty = (p) => { const d = String(p || '').replace(/\D/g, ''); const n = d.length === 11 && d[0] === '1' ? d.slice(1) : d; return n.length === 10 ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : (p || ''); };
    const line = (label, v) => (v ? `${label}: ${v}\n` : '');
    const transcript = String(c.transcript || '').trim();
    // A five-minute call runs about 5,000 characters; the cap only guards against a runaway payload.
    const cut = transcript.length > 20000 ? `${transcript.slice(0, 20000)}\n[…transcript continues in Retell]` : transcript;
    return {
      from: ALERT_FROM,
      subject: `${c.tag === 'Complaint' ? 'COMPLAINT: ' : ''}Demo line call: ${c.name || 'caller didn’t give a name'} (${c.tag})`,
      text: `A call to the Sunstead demo line just ended.

Caller: ${c.name || 'not given'}
Phone: ${c.phone ? pretty(c.phone) : 'not given'}${c.callerId ? ` (caller ID ${pretty(c.callerId)})` : ''}
Email: ${c.email ? `${c.email}${c.emailConfirmed ? ' (spelled back and confirmed)' : ' (not confirmed)'}` : 'not given'}
What they wanted: ${c.wanted || 'not recorded'}
Tag: ${c.tag}
Duration: ${mins}m ${secs}s${c.ended ? ` (ended: ${c.ended})` : ''}
Transcript: ${c.transcriptUrl || 'not available'}

${line('Interested in', c.interest)}${line('Trade', c.trade)}${line('Town', c.town)}${line('Has a website now', c.hasWebsite)}${line('Missed calls or quote requests a week', c.missedPerWeek)}${line('One job is worth', c.jobValue)}${line('Plan talked about', c.planDiscussed)}${c.summary ? `\nSummary: ${c.summary}\n` : ''}${cut ? `\nTranscript:\n${cut}\n` : ''}
Reply to the caller by email. The agent told them Nick follows up by email; it never promises a callback.`,
    };
  },
  // ---- Front Desk (D6.3): one summary per call the client's line answers ----
  clientCallSummary(c) {
    const mins = Math.floor((c.durationMs || 0) / 60000), secs = Math.round(((c.durationMs || 0) % 60000) / 1000);
    const pretty = (p) => { const d = String(p || '').replace(/\D/g, ''); const n = d.length === 11 && d[0] === '1' ? d.slice(1) : d; return n.length === 10 ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : (p || ''); };
    const gave = c.phone && String(c.phone).replace(/\D/g, '').slice(-10) !== String(c.callerId || '').replace(/\D/g, '').slice(-10);
    return {
      subject: `${c.tag === 'New lead' ? 'New lead by phone' : 'Call answered'}: ${c.name || (c.callerId ? pretty(c.callerId) : 'caller')}`,
      text: `Hi ${c.first || 'there'},

Your Front Desk line just answered a call for ${c.business || 'your business'}.

Caller: ${c.name || 'didn\'t give a name'}
Caller ID: ${c.callerId ? pretty(c.callerId) : 'not shown'}${gave ? `\nCall back on: ${pretty(c.phone)}` : ''}${c.email ? `\nEmail: ${c.email}` : ''}
Tagged: ${c.tag}
Length: ${mins}m ${secs}s

${c.summary ? `Summary: ${c.summary}\n` : ''}${c.wanted && c.wanted !== c.summary ? `What they wanted: ${c.wanted}\n` : ''}
The full transcript is in your dashboard under Calls: ${siteUrl()}/portal/dashboard.html#/calls

— Sunstead Studio
${pack.ADDRESS}`,
    };
  },
  // ---- Monthly report (D8.1) ----
  monthlyReport(first, business, monthLabel, lines, reportId) {
    return {
      subject: `Your ${monthLabel} report${business ? ` for ${business}` : ''}`,
      text: `Hi ${first || 'there'},

Your ${monthLabel} report is ready.

${lines.join('\n')}

See the full report or download it as a PDF: ${siteUrl()}/portal/dashboard.html#/reports${reportId ? `/${reportId}` : ''}

Questions about any number? Reply to this email.

— Sunstead Studio
${pack.ADDRESS}`,
    };
  },
  ownerPaymentUnmatched(email, amount, mode) {
    return {
      subject: 'Payment needs matching to an account',
      text: `A Stripe payment (${mode}, $${(amount / 100).toFixed(2)}) came in from ${email || 'an unknown email'} and didn't match an account.

Link it in the admin view: ${siteUrl()}/portal/admin.html`,
    };
  },
  // Autopilot: something needs a person (a send gave up, a send was cut off, a missing review link,
  // an unreadable stop switch). One email per problem, to the studio inbox only.
  autopilotProblem({ title, detail, business, queued = true }) {
    return {
      subject: title,
      text: `${detail}

${queued ? 'It is in your exception queue' : 'It could not be added to your exception queue, so this email is the only record'}: ${siteUrl()}/portal/admin.html#/exceptions

To stop Autopilot${business ? ` for ${business}, or for everyone,` : ''} at once: Owner view → Fleet → Autopilot → Stop.`,
    };
  },

  // A Fleet check found something that can't wait for the digest (tier "now"). To the studio only.
  podProblem({ title, detail, pod, business, queued = true, drill = false }) {
    return {
      subject: `${drill ? '[Drill] ' : ''}${title}`,
      text: `${drill ? 'This is a drill: a failure made up on purpose to prove this alert reaches you. Nothing is wrong.\n\n' : ''}${detail}

Found by the ${pod} check${business ? ` for ${business}` : ''}.
${queued ? 'It is in your exception queue' : 'It could not be added to your exception queue, so this email is the only record'}: ${siteUrl()}/portal/admin.html#/exceptions

The check's run log, and its stop switch: ${siteUrl()}/portal/admin.html#/fleet/pods`,
    };
  },
};

module.exports = { sendEmail, deliver, watch, templates, quote, OWNER, ALERT_FROM, siteUrl };
