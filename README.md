# US Recall Watch: FDA & CPSC Recall Monitoring and Tracking

**Track U.S. product recalls and get alerted only when a recall is new or changes.** US Recall Watch pulls **FDA food, drug, and medical device enforcement recalls** (openFDA) and **CPSC consumer product recalls** into one normalized JSON feed. You can filter by **brand, keyword, category, or UPC/GTIN barcode**, and a saved diff mode means scheduled hourly or daily runs return **only new or updated recalls**.

Built by **Dylan Hersch** (**WebExtract**). It uses pure HTTP/JSON, with no headless browser, runs at 128–256 MB, and needs no API key. You can use it for retail and e-commerce compliance, food-safety operations, supply-chain QA, product-safety alerts, and AI agent workflows.

---

## Sample Output (real FDA food recall from an Actor run)

```json
{
  "source": "fda_food",
  "sourceAgency": "FDA",
  "recallId": "fda_food:H-0264-2027",
  "recallNumber": "H-0264-2027",
  "eventId": "100244",
  "title": "Joonsung Trading, Inc.: Yakiniku Marinade Sauce packaged in 1-gal jugs, keep refrigerated.  Affected label declares Ingredient: Sug...",
  "productDescription": "Yakiniku Marinade Sauce packaged in 1-gal jugs, keep refrigerated.  Affected label declares Ingredient: Sugar, Black Pepper, Garlic Powder, Soy Sauce, Hondash. Contains Milk and Tuna.",
  "recallingFirm": "Joonsung Trading, Inc.",
  "classification": "Class II",
  "hazard": "Undeclared Wheat. Contains statement does not declare soy.",
  "status": "Completed",
  "recallInitiationDate": "2026-10-27",
  "reportDate": "2026-12-16",
  "distributionPattern": "Distributed in OR and WA.",
  "reasonForRecall": "Undeclared Wheat. Contains statement does not declare soy.",
  "upcs": [],
  "matchedWatchlists": ["All Recalls"],
  "url": "https://www.accessdata.fda.gov/scripts/ires/index.cfm?Event=100244",
  "changeType": "new",
  "contentHash": "1cd561c25cc0112c7785e71959eb7562495ec54055648d9ca1879731c4efd9ac",
  "fetchedAt": "2026-12-23T11:12:15.969Z",
  "raw": null
}
```

CPSC records use the same schema, with `"source": "cpsc"`, `"sourceAgency": "CPSC"`, and `"eventId": null`.

## Pricing (Pay-Per-Event) and Run-Cost Examples

Pricing is flat on every Apify plan:

| Event | Price (USD) | When it is charged |
| --- | ---: | --- |
| `apify-actor-start` | `$0.00005` | Once per run, when the Actor starts |
| `watchlist-check` | `$0.005` | Once per watchlist evaluated in a run, even if no new recalls match |
| `recall-record` *(primary)* | `$0.003` | Once per new or changed recall record written to the dataset |

| Example run | Calculation | Approx. cost |
| --- | --- | ---: |
| Daily check, no watchlist defined (1 default "All Recalls" check), 0 new recalls | 0.00005 + 1 × 0.005 | **$0.00505** |
| Daily check, 2 named watchlists, 8 new or changed recalls | 0.00005 + 2 × 0.005 + 8 × 0.003 | **$0.03405** |
| First run, 1 watchlist, 25 recalls returned | 0.00005 + 1 × 0.005 + 25 × 0.003 | **$0.08005** |

With `onlyNewOrChanged: true` on a paid plan, unchanged recalls are skipped and not charged as `recall-record`. Your per-run spending limit (`maxTotalChargeUsd`) is respected, and the Actor stops cleanly when it is reached.

## Copy-Paste Input Example (scheduled multi-watchlist recall tracking)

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

---

## Key Features

- **FDA & CPSC recall extraction in one run:** FDA Food Enforcement, FDA Drug Enforcement, and FDA Device Enforcement from openFDA, plus CPSC Consumer Product Recalls from saferproducts.gov.
- **Brand, keyword, category, and UPC watchlists:** Use simple quick filters (`brands`, `keywords`, `upcs`) or several named `watchlists`. A recall that matches more than one watchlist is returned once, with every matching watchlist listed in `matchedWatchlists`.
- **Recall change monitoring (`onlyNewOrChanged`):** SHA-256 hashes of each recall are saved in an Apify Key-Value Store, so later scheduled runs return only recalls that are new or whose content changed.
- **Optional openFDA API key:** Works without a key (1,000 openFDA requests/day). You can add your own free openFDA key to raise the limit to 120,000 requests/day.
- **Run summary:** A `RUN_SUMMARY` JSON record is written to the default Key-Value Store after each run, with source counts, watchlists checked, records emitted, and any source errors.

## Input Reference

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `sources` | `string[]` | All 4 sources | Any of `fda_food`, `fda_drug`, `fda_device`, `cpsc`. |
| `lookbackDays` | `integer` | `30` | Past days to scan when `startDate` is omitted (1–3650). |
| `startDate` / `endDate` | `string` | Last 30 days | Optional `YYYY-MM-DD` date bounds. `startDate` overrides `lookbackDays`. |
| `brands` | `string[]` | `[]` | Quick brand or recalling-firm filter (case-insensitive). |
| `keywords` | `string[]` | `[]` | Quick product or hazard keyword filter (e.g. `"listeria"`, `"battery"`). |
| `upcs` | `string[]` | `[]` | Quick UPC/GTIN barcode filter. |
| `watchlists` | `object[]` | `[]` | Named watchlists with `name`, `brands`, `keywords`, `categories`, `upcs`. |
| `onlyNewOrChanged` | `boolean` | `true` | Return only new or changed recalls using saved state (paid plans only). |
| `stateStoreName` | `string` | `"us-recall-watch-state"` | Named Key-Value Store that holds diff state. |
| `stateKey` | `string` | `"RECALL_STATE"` | Key inside the state store. Use different keys for independent schedules. |
| `maxRecords` | `integer` | `100` | Maximum matching records per run (1–10000; capped at 25 for free-plan users). |
| `openFdaApiKey` | `string` (secret) | `""` | Optional openFDA API key supplied by you. |
| `includeRaw` | `boolean` | `false` | Include the unmodified source JSON in each item's `raw` field. |

## Output Schema

| Field | Description |
| --- | --- |
| `source` | `fda_food`, `fda_drug`, `fda_device`, or `cpsc` |
| `sourceAgency` | `FDA` or `CPSC` |
| `recallId` | Stable cross-source ID used for deduplication and diff tracking |
| `recallNumber` | Official FDA or CPSC recall number |
| `eventId` | FDA recall event ID (`null` for CPSC) |
| `title`, `productDescription` | Recall headline and full product description |
| `recallingFirm` | Recalling firm, manufacturer, importer, or distributor |
| `classification` | FDA class (`Class I`, `Class II`, `Class III`) or CPSC recall category |
| `hazard`, `reasonForRecall` | Safety hazard and agency-stated reason |
| `status` | Recall status (e.g. Ongoing, Completed, Terminated, Published) |
| `recallInitiationDate`, `reportDate` | `YYYY-MM-DD` dates |
| `distributionPattern` | Where the product was sold or distributed |
| `upcs` | Extracted UPC/GTIN barcodes, if available |
| `matchedWatchlists` | Names of watchlists that matched this recall |
| `url` | Official FDA or CPSC recall notice URL |
| `changeType` | `new`, `updated`, or `unchanged` compared with saved state |
| `contentHash` | SHA-256 hash used for change detection |
| `fetchedAt` | ISO 8601 UTC time the record was fetched |
| `raw` | Original source JSON, only when `includeRaw: true` (otherwise `null`) |

## Free-Plan User Limits

Users on the **Apify Free plan** get a preview:
- **Maximum 25 recall records per run**
- **Saved diff watchlists (`onlyNewOrChanged`) disabled**, so each free run is a stateless preview

Upgrade to any paid Apify plan for full result counts and stateful diff monitoring across scheduled runs.

---

## FAQ: FDA & CPSC Recall Monitoring

**How do I get only new recalls instead of the full list every time?**
Keep `onlyNewOrChanged: true` (the default) on a paid Apify plan and schedule the Actor. Each run compares recalls against the hashes saved in the `us-recall-watch-state` Key-Value Store and returns only recalls that are new or changed. Set it to `false` to return every matching recall in the date range.

**Which inputs can I use to filter recalls?**
`sources`, `lookbackDays` or `startDate`/`endDate`, quick filters `brands`, `keywords`, `upcs`, and named `watchlists` (each with `name`, `brands`, `keywords`, `categories`, `upcs`). Within one watchlist, a recall in the allowed categories matches if it matches any brand, keyword, or UPC. If no watchlist or quick filter is given, one default "All Recalls" watchlist is checked.

**How many watchlists am I charged for?**
One `watchlist-check` per watchlist evaluated. Each named entry in `watchlists` counts as one. If any quick filter (`brands`, `keywords`, `upcs`) is set, it adds one more "Quick Watchlist". With no filters at all, the single default "All Recalls" watchlist is checked.

**Do I need an API key?**
No. All four sources are keyless public JSON APIs. You can optionally supply your own free openFDA API key in `openFdaApiKey` to raise openFDA limits from 1,000 to 120,000 requests per day. No keys are built into the Actor.

**What are the rate limits?**
openFDA allows 1,000 requests/day without a key and 120,000/day with a key. The Actor fetches each selected source once per run with pagination and retries temporary HTTP 429/5xx errors, so normal scheduled monitoring stays well within these limits.

**What happens if one source is down?**
The Actor logs the source error in `RUN_SUMMARY` and continues with the other sources. It fails only if every selected source fails.

**What are the free-plan limits?**
Free Apify accounts get at most 25 recall records per run, and saved diff mode is disabled.

**What does the output look like?**
One normalized JSON object per recall with the fields listed in the Output Schema above. Export it as JSON, CSV, Excel, or XML from the dataset, or pull it through the Apify API, webhooks, or integrations.

**Can I track recalls for specific products or UPCs?**
Yes. Add UPC/GTIN values to `upcs` or to a watchlist's `upcs`. They are matched against CPSC product UPCs and FDA `code_info` text when barcodes are present in the source data.

**How much does a run cost?**
`$0.00005` per start + `$0.005` per watchlist checked + `$0.003` per new or changed recall returned. See the run-cost examples above.

---

## Data Sources & Attribution

- **FDA Recall Data:** Sourced from the U.S. Food and Drug Administration's **openFDA** API (`api.fda.gov`, CC0 1.0 Public Domain). *Disclaimer: Do not rely on openFDA to make decisions regarding medical care. Always speak to your health provider about the risks and benefits of FDA-regulated products.*
- **CPSC Recall Data:** Sourced from the **U.S. Consumer Product Safety Commission (CPSC)** Recalls API (`saferproducts.gov`). Credited to the U.S. Consumer Product Safety Commission per CPSC public-information reuse guidelines.

## Maintainer

Built and maintained by **Dylan Hersch** (WebExtract). Bug reports and feature requests are welcome on this Actor's Issues tab.
