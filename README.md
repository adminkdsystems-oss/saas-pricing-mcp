# SaaS Public Pricing & Changelog Tracker (MCP)

Extracts strictly public **SaaS pricing tiers** and **product changelog/release updates** from any public software URL or RSS/Atom feed into clean, structured JSON for B2B competitive intelligence teams and AI agents.

## Who It's For
- **B2B Product & Competitive Intelligence Teams:** Monitor competitor pricing tiers and feature launches across multiple SaaS vendors in one lightweight run.
- **RevOps & Sales Enablement:** Keep battlecards up to date with automated changelog & pricing snapshots.
- **AI Agents (Apify MCP — `mcp.apify.com`):** Real-time SaaS pricing and release-note lookup with ISO-8601 timestamps and clean non-PII JSON.

## MCP Quick-Start
Connect this Actor to Claude Desktop, Cursor, or OpenAI Agents via `https://mcp.apify.com` using your Apify API token. Configured with `"permissions": "LIMITED_PERMISSIONS"` for safe AI-agent tool routing.

## Input Example
```json
{
  "pricingUrls": ["https://github.com/pricing", "https://linear.app/pricing"],
  "changelogUrls": ["https://github.blog/changelog/feed/"],
  "maxItems": 25
}
```

## Sample Output
```json
{
  "recordType": "pricing",
  "vendorHost": "github.com",
  "sourceUrl": "https://github.com/pricing",
  "title": "github.com — Team Plan",
  "priceMention": "$4",
  "billingCycle": "monthly",
  "publishedAt": null,
  "summary": "Team $4 per user/month",
  "itemUrl": "https://github.com/pricing",
  "fetchedAt": "2026-12-08T00:00:00.000Z"
}
```

## Pricing & Free Trial
- **Free Plan Trial:** Free-plan Apify users can run trial checks returning up to **25 records per run**.
- **Paid Plans:** Paid Apify users unlock up to **500 records per run** at **$2.00 per 1,000 records** (`saas-item`).

## Green-Zone Privacy & Security Guarantee
- **Zero logins, zero cookies, zero personal data (PII):** Uses lightweight HTTP requests to strictly public pages/feeds, enforces strict SSRF protection (IPv4/IPv6/DNS-rebinding/redirect validation), and automatically redacts accidental email addresses or phone numbers.

---
*Disclaimer: This Actor is an independent public-data integration tool and is not affiliated with, endorsed by, or sponsored by any software vendor whose public pages are queried.*

## More Live MCP Data Tools by KD Systems
All tools below are **100% Green-Zone public data**, **MCP-ready (`LIMITED_PERMISSIONS`)**, and run at **256 MB RAM**:

| Tool | Apify Store | Price / 1,000 |
| :--- | :--- | :--- |
| Public Government Grants Feed | [apify.com/kdsystems/gov-grants-mcp](https://apify.com/kdsystems/gov-grants-mcp) | $1.50 |
| SaaS Pricing & Changelog Tracker | [apify.com/kdsystems/saas-pricing-mcp](https://apify.com/kdsystems/saas-pricing-mcp) | $2.00 |
| SEC EDGAR Company Filings | [apify.com/kdsystems/sec-edgar-mcp](https://apify.com/kdsystems/sec-edgar-mcp) | $2.00 |
| Federal Register Regulatory Alerts | [apify.com/kdsystems/federal-register-mcp](https://apify.com/kdsystems/federal-register-mcp) | $2.00 |
| ClinicalTrials.gov Medical Trials | [apify.com/kdsystems/clinical-trials-mcp](https://apify.com/kdsystems/clinical-trials-mcp) | $2.00 |
| Global KYB & GLEIF LEI Screener | [apify.com/kdsystems/kyb-lei-screener-mcp](https://apify.com/kdsystems/kyb-lei-screener-mcp) | $3.50 |
| openFDA 510(k) & Recalls | [apify.com/kdsystems/openfda-regulatory-mcp](https://apify.com/kdsystems/openfda-regulatory-mcp) | $3.00 |
| USAspending Federal Contracts | [apify.com/kdsystems/usaspending-awards-mcp](https://apify.com/kdsystems/usaspending-awards-mcp) | $2.50 |
| Remote & Tech Jobs Feed | [apify.com/kdsystems/remote-jobs-mcp](https://apify.com/kdsystems/remote-jobs-mcp) | $1.20 |
| Global Real-Time News Feed | [apify.com/kdsystems/global-news-mcp](https://apify.com/kdsystems/global-news-mcp) | $0.90 |
| Fast Website-to-LLM Markdown | [apify.com/kdsystems/web-to-markdown-mcp](https://apify.com/kdsystems/web-to-markdown-mcp) | $1.20 |
