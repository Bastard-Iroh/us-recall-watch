# US Recall Watch

Monitor **US FDA Food, Drug, and Medical Device enforcement recalls** plus **CPSC Consumer Product recalls** in one unified, normalized JSON feed. Built for compliance teams, retailers, e-commerce sellers, food-safety operators, and AI agents that need reliable recall alerts without managing four separate government APIs.

## Key Features

- **4 Official US Federal Recall Sources in One Run**
  - **FDA Food Enforcement** (openFDA)
  - **FDA Drug Enforcement** (openFDA)
  - **FDA Device Enforcement** (openFDA)
  - **CPSC Consumer Product Recalls** (saferproducts.gov)
- **Flexible Watchlists**: Filter by **brands**, **keywords**, **categories**, or **UPC/GTIN barcodes** using either simple quick filters or multiple named watchlists.
- **Stateful Diff Mode (`onlyNewOrChanged`)**: Persists SHA-256 recall hashes in an Apify Key-Value Store so scheduled runs (hourly, daily, or weekly) only emit and bill for **new or updated** recalls.
- **Fast & Lightweight**: Pure HTTP/JSON with zero headless browser overhead (runs comfortably in 128–256 MB RAM).
- **Optional openFDA API Key**: Works out of the box in keyless mode (1,000 FDA requests/day), or supply your own free openFDA API key for up to 120,000 requests/day.

## Use Cases

- **Retail & E-Commerce Compliance**: Automatically monitor UPCs and brand watchlists to pull recalled products from shelves or storefronts fast.
- **Food Safety & Restaurant Operations**: Track FDA Class I/II/III food recalls for ingredients, allergens, or suppliers.
- **Supply Chain & Quality Assurance**: Feed normalized JSON recall records into Slack, email, Zapier, Make, n8n, or internal databases via Apify webhooks.
- **AI Agents & MCP Workflows**: Query structured US recall data with predictable per-event pricing and strict spending-cap support.

## Input Configuration

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `sources` | `string[]` | All 4 sources | Choose from `fda_food`, `fda_drug`, `fda_device`, `cpsc`. |
| `lookbackDays` | `integer` | `30` | Past days to scan when `startDate` is omitted. |
| `startDate` / `endDate` | `string` | Last 30 days | Optional `YYYY-MM-DD` date bounds. |
| `brands` | `string[]` | `[]` | Quick brand/firm filter (case-insensitive). |
| `keywords` | `string[]` | `[]` | Quick product/hazard keyword filter (e.g., `"listeria"`, `"battery"`). |
| `upcs` | `string[]` | `[]` | Quick UPC/GTIN barcode filter. |
| `watchlists` | `object[]` | `[]` | Multiple named watchlists (`name`, `brands`, `keywords`, `categories`, `upcs`). |
| `onlyNewOrChanged` | `boolean` | `true` | Emit only new or changed recalls using Key-Value Store state (paid plans only). |
| `stateStoreName` | `string` | `"us-recall-watch-state"` | Named Key-Value Store for persisting diff hashes across runs. |
| `stateKey` | `string` | `"RECALL_STATE"` | Key inside the state store. |
| `maxRecords` | `integer` | `100` | Max matching records per run (capped at 25 for free-plan users). |
| `openFdaApiKey` | `string` (secret) | `""` | Optional user-supplied openFDA API key. |
| `includeRaw` | `boolean` | `false` | Include raw source JSON in each item's `raw` field. |

### Example Input (Multi-Watchlist Scheduled Diff Monitor)

```json
{
  "sources": ["fda_food", "fda_drug", "fda_device", "cpsc"],
  "lookbackDays": 14,
  "watchlists": [
    {
      "name": "Food Allergens",
      "categories": ["fda_food"],
      "keywords": ["peanut", "milk", "listeria", "salmonella"]
    },
    {
      "name": "Kids & Home Safety",
      "categories": ["cpsc"],
      "keywords": ["stroller", "crib", "battery", "choking"]
    }
  ],
  "onlyNewOrChanged": true,
  "maxRecords": 200
}
```

## Output Format

Each item in the dataset follows a unified, normalized JSON schema:

```json
{
  "source": "fda_food",
  "sourceAgency": "FDA",
  "recallId": "fda_food:F-0123-2026",
  "recallNumber": "F-0123-2026",
  "eventId": "95123",
  "title": "Example Foods LLC: Organic Granola Bars, 12 oz boxes...",
  "productDescription": "Organic Granola Bars, 12 oz boxes, Best By 2027-01-15.",
  "recallingFirm": "Example Foods LLC",
  "classification": "Class I",
  "hazard": "Undeclared peanuts.",
  "status": "Ongoing",
  "recallInitiationDate": "2026-12-01",
  "reportDate": "2026-12-10",
  "distributionPattern": "Nationwide retail distribution in the United States.",
  "reasonForRecall": "Undeclared peanuts.",
  "upcs": ["012345678905"],
  "matchedWatchlists": ["Food Allergens"],
  "url": "https://www.accessdata.fda.gov/scripts/ires/index.cfm?Event=95123",
  "changeType": "new",
  "contentHash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "fetchedAt": "2026-12-23T06:00:00.000Z",
  "raw": null
}
```

A `RUN_SUMMARY` JSON record is also written to the default Key-Value Store after every run with source counts, watchlists checked, and records emitted.

## Pay-Per-Event Pricing

This Actor uses transparent **Pay-Per-Event (PPE)** pricing with the same flat rates across all Apify plan tiers:

| Event | Price (USD) | When Charged |
| --- | --- | --- |
| Actor start (`apify-actor-start`) | `$0.00005` | Once per run (platform default start event; covers startup compute). |
| `watchlist-check` | `$0.005` | Once per watchlist evaluated per run (even if 0 new recalls match). |
| `recall-record` | `$0.003` | Once per new or updated recall record written to the dataset. |

User spending limits (`maxTotalChargeUsd`) are strictly respected — the Actor stops cleanly as soon as your per-run budget is reached.

## Free-Plan User Limits

Users on the **Apify Free plan** can test US Recall Watch with a preview limited to:

- **Maximum 25 recall records per run**
- **Saved diff watchlists (`onlyNewOrChanged`) disabled** (each free run returns a stateless preview)

Upgrade to any paid Apify plan to unlock full result counts and stateful diff monitoring across scheduled runs.

## Data Sources & Attribution

- **FDA Recall Data**: Sourced from the U.S. Food and Drug Administration's **openFDA** API (`api.fda.gov`, CC0 1.0 Public Domain). *Disclaimer: Do not rely on openFDA to make decisions regarding medical care. Always speak to your health provider about the risks and benefits of FDA-regulated products.*
- **CPSC Recall Data**: Sourced from the **U.S. Consumer Product Safety Commission (CPSC)** Recalls API (`saferproducts.gov`). Credited to CPSC per CPSC public-information reuse guidelines.

## Maintainer

Built and maintained by **Dylan Hersch**.
