import { Actor, log } from 'apify';
import { fetchCpscSource, fetchOpenFdaSource } from './sources.js';
import { buildWatchlists, matchesWatchlist } from './watchlists.js';

const FREE_USER_MAX_RECORDS = 25;
const VALID_SOURCES = new Set(['fda_food', 'fda_drug', 'fda_device', 'cpsc']);

function resolveDateRange(input) {
    const today = new Date();
    const endDate = input.endDate && /^\d{4}-\d{2}-\d{2}$/.test(input.endDate)
        ? input.endDate
        : today.toISOString().slice(0, 10);

    let startDate;
    if (input.startDate && /^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) {
        startDate = input.startDate;
    } else {
        const lookbackDays = Math.min(Math.max(Number(input.lookbackDays) || 30, 1), 3650);
        const start = new Date(`${endDate}T00:00:00.000Z`);
        start.setUTCDate(start.getUTCDate() - lookbackDays);
        startDate = start.toISOString().slice(0, 10);
    }

    if (startDate > endDate) {
        throw new Error(`Invalid date range: startDate (${startDate}) is after endDate (${endDate}).`);
    }

    return { startDate, endDate };
}

async function safeCharge(eventName, count = 1) {
    try {
        const result = await Actor.charge({ eventName, count });
        return {
            chargedCount: result?.chargedCount ?? count,
            eventChargeLimitReached: Boolean(result?.eventChargeLimitReached),
        };
    } catch (err) {
        log.warning(`Charge call for event "${eventName}" failed: ${err.message}`);
        return { chargedCount: 0, eventChargeLimitReached: false };
    }
}

await Actor.init();

let stateStore = null;
let stateKey = 'RECALL_STATE';
let nextStateMap = null;
let stateDirty = false;

async function persistStateIfNeeded() {
    if (stateStore && nextStateMap && stateDirty) {
        await stateStore.setValue(stateKey, nextStateMap);
        stateDirty = false;
        log.info(`Saved recall diff state (${Object.keys(nextStateMap).length} tracked recalls) to key "${stateKey}".`);
    }
}

Actor.on('aborting', async () => {
    log.warning('Graceful abort signal received; persisting processed diff state...');
    await persistStateIfNeeded();
});

try {
    const rawInput = (await Actor.getInput()) || {};

    // Per Apify docs: APIFY_USER_IS_PAYING is "1" when started by a paying user.
    const isPayingUser = process.env.APIFY_USER_IS_PAYING === '1';

    const requestedSources = Array.isArray(rawInput.sources) && rawInput.sources.length > 0
        ? rawInput.sources.filter((s) => VALID_SOURCES.has(s))
        : ['fda_food', 'fda_drug', 'fda_device', 'cpsc'];

    if (requestedSources.length === 0) {
        throw new Error('No valid recall sources selected. Choose from: fda_food, fda_drug, fda_device, cpsc.');
    }

    const { startDate, endDate } = resolveDateRange(rawInput);
    const requestedMaxRecords = Math.min(Math.max(Number(rawInput.maxRecords) || 100, 1), 10000);
    const includeRaw = Boolean(rawInput.includeRaw);
    const openFdaApiKey = typeof rawInput.openFdaApiKey === 'string' && rawInput.openFdaApiKey.trim()
        ? rawInput.openFdaApiKey.trim()
        : '';

    const requestedDiffMode = rawInput.onlyNewOrChanged !== false;
    const effectiveMaxRecords = isPayingUser
        ? requestedMaxRecords
        : Math.min(requestedMaxRecords, FREE_USER_MAX_RECORDS);
    const effectiveDiffMode = isPayingUser ? requestedDiffMode : false;

    if (!isPayingUser) {
        log.info(
            `Free-plan preview mode active (APIFY_USER_IS_PAYING != "1"): output capped at ${effectiveMaxRecords} records and saved diff watchlists disabled. Upgrade to any paid Apify plan for full results and stateful diff alerts.`,
        );
    }

    const watchlists = buildWatchlists(rawInput);
    log.info(`Starting US Recall Watch | sources=${requestedSources.join(',')} | range=${startDate}..${endDate} | watchlists=${watchlists.length} | diffMode=${effectiveDiffMode} | maxRecords=${effectiveMaxRecords}`);

    // Load prior diff state if enabled (paid users only)
    let previousStateMap = {};
    if (effectiveDiffMode) {
        const stateStoreName = typeof rawInput.stateStoreName === 'string' && rawInput.stateStoreName.trim()
            ? rawInput.stateStoreName.trim()
            : 'us-recall-watch-state';
        stateKey = typeof rawInput.stateKey === 'string' && rawInput.stateKey.trim()
            ? rawInput.stateKey.trim()
            : 'RECALL_STATE';
        stateStore = await Actor.openKeyValueStore(stateStoreName);
        const saved = await stateStore.getValue(stateKey);
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
            previousStateMap = saved;
        }
        nextStateMap = { ...previousStateMap };
        log.info(`Loaded diff state from KVS "${stateStoreName}" / "${stateKey}" (${Object.keys(previousStateMap).length} previously seen recalls).`);
    }

    // Fetch all enabled sources in parallel
    const maxFetchPerSource = Math.min(Math.max(effectiveMaxRecords * 4, 200), 2000);
    const sourceTasks = requestedSources.map((source) => {
        if (source === 'cpsc') {
            return fetchCpscSource({ startDate, endDate, includeRaw })
                .then((records) => ({ source, records, error: null }))
                .catch((err) => ({ source, records: [], error: err.message }));
        }
        return fetchOpenFdaSource({
            source,
            startDate,
            endDate,
            openFdaApiKey,
            maxFetch: maxFetchPerSource,
            includeRaw,
        })
            .then((records) => ({ source, records, error: null }))
            .catch((err) => ({ source, records: [], error: err.message }));
    });

    const sourceResults = await Promise.all(sourceTasks);
    const allFetched = [];
    const sourceCounts = {};
    const sourceErrors = {};

    for (const res of sourceResults) {
        sourceCounts[res.source] = res.records.length;
        if (res.error) {
            sourceErrors[res.source] = res.error;
            log.warning(`Source "${res.source}" failed: ${res.error}`);
        } else {
            allFetched.push(...res.records);
        }
    }

    if (Object.keys(sourceErrors).length === requestedSources.length) {
        throw new Error(`All requested recall sources failed: ${JSON.stringify(sourceErrors)}`);
    }

    // Evaluate watchlists and charge 'watchlist-check' per watchlist evaluated
    const matchedById = new Map();
    let watchlistsChecked = 0;
    let spendingLimitReached = false;

    for (const wl of watchlists) {
        for (const rec of allFetched) {
            if (matchesWatchlist(rec, wl)) {
                const existing = matchedById.get(rec.recallId);
                if (existing) {
                    if (!existing.matchedWatchlists.includes(wl.name)) {
                        existing.matchedWatchlists.push(wl.name);
                    }
                } else {
                    matchedById.set(rec.recallId, {
                        ...rec,
                        matchedWatchlists: [wl.name],
                    });
                }
            }
        }

        watchlistsChecked += 1;
        const wlCharge = await safeCharge('watchlist-check', 1);
        if (wlCharge.eventChargeLimitReached) {
            spendingLimitReached = true;
            log.info('User spending limit reached after watchlist-check; stopping watchlist evaluation.');
            break;
        }
    }

    // Classify new vs updated vs unchanged
    const candidates = [];
    let skippedUnchanged = 0;

    for (const rec of matchedById.values()) {
        const prevHash = previousStateMap[rec.recallId];
        if (!prevHash) {
            rec.changeType = 'new';
        } else if (prevHash !== rec.contentHash) {
            rec.changeType = 'updated';
        } else {
            rec.changeType = 'unchanged';
        }

        if (effectiveDiffMode && rec.changeType === 'unchanged') {
            skippedUnchanged += 1;
            continue;
        }
        candidates.push(rec);
    }

    // Sort newest first by reportDate / recallInitiationDate
    candidates.sort((a, b) => {
        const da = a.reportDate || a.recallInitiationDate || '';
        const db = b.reportDate || b.recallInitiationDate || '';
        return db.localeCompare(da);
    });

    // Push matching records & charge 'recall-record' immediately after each save
    let recordsEmitted = 0;
    let freeLimitReached = false;

    for (const rec of candidates) {
        if (spendingLimitReached) break;
        if (recordsEmitted >= effectiveMaxRecords) {
            if (!isPayingUser && candidates.length > FREE_USER_MAX_RECORDS) {
                freeLimitReached = true;
            }
            break;
        }

        await Actor.pushData(rec);
        recordsEmitted += 1;

        if (nextStateMap) {
            nextStateMap[rec.recallId] = rec.contentHash;
            stateDirty = true;
        }

        const recCharge = await safeCharge('recall-record', 1);
        if (recCharge.eventChargeLimitReached) {
            spendingLimitReached = true;
            log.info(`User spending limit reached after emitting ${recordsEmitted} recall records; stopping cleanly.`);
            break;
        }
    }

    await persistStateIfNeeded();

    const summary = {
        runAt: new Date().toISOString(),
        dateRange: { startDate, endDate },
        isPayingUser,
        freePreviewMode: !isPayingUser,
        freeLimitReached,
        spendingLimitReached,
        diffModeEnabled: effectiveDiffMode,
        sourcesQueried: requestedSources,
        sourceCounts,
        sourceErrors,
        watchlistsChecked,
        totalMatched: matchedById.size,
        skippedUnchanged,
        recordsEmitted,
        effectiveMaxRecords,
    };

    await Actor.setValue('RUN_SUMMARY', summary);

    let statusMessage;
    if (freeLimitReached) {
        statusMessage = `Free preview limit reached: returned ${recordsEmitted} of ${candidates.length} matching recalls (max ${FREE_USER_MAX_RECORDS} on free plan; diff mode disabled). Upgrade to a paid Apify plan for full results and saved diff watchlists.`;
    } else if (spendingLimitReached) {
        statusMessage = `Stopped cleanly at user spending limit after ${watchlistsChecked} watchlist check(s) and ${recordsEmitted} recall record(s).`;
    } else if (!isPayingUser) {
        statusMessage = `Free preview complete: ${recordsEmitted} recall record(s) returned (max ${FREE_USER_MAX_RECORDS} on free plan; diff mode disabled).`;
    } else {
        statusMessage = `Completed: ${recordsEmitted} new/updated recall(s) emitted (${skippedUnchanged} unchanged skipped) across ${watchlistsChecked} watchlist(s).`;
    }

    log.info(statusMessage);
    await Actor.setStatusMessage(statusMessage);
    await Actor.exit();
} catch (err) {
    log.error(`US Recall Watch failed: ${err.message}`);
    await Actor.fail(err.message);
}
