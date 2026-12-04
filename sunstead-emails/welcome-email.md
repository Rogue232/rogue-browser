---
template: welcome-email
job: Get a new client to start their Google profile.
send: The day the client signs up, when they do NOT have a Google profile yet. If they already have one, send welcome-email-has-gbp.md instead.
approval: Automatic
cta: Start your Google profile (about 10 minutes), linking to the kit. Never paste the kit steps into the email.
variables:
  first_name: Client's first name
  business_name: Business name as it will appear on Google
  preview_date: Date the client will see the first version of their site
  gbp_kit_url: Link to the Google profile kit
  plan_name: The client's plan
  monthly_rate: The client's locked monthly rate, from their record. Never type a number here.
  sender_name: Who the email is from
---

# Welcome (no Google profile yet)

**Subject:** Welcome to Sunstead: your first step takes 10 minutes

**Preview:** We're building your site now. The one thing we need from you is a Google profile, and the kit walks you through it.

```text
Hi {first_name},

Welcome to Sunstead. We're building your site now, and you'll see a first version by {preview_date}.

The one thing we need from you is a Google profile. It's what puts {business_name} on Google Maps and in local search, and it's where most new calls start.

[Start your Google profile (about 10 minutes)]({gbp_kit_url})

The kit walks you through every screen. When you finish, we'll link the profile to your new site.

Your plan: {plan_name}, {monthly_rate} a month.

{sender_name}
```
