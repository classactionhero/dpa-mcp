# Pricing: Down Payment Assistance Matching MCP

Payer: lenders and realtors, per seat. The homebuyer never pays and is
never the customer. This is a RESPA safe data product: published program
facts and rule based matching only, no lender steering, no referrals to
specific lenders, no lending advice in any tier.

## Tiers

- Free (anonymous): 25 tool calls per day, shared fleet free API key
  signup raises this to 1,000 calls per day. For evaluation only.
- Pro seat: $49 per seat per month. For individual loan officers and
  realtors. Full match, search, detail and stacking tools, dataset
  refresh notes, email support.
- Team: $199 per month for up to 5 seats ($39.80 per seat), then $39
  per additional seat. For brokerage and lender branch teams. Adds a
  shared usage view and priority refresh requests for local programs.
- B2B platform license: $499 per month. For lender platforms, CRMs and
  loan officer tooling that embed the MCP server or its dataset feed
  for their own users. Includes commercial redistribution of program
  facts inside the licensee product, quarterly field re verification,
  and a named contact. See LICENSE-OFFER.md.
- Enterprise: custom. Bulk seats, SSO, invoice billing, custom refresh
  cadence for named states.

## Why this price holds

About 2,000 US down payment assistance programs exist with published
rules and, at launch, no MCP native supply. One closed dataset vendor
(Down Payment Resource) sells the underlying data off MCP. A loan
officer who finds one extra fundable buyer per quarter covers a year of
Pro seats. Pricing is per seat because the value lands per producer:
each loan officer or agent runs their own buyer pipeline.

## Guardrails

- No per borrower fees, ever. Charging the borrower would change the
  compliance shape of the product.
- No paid placement: program ranking is rule based only and is never
  sold. No lender is featured, ranked or referred.
- Every payload carries the not advice notice at every tier.
