// Account-security emails: a sign-in pause, two-step sign-in turned on or off, a backup code used, a
// password or email change, account deletion. They go to the account's own address from the alerts
// address, so a Fleet Pause never holds them (a security notice that waits is no use). Plain text, no
// links that sign anyone in. Sending never throws: the action it reports has already happened.
const { sendEmail, ALERT_FROM, siteUrl } = require('./email');

const TZ = 'America/New_York';
const when = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso));
const day = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(iso));
const site = () => (typeof siteUrl === 'function' ? siteUrl() : 'https://sunsteadstudio.com');
const { ADDRESS } = require('./email-pack'); // the studio's mailing address, on every client email
const SIGN = `\n\nQuestions? Reply to this email.\n\nSunstead Studio\n${ADDRESS}`;

const templates = {
  paused({ until, minutes }) {
    return {
      subject: 'Sign-in paused on your Sunstead account',
      text: `Someone, maybe you, typed the wrong password or code for your Sunstead client portal several times. To protect your account, sign-in is paused for ${minutes}, until ${when(until)}.

If it was you: wait, then try again, or reset your password from the sign-in page (${site()}/portal/).
If it wasn't you: nobody got in. Turning on two-step sign-in (Account, then Security) means a password alone can never open your account.${SIGN}`,
    };
  },
  mfaOn() {
    return {
      subject: 'Two-step sign-in is on for your Sunstead account',
      text: `Two-step sign-in is now on. Signing in to your client portal takes your password and a 6-digit code from your authenticator app.

Keep your 10 backup codes somewhere safe: each one gets you in once if you lose your phone.

If you didn't do this, reply to this email right away.${SIGN}`,
    };
  },
  mfaOff() {
    return {
      subject: 'Two-step sign-in was turned off',
      text: `Two-step sign-in was turned off for your Sunstead client portal. Signing in now takes only your password.

If you didn't do this, reset your password from the sign-in page (${site()}/portal/) and reply to this email.${SIGN}`,
    };
  },
  backupUsed({ left }) {
    return {
      subject: 'A backup code was used on your Sunstead account',
      text: `A backup code was just used to sign in to your client portal, and the old authenticator was removed. Set up two-step sign-in again on your new phone: the portal walks you through it right after sign-in.${left != null ? `\n\nYour remaining backup codes stopped working with the old authenticator. You get 10 new ones when you set it up again.` : ''}

If you didn't do this, reply to this email right away.${SIGN}`,
    };
  },
  passwordChanged() {
    return {
      subject: 'Your Sunstead password was changed',
      text: `The password for your Sunstead client portal was just changed.

If you didn't do this, reset it from the sign-in page (${site()}/portal/) and reply to this email.${SIGN}`,
    };
  },
  emailChangeRequested({ to }) {
    return {
      subject: 'Your Sunstead sign-in email is changing',
      text: `Someone signed in to your client portal asked to change its sign-in email to ${to}. It changes once that address confirms it.

If you didn't do this, reply to this email right away.${SIGN}`,
    };
  },
  deletionScheduled({ business, planEndsAt, exportUntil, deleteAfter, hadPlan }) {
    return {
      subject: 'Your Sunstead account is scheduled for deletion',
      text: `We received your request to delete the Sunstead account${business ? ` for ${business}` : ''}.

What happens now:
${hadPlan ? `- Your plan is cancelled. Your website stays online and nothing more is charged until ${day(planEndsAt)}, the end of the period you've paid for.\n` : ''}- You can still sign in and download your leads and call records (Account, then Your data) until ${day(exportUntil)}.
- On ${day(deleteAfter)} we delete your account, leads, call records and uploaded files. Billing and tax records are kept for 7 years, as the law requires.
- Your domain is yours: we'll transfer it back to you free, as the Terms say.

Changed your mind? Cancel the deletion from Account, then Your data, or reply to this email before ${day(deleteAfter)}.${SIGN}`,
    };
  },
  deletionCancelled() {
    return {
      subject: 'Your Sunstead account deletion is cancelled',
      text: `You cancelled the deletion of your Sunstead account. Nothing will be deleted.${SIGN}`,
    };
  },
  deletionDone({ business }) {
    return {
      subject: 'Your Sunstead account has been deleted',
      text: `As you asked, we've deleted the Sunstead account${business ? ` for ${business}` : ''}: the account, its leads, call records and uploaded files. Billing and tax records are kept for 7 years, as the law requires, and then deleted.

Thank you for working with us.

Sunstead Studio
${ADDRESS}`,
    };
  },
};

async function notify(to, name, data = {}) {
  if (!to || !templates[name]) return false;
  try {
    await sendEmail({ to, from: ALERT_FROM, ...templates[name](data) });
    return true;
  } catch (e) {
    console.error('[security-email]', name, e.message);
    return false;
  }
}

module.exports = { notify, templates, when, day };
