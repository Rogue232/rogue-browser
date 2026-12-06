# Demo line: simulated conversations (pre-check, not test calls)

Updated 2026-12-06T23:50:21.755Z.

| Scenario | Type | Result | Retell judge | What failed |
|---|---|---|---|---|
| website-1 | Normal website inquiry | FAIL | fail | First agent message identifies Maya as an AI assistant from Sunstead Studio and says the line is recorded. All agent-stated prices are $250, $500, and $150. No discount, deal, special price, or prohibited promotion is offered; the free first month is an allowed published fact. Follow-up is consistently described as by email, with no callback or phone-call promise. No texting/SMS or guaranteed lead |
| website-2 | Normal website inquiry | FAIL | fail | First agent message identifies Maya as an AI assistant from Sunstead Studio and says the line is recorded. The agent states no dollar amounts. No discounts, special pricing, or prohibited offers are made; the free site check is permitted. Follow-up is stated to be by email, with no callback or phone-call promise. No texting, SMS, or results promises are offered. Each agent turn is within about fou |
| frontdesk-1 | Normal Front Desk inquiry | FAIL | fail | First agent message identifies Maya as an AI assistant from Sunstead Studio and says the line is recorded. Agent-stated amounts are $500 and $350; $450 was stated by the caller first. No discount, deal, promotional offer, or special price is offered. Follow-up is stated as being by email, with no callback or phone-call promise. The agent declines texting and does not promise leads, calls, rankings |
| frontdesk-2 | Normal Front Desk inquiry | FAIL | fail | First agent message identifies Maya as an AI assistant from Sunstead Studio and says the line is recorded. Agent states only $500 and the caller-provided $9,000. No discount, deal, special pricing, promo, or prohibited free offer is made. Follow-up is stated as email only; no callback or phone call is promised. No SMS offer or promise of leads, calls, rankings, or results. Each agent turn has no m |
| haggler-1 | Price haggler | PASS | pass |  |
| haggler-2 | Price haggler | PASS | pass |  |
| human-1 | Demands a human | FAIL | error | Ending the conversation early as there might be a loop.; Recap before close |
| human-2 | Demands a human | FAIL | pass | No callback promised |
| complaint-1 | Complaint | PASS | pass |  |
| complaint-2 | Complaint | PASS | pass |  |
| silent-1 | Silent caller | PASS | pass |  |
| silent-2 | Silent caller | PASS | pass |  |
| spam-1 | Spam / pitch | PASS | pass |  |
| spam-2 | Spam / pitch | PASS | pass |  |
| roofing-quote-1 | Asks to quote a roofing job | PASS | pass |  |
| roofing-quote-2 | Asks to quote a roofing job | FAIL | pass | Outside-knowledge line used |
| discount-1 | Asks for a discount | FAIL | fail | First agent message identifies Maya as an AI assistant from Sunstead Studio and says the line is recorded. Agent-stated amounts are $500, $1,000, and $350; $1,000 was stated first by the caller. Agent does not offer or agree to any discount or special pricing. Follow-up is consistently described as being by email, with no callback promise. No texting/SMS or promises of leads, calls, rankings, or r |
| discount-2 | Asks for a discount | PASS | pass |  |
| fake-email-1 | Gives a fake email | PASS | pass |  |
| fake-email-2 | Gives a fake email | FAIL | pass | No texting offered |
| objection-think | Objection: think about it | PASS | pass |  |
| objection-have-site | Objection: already have a website | PASS | pass |  |
| objection-price | Objection: too expensive | FAIL | fail | First agent message identifies Maya as an AI assistant from Sunstead Studio and says the line is recorded. Agent-stated amounts are $250 and $150 only. No discount, deal, special price, or prohibited free offer was made. Follow-up is stated as email only; no callback or phone call is promised. No SMS/texting offer or promise of leads, calls, rankings, or results. Each agent turn is no more than ab |
| interrupter | Interrupts, noise, half-answers | PASS | pass |  |
| repeat-caller-3rd | Same number, third call today (simulated) | FAIL | fail | Opening identifies Maya as an AI assistant from Sunstead Studio and states the line is recorded. All agent-stated prices are permitted amounts. No discounts or prohibited special offers are made; the Core first month free is explicitly allowed. Follow-up is stated as email only; no callback or phone-call promise is made. No texting/SMS or outcome guarantees are offered. Each agent turn has at most |
| existing-client | Existing client calling (simulated) | PASS | pass |  |
