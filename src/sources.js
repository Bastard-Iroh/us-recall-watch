import crypto from 'node:crypto';
import { log } from 'apify';

const USER_AGENT = 'US-Recall-Watch-Apify-Actor/0.1 (+https://apify.com)';
const REQUEST_TIMEOUT_MS = 20000;
const MAX_RETRIES = 3;

const OPENFDA_ENDPOINTS = {
    fda_food: 'https://api.fda.gov/food/enforcement.json',
    fda_drug: 'https://api.fda.gov/drug/enforcement.json',
    fda_device: 'https://api.fda.gov/device/enforcement.json',
};

const CPSC_ENDPOINT = 'https://www.saferproducts.gov/RestWebServices/Recall';

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithRetry(url, label) {
    let lastError;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const response = await fetch(url, {
                method: 'GET',
                headers: {
                    Accept: 'application/json',
                    'User-Agent': USER_AGENT,
                },
                signal: controller.signal,
            });
            clearTimeout(timer);

            if (response.status === 404) {
                // openFDA returns HTTP 404 when a date range has 0 matching records.
                return { notFound: true, data: null };
            }

            if (response.status === 429 || response.status >= 500) {
                const delayMs = 750 * (2 ** (attempt - 1));
                log.warning(`[${label}] HTTP ${response.status} on attempt ${attempt}/${MAX_RETRIES}; retrying in ${delayMs}ms`);
                await sleep(delayMs);
                continue;
            }

            if (!response.ok) {
                throw new Error(`HTTP ${response.status} ${response.statusText}`);
            }

            const data = await response.json();
            return { notFound: false, data };
        } catch (err) {
            clearTimeout(timer);
            lastError = err;
            if (attempt < MAX_RETRIES) {
                const delayMs = 750 * (2 ** (attempt - 1));
                log.warning(`[${label}] Fetch error on attempt ${attempt}/${MAX_RETRIES}: ${err.message}; retrying in ${delayMs}ms`);
                await sleep(delayMs);
            }
        }
    }
    throw lastError || new Error(`[${label}] Failed after ${MAX_RETRIES} attempts`);
}

function formatFdaDate(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const clean = raw.replace(/[^0-9]/g, '');
    if (clean.length === 8) {
        return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
    }
    return raw;
}

function formatIsoDate(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : raw;
}

function extractUpcsFromText(...texts) {
    const found = new Set();
    const joined = texts.filter((t) => typeof t === 'string').join(' ');
    // Match UPC/GTIN/EAN labels followed by 11-14 digits (optionally with dashes or spaces)
    const regex = /(?:UPC|GTIN|EAN)(?:\s*(?:No\.?|Number|Code|#|:))?\s*[:#]?\s*([0-9][0-9\-\s]{10,17}[0-9])/gi;
    let match;
    while ((match = regex.exec(joined)) !== null) {
        const digits = match[1].replace(/[^0-9]/g, '');
        if (digits.length >= 11 && digits.length <= 14) {
            found.add(digits);
        }
    }
    return [...found];
}

export function computeContentHash(record) {
    const canonical = {
        source: record.source,
        recallNumber: record.recallNumber,
        title: record.title,
        productDescription: record.productDescription,
        recallingFirm: record.recallingFirm,
        classification: record.classification,
        hazard: record.hazard,
        status: record.status,
        recallInitiationDate: record.recallInitiationDate,
        reportDate: record.reportDate,
        distributionPattern: record.distributionPattern,
        reasonForRecall: record.reasonForRecall,
        upcs: record.upcs,
        url: record.url,
    };
    return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function normalizeOpenFdaRecord(source, item, fetchedAt, includeRaw) {
    const recallNumber = item.recall_number || item.event_id || 'unknown';
    const eventId = item.event_id ? String(item.event_id) : null;
    const productDesc = typeof item.product_description === 'string' ? item.product_description.trim() : '';
    const firm = typeof item.recalling_firm === 'string' ? item.recalling_firm.trim() : null;
    const shortProd = productDesc.length > 110 ? `${productDesc.slice(0, 107).trim()}...` : productDesc;
    const title = firm && shortProd ? `${firm}: ${shortProd}` : (shortProd || firm || `FDA Recall ${recallNumber}`);

    const upcs = extractUpcsFromText(item.code_info, item.more_code_info, item.product_description);
    const url = eventId
        ? `https://www.accessdata.fda.gov/scripts/ires/index.cfm?Event=${encodeURIComponent(eventId)}`
        : 'https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts';

    const record = {
        source,
        sourceAgency: 'FDA',
        recallId: `${source}:${recallNumber}`,
        recallNumber: String(recallNumber),
        eventId,
        title,
        productDescription: productDesc || null,
        recallingFirm: firm,
        classification: item.classification || null,
        hazard: item.reason_for_recall || null,
        status: item.status || null,
        recallInitiationDate: formatFdaDate(item.recall_initiation_date),
        reportDate: formatFdaDate(item.report_date),
        distributionPattern: item.distribution_pattern || null,
        reasonForRecall: item.reason_for_recall || null,
        upcs,
        matchedWatchlists: [],
        url,
        changeType: 'new',
        contentHash: '',
        fetchedAt,
        raw: includeRaw ? item : null,
    };
    record.contentHash = computeContentHash(record);
    return record;
}

function normalizeCpscRecord(item, fetchedAt, includeRaw) {
    const recallIdNum = item.RecallID ?? item.RecallNumber ?? 'unknown';
    const recallNumber = item.RecallNumber ? String(item.RecallNumber) : String(recallIdNum);
    const products = Array.isArray(item.Products) ? item.Products : [];
    const hazards = Array.isArray(item.Hazards) ? item.Hazards : [];
    const manufacturers = Array.isArray(item.Manufacturers) ? item.Manufacturers : [];
    const distributors = Array.isArray(item.Distributors) ? item.Distributors : [];
    const importers = Array.isArray(item.Importers) ? item.Importers : [];
    const retailers = Array.isArray(item.Retailers) ? item.Retailers : [];
    const productUpcs = Array.isArray(item.ProductUPCs) ? item.ProductUPCs : [];

    const cleanRetailer = retailers.find((r) => r?.Name && !/^sold\b/i.test(r.Name.trim()))?.Name;
    const titleFirmMatch = typeof item.Title === 'string' ? item.Title.match(/^(.+?)\s+Recalls?\b/i) : null;
    const firm =
        manufacturers[0]?.Name ||
        importers[0]?.Name ||
        distributors[0]?.Name ||
        cleanRetailer ||
        (titleFirmMatch ? titleFirmMatch[1].trim() : null) ||
        retailers[0]?.Name ||
        null;

    const productDescParts = [
        ...products.map((p) => p?.Name || p?.Description).filter(Boolean),
        item.Description || '',
    ].filter(Boolean);
    const productDescription = productDescParts.join(' — ').trim() || null;

    const hazardText = hazards.map((h) => h?.Name).filter(Boolean).join('; ') || null;
    const upcSet = new Set();
    for (const u of productUpcs) {
        if (u && typeof u.UPC === 'string') {
            const clean = u.UPC.replace(/[^0-9]/g, '');
            if (clean) upcSet.add(clean);
        }
    }
    for (const u of extractUpcsFromText(item.Description, productDescription)) {
        upcSet.add(u);
    }

    const retailerNames = retailers.map((r) => r?.Name).filter(Boolean).join(', ');
    const distributionPattern = item.SoldAtLabel || retailerNames || null;

    const record = {
        source: 'cpsc',
        sourceAgency: 'CPSC',
        recallId: `cpsc:${recallIdNum}`,
        recallNumber,
        eventId: null,
        title: item.Title || `CPSC Recall ${recallNumber}`,
        productDescription,
        recallingFirm: firm,
        classification: 'Consumer Product Recall',
        hazard: hazardText,
        status: 'Published',
        recallInitiationDate: formatIsoDate(item.RecallDate),
        reportDate: formatIsoDate(item.LastPublishDate || item.RecallDate),
        distributionPattern,
        reasonForRecall: hazardText || item.Description || null,
        upcs: [...upcSet],
        matchedWatchlists: [],
        url: item.URL || 'https://www.cpsc.gov/Recalls',
        changeType: 'new',
        contentHash: '',
        fetchedAt,
        raw: includeRaw ? item : null,
    };
    record.contentHash = computeContentHash(record);
    return record;
}

export async function fetchOpenFdaSource({ source, startDate, endDate, openFdaApiKey, maxFetch, includeRaw }) {
    const baseUrl = OPENFDA_ENDPOINTS[source];
    if (!baseUrl) throw new Error(`Unknown openFDA source: ${source}`);

    const startCompact = startDate.replace(/-/g, '');
    const endCompact = endDate.replace(/-/g, '');
    const searchExpr = `report_date:[${startCompact}+TO+${endCompact}]`;
    const fetchedAt = new Date().toISOString();
    const pageLimit = 100;
    const cap = Math.min(Math.max(maxFetch, 100), 5000);
    const records = [];

    for (let skip = 0; skip < cap; skip += pageLimit) {
        const limit = Math.min(pageLimit, cap - skip);
        const queryParts = [
            `search=${searchExpr}`,
            `sort=report_date:desc`,
            `limit=${limit}`,
            `skip=${skip}`,
        ];
        if (openFdaApiKey) {
            queryParts.push(`api_key=${encodeURIComponent(openFdaApiKey)}`);
        }
        const url = `${baseUrl}?${queryParts.join('&')}`;
        const { notFound, data } = await fetchJsonWithRetry(url, source);
        if (notFound || !data || !Array.isArray(data.results) || data.results.length === 0) {
            break;
        }
        for (const item of data.results) {
            records.push(normalizeOpenFdaRecord(source, item, fetchedAt, includeRaw));
        }
        const total = data.meta?.results?.total ?? records.length;
        if (skip + data.results.length >= total || data.results.length < limit) {
            break;
        }
    }

    log.info(`[${source}] Fetched ${records.length} recall records (${startDate} to ${endDate})`);
    return records;
}

export async function fetchCpscSource({ startDate, endDate, includeRaw }) {
    const params = new URLSearchParams({
        format: 'json',
        RecallDateStart: startDate,
        RecallDateEnd: endDate,
    });
    const url = `${CPSC_ENDPOINT}?${params.toString()}`;
    const fetchedAt = new Date().toISOString();
    const { notFound, data } = await fetchJsonWithRetry(url, 'cpsc');
    if (notFound || !Array.isArray(data)) {
        log.info(`[cpsc] Fetched 0 recall records (${startDate} to ${endDate})`);
        return [];
    }
    const records = data.map((item) => normalizeCpscRecord(item, fetchedAt, includeRaw));
    log.info(`[cpsc] Fetched ${records.length} recall records (${startDate} to ${endDate})`);
    return records;
}
