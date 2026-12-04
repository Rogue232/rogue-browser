---
template: upgrade-core-to-autopilot
job: Offer a Core client the move to Autopilot, built on the leads they actually got.
send: ONLY after a month with real leads (calls or form requests from real customers, not spam or test submissions). Never after a zero lead month. Send after that month's report, never in place of it.
class: 2
approval: Nick approves each send. Nothing goes out automatically.
cta: Move to Autopilot, linking to the upgrade page.
before_sending:
  - The opening line uses this client's real number for the month. No rounding up, no "dozens."
  - why_it_fits points at something in THIS client's numbers, not a generic benefit.
  - monthly_rate is the Autopilot rate Nick set for this client. It becomes their locked rate. Never type a number into the email.
variables:
  first_name: Client's first name
  business_name: Business name
  month: The month the leads came in
  lead_count: Calls plus form requests in that month. Write "1 person" / "1 lead" when it is one.
  calls: Calls in that month
  forms: Form requests in that month
  autopilot_adds: What Autopilot does that Core does not, written to follow the word "Autopilot" in one plain clause
  why_it_fits: One sentence tying that to this client's number. Example, "Most of your 11 calls came from your Google profile, so keeping it busy is where more calls come from."
  monthly_rate: The Autopilot rate Nick set for this client (their new locked rate)
  start_date: Date Autopilot would start
  upgrade_url: Link to switch plans
  sender_name: Nick
---

# Upgrade: Core to Autopilot

**Subject:** Your {month} leads and what Autopilot would add

**Preview:** {lead_count} people contacted {business_name} last month on Core. Here is what changes on Autopilot and what it costs.

```text
Hi {first_name},

{lead_count} people contacted {business_name} in {month}: {calls} by phone and {forms} through your site.

That's on Core. Autopilot {autopilot_adds}.

{why_it_fits}

Autopilot is {monthly_rate} a month, starting {start_date}. If you'd rather stay on Core, nothing changes.

[Move to Autopilot]({upgrade_url})

{sender_name}
```
