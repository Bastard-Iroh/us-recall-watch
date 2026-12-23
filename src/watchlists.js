function toCleanArray(value) {
    if (!Array.isArray(value)) return [];
    return value
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter(Boolean);
}

export function buildWatchlists(input) {
    const structured = Array.isArray(input.watchlists) ? input.watchlists : [];
    const normalized = [];

    for (let i = 0; i < structured.length; i++) {
        const w = structured[i];
        if (!w || typeof w !== 'object') continue;
        normalized.push({
            name: typeof w.name === 'string' && w.name.trim() ? w.name.trim() : `Watchlist ${i + 1}`,
            brands: toCleanArray(w.brands),
            keywords: toCleanArray(w.keywords),
            categories: toCleanArray(w.categories),
            upcs: toCleanArray(w.upcs).map((u) => u.replace(/[^0-9]/g, '')).filter(Boolean),
        });
    }

    const topBrands = toCleanArray(input.brands);
    const topKeywords = toCleanArray(input.keywords);
    const topUpcs = toCleanArray(input.upcs).map((u) => u.replace(/[^0-9]/g, '')).filter(Boolean);

    if (topBrands.length > 0 || topKeywords.length > 0 || topUpcs.length > 0) {
        normalized.push({
            name: 'Quick Watchlist',
            brands: topBrands,
            keywords: topKeywords,
            categories: [],
            upcs: topUpcs,
        });
    }

    if (normalized.length === 0) {
        normalized.push({
            name: 'All Recalls',
            brands: [],
            keywords: [],
            categories: [],
            upcs: [],
        });
    }

    return normalized;
}

function matchesCategory(record, categories) {
    if (!categories || categories.length === 0) return true;
    const source = (record.source || '').toLowerCase();
    const agency = (record.sourceAgency || '').toLowerCase();
    const classif = (record.classification || '').toLowerCase();
    const combined = `${source} ${agency} ${classif}`;

    return categories.some((cat) => {
        const c = cat.toLowerCase();
        if (c === source || c === agency) return true;
        if (c === 'food' && source === 'fda_food') return true;
        if (c === 'drug' && source === 'fda_drug') return true;
        if (c === 'device' && source === 'fda_device') return true;
        if ((c === 'consumer' || c === 'product' || c === 'cpsc') && source === 'cpsc') return true;
        return combined.includes(c);
    });
}

export function matchesWatchlist(record, watchlist) {
    if (!matchesCategory(record, watchlist.categories)) {
        return false;
    }

    const hasCriteria =
        watchlist.brands.length > 0 ||
        watchlist.keywords.length > 0 ||
        watchlist.upcs.length > 0;

    if (!hasCriteria) {
        return true;
    }

    const firmHaystack = `${record.recallingFirm || ''} ${record.title || ''} ${record.productDescription || ''}`.toLowerCase();
    const fullHaystack = [
        record.title,
        record.productDescription,
        record.recallingFirm,
        record.hazard,
        record.reasonForRecall,
        record.distributionPattern,
        record.classification,
        record.recallNumber,
    ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

    if (watchlist.brands.some((b) => firmHaystack.includes(b.toLowerCase()))) {
        return true;
    }

    if (watchlist.keywords.some((kw) => fullHaystack.includes(kw.toLowerCase()))) {
        return true;
    }

    if (watchlist.upcs.length > 0 && Array.isArray(record.upcs) && record.upcs.length > 0) {
        if (watchlist.upcs.some((targetUpc) => record.upcs.some((recUpc) => recUpc.includes(targetUpc) || targetUpc.includes(recUpc)))) {
            return true;
        }
    }

    return false;
}
