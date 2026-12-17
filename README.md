# Australian Business Grants & Rebates Intelligence (Federal + All States/Territories)

Extract live **Open**, **Coming soon**, and **Closed** Australian government business grants, rebates, subsidies, loans, and tax benefits across **Federal, NSW, VIC, QLD, WA, SA, TAS, ACT, and NT** directly from [business.gov.au](https://business.gov.au/grants-and-programs).

- **Live Free Web Matcher:** [danielneuron.github.io/au-business-grants-actor](https://danielneuron.github.io/au-business-grants-actor/) (auto-updated daily via GitHub Actions)
- **Pro Excel Workbook + Application Tracker ($29 USD):** Formula-driven 4-sheet `.xlsx` + CSV + JSON bundle on [Polar.sh](https://polar.sh/danielneuron)

---

## Why Use This Actor Instead of GrantConnect-Only Scrapers?

Existing grant scrapers only index historical federal *awards* on GrantConnect. Small businesses, startups, accountants, and AI agents actually need **currently open funding, rebates, subsidies, and loans** across **all 8 Australian States & Territories plus Commonwealth programs** — complete with parsed AUD amounts, Sydney-timezone closing countdowns, eligibility bullets, direct external Apply links, and agency contact details.

## Key Capabilities

- **HTTP-First Architecture (~2s base run, $0 proxy cost):** Queries the live `business.gov.au` search index cleanly without headless browser overhead.
- **Zero Duplicate Index Bug:** Deduplicates master vs. web index entries automatically and normalizes closing dates strictly in `Australia/Sydney` time.
- **Rich Filtering:** Filter by search keywords, grant status (`Open`, `Coming soon`, `Closed`), Australian state/territory, support type (`Funding`, `Subsidies and rebates`, `Tax benefits`, `Loan`, `Advice and mentoring`, `Sponsorship`), entity structure (`Company`, `Sole trader`, `Partnership`, `Trust`, `Not for profit`), trading age, ANZSIC industry, business objective (including `Artificial intelligence (AI)`), minimum/maximum AUD funding, and `closingWithinDays`.
- **Optional Detail Enrichment (`enrichDetails: true`):** Fetches each matching `business.gov.au` guide page to extract the direct external **Apply URL**, agency **contact emails/phones**, and last-updated date.

---

## Pay-Per-Event Pricing (Apify Store)

| Event | Description | Price (USD) |
| :--- | :--- | ---: |
| `actor-start` | Charged once per Actor run | `$0.005` |
| `grant-record` | Per unique Australian grant/rebate pushed to dataset | `$0.005` |
| `grant-detail-enriched` | Per grant page enriched with Apply URL & contacts (`enrichDetails=true`) | `$0.010` |

---

## Sample JSON Output

```json
{
  "id": "example-grant-id",
  "slug": "202627-supporting-women-in-business-grants-nsw",
  "title": "2026-27 Supporting Women in Business Grants NSW",
  "status": "Open",
  "jurisdiction": "New South Wales",
  "states": ["New South Wales"],
  "supportType": "Funding",
  "objectives": ["Support for women in business", "Training and learning new skills"],
  "businessTypes": ["Company"],
  "fundingSummary": "4 payments of $100,000 over 4 financial years (2026/27 to 2029/30).",
  "minFundingAud": 100000,
  "maxFundingAud": 100000,
  "closingDateIso": "2027-01-11",
  "daysUntilClose": 25,
  "isOngoing": false,
  "sourceUrl": "https://business.gov.au/grants-and-programs/202627-supporting-women-in-business-grants-nsw",
  "applyUrl": "https://www.nsw.gov.au/grants-and-funding/2026-27-supporting-women-business-grants",
  "contactEmails": ["wnswgrants@tco.nsw.gov.au"],
  "contactPhones": [],
  "lastUpdated": "10 December 2026"
}
```

---

## AI Agent & MCP Integration (`mcp.apify.com`)

Connect this Actor directly to **Claude, Claude Code, Cursor, Windsurf, or n8n AI Agents** through Apify's Model Context Protocol endpoint (`https://mcp.apify.com`) so your agent can query live Australian business grants filtered by state, entity type, and closing window on demand.

```json
{
  "query": "AI",
  "statuses": ["Open"],
  "states": ["Victoria"],
  "businessTypes": ["Company"],
  "enrichDetails": true,
  "maxResults": 25
}
```

## Local CLI & Pro Excel Pack

```bash
npm install
npm test
npm run export-snapshot
```

Looking for the pre-built **4-sheet Pro Excel Workbook + Application Tracker** (ready for Excel & Google Sheets with dynamic `TODAY()` countdowns and clickable Apply Portal links)? Get the instant `.zip` pack on [Polar.sh](https://polar.sh/danielneuron).
