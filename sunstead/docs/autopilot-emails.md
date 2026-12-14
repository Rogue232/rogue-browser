# Autopilot: the four emails a lead receives

Status: **waiting for the owner's approval.** These four texts are not in the client email pack
(`docs/email-pack-v3.6.md` covers Sunstead's emails to its own clients). They go to a client's
customers, in the client's name, so they need their own sign-off before Autopilot is sold.

The code (`leadTemplates` in `netlify/lib/autopilot.js`) must match this file word for word:
`tests/autopilot-activation.test.js` fails when they differ. To change a text, change it here and in
the code in the same commit.

## How each one is sent

- **From:** the business's name, at Sunstead's alerts address.
- **Reply-to:** the business owner's email, so a reply reaches the owner directly.
- **Email only.** No text message is ever sent.
- **Placeholders:** `{first name}` is the lead's first name, `{business}` the business's name,
  `{service}` what they asked about, `{owner first name}` the owner's first name, `{stop link}` the
  lead's own signed link, `{review link}` the business's Google review link.
- **When something is missing:** no first name gives "Hi,". No service drops " about {service}".
  No owner first name signs with the business's name alone. No review link means no review request
  is sent and the owner's exception queue says so.
- **The footer** names who the email was sent for, who sent it and Sunstead's mailing address.
- **The stop link** is under the two follow-ups only. One press stops the follow-ups for that
  request. It works even while Autopilot is stopped or switched off.

## 1. Instant reply

Sent within a minute of the request.

Subject: `We got your request`

```
Hi {first name},

Thanks for contacting {business}. We got your request about {service} and we'll get back to you about it.

If there's anything to add, like photos, measurements or a good time to reach you, reply to this email.

{owner first name}
{business}

--
Sent for {business} by Sunstead Studio, 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
```

## 2. Day 2 follow-up

Sent on day 2, in business hours in the business's time zone, unless the job was marked won or
lost, the lead replied, or the lead stopped follow-ups.

Subject: `Following up on your request`

```
Hi {first name},

Following up on the request you sent {business} about {service}. If you still need it done, reply to this email and we'll take it from there.

{owner first name}
{business}

Don't want follow-ups about this request? Stop them here:
{stop link}

--
Sent for {business} by Sunstead Studio, 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
```

## 3. Day 7 follow-up

Sent on day 7 under the same rules. It is the last one.

Subject: `One last follow-up on your request`

```
Hi {first name},

Checking in one last time about your request about {service}. If you still need it done, reply to this email. If it's already sorted, there's nothing you need to do, and this is the last follow-up you'll get from us about it.

{owner first name}
{business}

Don't want follow-ups about this request? Stop them here:
{stop link}

--
Sent for {business} by Sunstead Studio, 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
```

## 4. Review request

Sent once, when the owner presses JOB DONE in the lead alert. Every customer whose job is marked
done gets the same request: there is no filtering by who is likely to leave a good review.

Subject: `Thanks for choosing {business}`

```
Hi {first name},

Thanks for choosing {business}. If you have a minute, a Google review helps other people find us:
{review link}

{owner first name}
{business}

--
Sent for {business} by Sunstead Studio, 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
```

## Open questions for the owner and the lawyer

1. The footer and the stop line are new wording (Dec 14, 2026). Approve or change them.
2. The footer carries Sunstead's mailing address. Whether the client's own postal address should be
   there instead, or as well, is a question for the lawyer.
3. The instant reply and the review request carry no stop link: each is one email about the
   customer's own request or finished job. The lawyer should confirm that reading.
4. A late follow-up is skipped, never sent late: the instant reply after 1 day, a follow-up after 3
   days. Change the limits if they feel wrong.
