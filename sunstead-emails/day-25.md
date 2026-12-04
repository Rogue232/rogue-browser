---
template: day-25
job: Give the client their first lead number before the first month closes.
send: Day 25 of service. Use the "leads" variant when lead_count is 1 or more, the "zero leads" variant when it is 0.
approval: Automatic
cta: Leads variant, "See each lead in your portal". Zero leads variant, "See the change on your site".
variables:
  first_name: Client's first name
  business_name: Business name
  lead_count: Calls plus form requests in the first 25 days. Write "1 lead" (not "1 leads") when it is one.
  calls: Calls in the first 25 days
  forms: Form requests in the first 25 days
  top_source: Where most leads came from, in plain words ("your Google profile", "searches for 'emergency plumber'")
  report_date: Date the first monthly report goes out
  portal_url: Client's portal link
  specific_change: ONE concrete change and why, in plain words. Example, "we're putting your phone number at the top of every page on phones, because most visits are on phones and the number was below the fold"
  change_date: Date the change is live
  change_url: Link to the page with the change
  check_date: Date we'll look at the numbers again
  sender_name: Who the email is from
---

# Day 25

Zero leads shape is fixed: the number, then the one specific change, then the date we'll check again. No apology paragraph. No "these things take time."

## Leads

**Subject:** Your first 25 days: {lead_count} leads from your site

**Preview:** Here is where they came from and when your first full monthly report arrives, with what we're changing next.

```text
Hi {first_name},

{lead_count} people contacted {business_name} in your first 25 days.

{calls} called, and {forms} sent a request through your site. Most of them found you through {top_source}.

Your first full monthly report arrives on {report_date}, with what we're changing next.

[See each lead in your portal]({portal_url})

{sender_name}
```

## Zero leads

**Subject:** Your first 25 days: 0 leads, and the change we're making

**Preview:** One specific fix for {business_name}, the day it goes live, and the day we'll look at the numbers again.

```text
Hi {first_name},

0 leads came in through your site or Google profile in your first 25 days.

The change: {specific_change}. It goes live by {change_date}.

We'll check the numbers again on {check_date} and tell you what we find in your first monthly report.

[See the change on your site]({change_url})

{sender_name}
```
