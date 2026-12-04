---
template: monthly-report
job: Give the client last month's lead number and what we're doing next.
send: The first business day of each month, covering the last full calendar month. Use the "leads" variant when lead_count is 1 or more, the "zero leads" variant when it is 0.
approval: Automatic
cta: Leads variant, "See every lead in your portal". Zero leads variant, "See the change on your site".
length: May run longer than 125 words. The first line is always the lead number.
variables:
  first_name: Client's first name
  business_name: Business name
  month: The month being reported ("November")
  lead_count: Calls plus form requests in the month. Write "1 lead" when it is one.
  comparison: One short sentence against last month ("Up from 9 in October." / "Same as October." / "Down from 14 in October."). Leave out in the first report.
  calls: Calls in the month
  forms: Form requests in the month
  top_source: Where most leads came from, in plain words
  work_done: One to three short lines on what we changed this month, each a plain sentence
  next_change: The one thing we're working on next month and why
  portal_url: Client's portal link
  visits: Site visits in the month
  profile_views: Google profile views in the month
  specific_change: ONE concrete change and why, in plain words
  change_date: Date the change is live
  change_url: Link to the page with the change
  check_date: Date we'll look at the numbers again
  sender_name: Who the email is from
---

# Monthly report

The first line of every version is the lead number. Zero leads shape is fixed: the number, then the one specific change, then the date we'll check again. No apology paragraph. No "these things take time."

## Leads

**Subject:** {month} report: {lead_count} leads from your site and Google

**Preview:** Where they came from, what we changed for {business_name} this month, and the one thing we're working on next.

```text
{lead_count} leads in {month}. {comparison}

Hi {first_name}, here's the month for {business_name}.

Calls: {calls}
Form requests: {forms}
Most came from: {top_source}

What we did this month
{work_done}

What's next
{next_change}

[See every lead in your portal]({portal_url})

{sender_name}
```

## Zero leads

**Subject:** {month} report: 0 leads, and the change we're making

**Preview:** {visits} people visited your site in {month}. Here is the one fix we're making for {business_name} and when we'll check again.

```text
0 leads in {month}.

Hi {first_name}. {visits} people visited your site and {profile_views} saw your Google profile, but none of them called or sent a request.

The change: {specific_change}. It goes live by {change_date}.

We'll check the numbers again on {check_date}, and your next report will show what moved.

[See the change on your site]({change_url})

{sender_name}
```
