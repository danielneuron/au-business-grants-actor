import {
    mapCoveoResultToGrant,
    normalizeGrantPath,
    parseGrantDetailHtml,
} from './parser.js';
import type { ActorInput, CoveoConfig, GrantRecord } from './types.js';

const BGA_FINDER_URL = 'https://business.gov.au/grants-and-programs';
const DEFAULT_ORG_ID = 'departmentofindustryscienceenergyandresourcesproduxlo9oz8e';
const DEFAULT_SEARCH_KEY = 'xx9eeaa647-9038-418e-b985-9a469f276965';
const WEB_INDEX_SOURCE = 'Coveo_web_index - BGA Prod Environment';

const USER_AGENT =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface CoveoSearchResponse {
    totalCount: number;
    results: Array<{
        title?: string;
        clickUri?: string;
        raw?: Record<string, unknown>;
    }>;
}

/** Escape a string value for inclusion inside a Coveo double-quoted literal. */
function quoteCoveo(val: string): string {
    return `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Build an OR-clause for a Coveo field when one or more values are specified. */
function buildOrClause(field: string, values: string[] | undefined): string | null {
    if (!values || values.length === 0) return null;
    const clean = values.map((v) => v.trim()).filter(Boolean);
    if (clean.length === 0) return null;
    if (clean.length === 1) return `@${field}==${quoteCoveo(clean[0])}`;
    return `(${clean.map((v) => `@${field}==${quoteCoveo(v)}`).join(' OR ')})`;
}

/** Build Coveo advanced query (`aq`) expression for Grant items. */
export function buildAdvancedQuery(
    input: ActorInput,
    useWebIndex: boolean = true,
): string {
    const clauses: string[] = ['@z95xtemplatename=="Grant"'];
    if (useWebIndex) {
        clauses.unshift(`@source==${quoteCoveo(WEB_INDEX_SOURCE)}`);
    }

    const filterPairs: Array<[string, string[] | undefined]> = [
        ['cgs', input.statuses],
        ['cloc', input.states],
        ['cst', input.supportTypes],
        ['cbt', input.businessTypes],
        ['cbs', input.businessStages],
        ['cobj', input.objectives],
        ['cind', input.industries],
    ];

    for (const [field, vals] of filterPairs) {
        const clause = buildOrClause(field, vals);
        if (clause) clauses.push(clause);
    }

    if (input.indigenousOnly) {
        clauses.push('@cib=="Only show Indigenous business opportunities"');
    }

    return clauses.join(' AND ');
}

/** Discover live Coveo org & token from business.gov.au, falling back safely. */
export async function discoverCoveoConfig(): Promise<CoveoConfig> {
    try {
        const res = await fetch(BGA_FINDER_URL, {
            headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
            signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) {
            return { organizationId: DEFAULT_ORG_ID, searchKey: DEFAULT_SEARCH_KEY };
        }
        const html = await res.text();
        const orgMatch = html.match(/organizationId="([a-z0-9]+)"/i);
        const keyMatch = html.match(/data-searchKey="([a-z0-9-]+)"/i);
        return {
            organizationId: orgMatch?.[1] ?? DEFAULT_ORG_ID,
            searchKey: keyMatch?.[1] ?? DEFAULT_SEARCH_KEY,
        };
    } catch {
        return { organizationId: DEFAULT_ORG_ID, searchKey: DEFAULT_SEARCH_KEY };
    }
}

async function queryCoveoPage(
    config: CoveoConfig,
    q: string,
    aq: string,
    firstResult: number,
    numberOfResults: number,
): Promise<CoveoSearchResponse> {
    const endpoint = `https://${config.organizationId}.org.coveo.com/rest/search/v2`;
    const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${config.searchKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({
            q,
            aq,
            firstResult,
            numberOfResults,
            sortCriteria: '@cgrantsort ascending',
        }),
        signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
        const body = await res.text();
        throw new Error(`Coveo API error HTTP ${res.status}: ${body.slice(0, 200)}`);
    }
    return (await res.json()) as CoveoSearchResponse;
}

/** Run async tasks with bounded concurrency. */
async function runWithConcurrency<T>(
    items: T[],
    limit: number,
    worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
    let cursor = 0;
    const workers = Array.from(
        { length: Math.min(limit, items.length) },
        async () => {
            while (cursor < items.length) {
                const idx = cursor++;
                await worker(items[idx], idx);
            }
        },
    );
    await Promise.all(workers);
}

/** Fetch, deduplicate, filter, and optionally enrich Australian grants. */
export async function fetchGrants(
    rawInput: ActorInput = {},
    options: {
        enrichPredicate?: (grant: GrantRecord) => boolean;
        onEnrichProgress?: (done: number, total: number) => void;
    } = {},
): Promise<{ grants: GrantRecord[]; totalMatchedBeforeLimit: number }> {
    const input: ActorInput = {
        statuses: ['Open', 'Coming soon'],
        maxResults: 100,
        enrichDetails: false,
        ...rawInput,
    };

    const config = await discoverCoveoConfig();
    const q = (input.query ?? '').trim();

    let aq = buildAdvancedQuery(input, true);
    let firstPage = await queryCoveoPage(config, q, aq, 0, 100);

    // Fallback without @source filter in case BGA renames its Coveo index name
    if (firstPage.totalCount === 0) {
        const fallbackAq = buildAdvancedQuery(input, false);
        const fallbackRes = await queryCoveoPage(config, q, fallbackAq, 0, 100);
        if (fallbackRes.totalCount > 0) {
            aq = fallbackAq;
            firstPage = fallbackRes;
        }
    }

    const totalCoveo = firstPage.totalCount;
    const rawResults = [...(firstPage.results ?? [])];

    const maxPages = Math.min(20, Math.ceil(totalCoveo / 100));
    for (let page = 1; page < maxPages; page += 1) {
        const nextPage = await queryCoveoPage(config, q, aq, page * 100, 100);
        if (!nextPage.results?.length) break;
        rawResults.push(...nextPage.results);
    }

    const now = new Date();
    const seenPaths = new Set<string>();
    const deduped: GrantRecord[] = [];

    for (const item of rawResults) {
        const raw = item.raw ?? {};
        const path = normalizeGrantPath(typeof raw.curl === 'string' ? raw.curl : '');
        if (!path || seenPaths.has(path)) continue;
        seenPaths.add(path);

        const mapped = mapCoveoResultToGrant(raw, now);
        if (!mapped) continue;

        if (
            typeof input.minFundingAud === 'number' &&
            (mapped.maxFundingAud === null || mapped.maxFundingAud < input.minFundingAud)
        ) {
            continue;
        }
        if (
            typeof input.maxFundingAud === 'number' &&
            mapped.minFundingAud !== null &&
            mapped.minFundingAud > input.maxFundingAud
        ) {
            continue;
        }
        if (
            typeof input.closingWithinDays === 'number' &&
            (mapped.isOngoing ||
                mapped.daysUntilClose === null ||
                mapped.daysUntilClose < 0 ||
                mapped.daysUntilClose > input.closingWithinDays)
        ) {
            continue;
        }

        deduped.push(mapped);
    }

    const maxResults = Math.max(1, Math.min(1000, input.maxResults ?? 100));
    const limited = deduped.slice(0, maxResults);

    if (input.enrichDetails) {
        const targets = options.enrichPredicate
            ? limited.filter(options.enrichPredicate)
            : limited;
        let completed = 0;

        await runWithConcurrency(targets, 5, async (grant) => {
            try {
                const res = await fetch(grant.sourceUrl, {
                    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
                    signal: AbortSignal.timeout(15_000),
                });
                if (res.ok) {
                    const html = await res.text();
                    const detail = parseGrantDetailHtml(html, grant.sourceUrl);
                    grant.applyUrl = detail.applyUrl;
                    grant.contactEmails = detail.contactEmails;
                    grant.contactPhones = detail.contactPhones;
                    grant.lastUpdated = detail.lastUpdated;
                }
            } catch {
                // Keep partial base record if detail page fails transiently
            } finally {
                completed += 1;
                options.onEnrichProgress?.(completed, targets.length);
            }
        });
    }

    return { grants: limited, totalMatchedBeforeLimit: deduped.length };
}
