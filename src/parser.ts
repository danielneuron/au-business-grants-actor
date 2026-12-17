import * as cheerio from 'cheerio';
import type { GrantDetailEnrichment, GrantRecord, ParsedFunding } from './types.js';

const BGA_ORIGIN = 'https://business.gov.au';
const AU_TZ = 'Australia/Sydney';

const FUNDING_TOKEN_RE = /(?:AUD\s*\$?|A?\$)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k|m|million|b|billion)?\b/gi;

const MULTIPLIERS: Record<string, number> = {
    k: 1_000,
    m: 1_000_000,
    million: 1_000_000,
    b: 1_000_000_000,
    billion: 1_000_000_000,
};

const ALL_AU_STATES_LOWER = new Set([
    'new south wales',
    'victoria',
    'queensland',
    'western australia',
    'south australia',
    'tasmania',
    'australian capital territory',
    'northern territory',
]);

/** Collapse HTML fragment into normalized single-line plain text. */
export function stripHtmlToText(html: string | null | undefined): string {
    if (!html) return '';
    const $ = cheerio.load(html);
    $('script, style').remove();
    return $.root()
        .text()
        .replace(/\u00a0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Extract clean bullet items (or fallback paragraphs) from an HTML block. */
export function extractBulletsFromHtml(html: string | null | undefined): string[] {
    if (!html) return [];
    const $ = cheerio.load(html);
    const items: string[] = [];

    $('li').each((_, el) => {
        const text = $(el).text().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        if (text) items.push(text);
    });

    if (items.length > 0) return items;

    $('p').each((_, el) => {
        const text = $(el).text().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        if (text && !text.endsWith(':')) items.push(text);
    });

    return items;
}

/**
 * Parse AUD dollar figures from text (supports $2,500, $5 million, $1.5M, $50k).
 * Ignores bare numbers such as years (2026, 2027) and percentages.
 */
export function parseAudFunding(text: string | null | undefined): ParsedFunding {
    if (!text) return { minFundingAud: null, maxFundingAud: null };

    const clean = text.replace(/\u00a0/g, ' ');
    const values: number[] = [];
    const matches = [...clean.matchAll(FUNDING_TOKEN_RE)];

    for (const match of matches) {
        const rawNum = Number.parseFloat(match[1].replace(/,/g, ''));
        if (!Number.isFinite(rawNum)) continue;
        const suffix = (match[2] ?? '').toLowerCase();
        const scale = MULTIPLIERS[suffix] ?? 1;
        const amount = Math.round(rawNum * scale);
        if (amount > 0) values.push(amount);
    }

    if (values.length === 0) {
        return { minFundingAud: null, maxFundingAud: null };
    }

    if (values.length === 1) {
        const matchIndex = matches[0].index ?? 0;
        const prefix = clean.slice(Math.max(0, matchIndex - 24), matchIndex).toLowerCase();
        if (/\b(up to|maximum of|max\.?|capped at)\s*$/.test(prefix)) {
            return { minFundingAud: null, maxFundingAud: values[0] };
        }
        if (/\b(from|minimum of|min\.?|at least|over)\s*$/.test(prefix)) {
            return { minFundingAud: values[0], maxFundingAud: null };
        }
        return { minFundingAud: values[0], maxFundingAud: values[0] };
    }

    return {
        minFundingAud: Math.min(...values),
        maxFundingAud: Math.max(...values),
    };
}

/** Format epoch milliseconds into YYYY-MM-DD in Australia/Sydney timezone. */
export function formatAuDate(epochMs: number | string | null | undefined): string | null {
    if (epochMs === null || epochMs === undefined || epochMs === '') return null;
    const ms = typeof epochMs === 'string' ? Number(epochMs) : epochMs;
    if (!Number.isFinite(ms) || ms <= 0) return null;

    return new Intl.DateTimeFormat('en-CA', {
        timeZone: AU_TZ,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date(ms));
}

/** Compute calendar days remaining until closingDateIso in Australia/Sydney timezone. */
export function computeDaysUntilClose(
    closingDateIso: string | null,
    now: Date = new Date(),
): number | null {
    if (!closingDateIso) return null;
    const todayIso = formatAuDate(now.getTime());
    if (!todayIso) return null;

    const [cy, cm, cd] = closingDateIso.split('-').map(Number);
    const [ty, tm, td] = todayIso.split('-').map(Number);
    if (!cy || !cm || !cd || !ty || !tm || !td) return null;

    const closeUtc = Date.UTC(cy, cm - 1, cd);
    const todayUtc = Date.UTC(ty, tm - 1, td);
    return Math.round((closeUtc - todayUtc) / 86_400_000);
}

/** Collapse state array into human-readable jurisdiction label. */
export function deriveJurisdiction(states: string[]): string {
    if (!states || states.length === 0) return 'Unspecified';
    const lowerSet = new Set(states.map((s) => s.toLowerCase()));
    let coveredMainStates = 0;
    for (const s of ALL_AU_STATES_LOWER) {
        if (lowerSet.has(s)) coveredMainStates += 1;
    }
    if (states.length >= 8 || coveredMainStates >= 8) {
        return 'National (All States & Territories)';
    }
    return states.join(', ');
}

/** Normalize relative or partial business.gov.au grant path. */
export function normalizeGrantPath(rawCurl: string | null | undefined): string {
    const trimmed = (rawCurl ?? '').trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        try {
            return new URL(trimmed).pathname.replace(/\/+$/, '');
        } catch {
            return trimmed;
        }
    }
    const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return withSlash.replace(/\/+$/, '');
}

/** Ensure field is always represented as clean string array. */
export function toStringArray(val: unknown): string[] {
    if (Array.isArray(val)) {
        return val.map((item) => String(item).trim()).filter(Boolean);
    }
    if (typeof val === 'string' && val.trim()) {
        return [val.trim()];
    }
    return [];
}

/** Transform a raw Coveo search result object into a typed GrantRecord. */
export function mapCoveoResultToGrant(
    raw: Record<string, unknown>,
    now: Date = new Date(),
): GrantRecord | null {
    const path = normalizeGrantPath(typeof raw.curl === 'string' ? raw.curl : '');
    const title = typeof raw.ctitle === 'string' ? raw.ctitle.trim() : '';
    if (!path || !title) return null;

    const slug = path.split('/').filter(Boolean).pop() ?? path;
    const states = toStringArray(raw.cloc);
    const fundingSummary = stripHtmlToText(
        typeof raw.whatz32xyouz32xget === 'string' ? raw.whatz32xyouz32xget : '',
    );
    const parsedFunding = parseAudFunding(fundingSummary);
    const isOngoing =
        raw.closez32xdate === undefined ||
        raw.closez32xdate === null ||
        raw.cgrantsort === 'SO199999999';
    const closingDateIso = isOngoing
        ? null
        : formatAuDate(raw.closez32xdate as number | string | undefined);
    const daysUntilClose = computeDaysUntilClose(closingDateIso, now);

    const supportList = toStringArray(raw.cst);
    const cibValue = typeof raw.cib === 'string' ? raw.cib : '';

    return {
        id: String(raw.permanentid ?? slug),
        slug,
        title,
        status: typeof raw.cgs === 'string' ? raw.cgs.trim() : 'Unknown',
        jurisdiction: deriveJurisdiction(states),
        states,
        supportType: supportList[0] ?? null,
        objectives: toStringArray(raw.cobj),
        industries: toStringArray(raw.cind),
        businessTypes: toStringArray(raw.cbt),
        businessStages: toStringArray(raw.cbs),
        indigenousOnly: cibValue.toLowerCase().includes('only show indigenous'),
        fundingSummary,
        minFundingAud: parsedFunding.minFundingAud,
        maxFundingAud: parsedFunding.maxFundingAud,
        whoCanApplySummary: stripHtmlToText(
            typeof raw.whoz32xthisz32xisz32xfor === 'string'
                ? raw.whoz32xthisz32xisz32xfor
                : '',
        ),
        overviewText: stripHtmlToText(
            typeof raw.foverview15750 === 'string' ? raw.foverview15750 : '',
        ),
        eligibilityCriteria: extractBulletsFromHtml(
            typeof raw.fapplyz32xsection15750 === 'string'
                ? raw.fapplyz32xsection15750
                : '',
        ),
        shortDescription:
            typeof raw.csearchcarddescription === 'string'
                ? raw.csearchcarddescription.trim()
                : '',
        closingDateIso,
        daysUntilClose,
        isOngoing,
        sourceUrl: `${BGA_ORIGIN}${path}`,
        applyUrl: null,
        contactEmails: [],
        contactPhones: [],
        lastUpdated: null,
    };
}

/** Extract official external Apply URL, agency contact emails/phones, and lastUpdated from HTML page. */
export function parseGrantDetailHtml(
    html: string,
    pageUrl: string,
): GrantDetailEnrichment {
    const $ = cheerio.load(html);

    let applyUrl: string | null = null;
    const ctaLinks = $('.cta-standard a[href], main a.btn[href]');
    ctaLinks.each((_, el) => {
        if (applyUrl) return;
        const href = ($(el).attr('href') ?? '').trim();
        if (
            !href ||
            href.startsWith('#') ||
            href.startsWith('mailto:') ||
            href.startsWith('tel:')
        ) {
            return;
        }
        try {
            applyUrl = new URL(href, pageUrl).toString();
        } catch {
            // ignore malformed href
        }
    });

    const emailSet = new Set<string>();
    const phoneSet = new Set<string>();

    const contactScope = $('.call-out-contact').length > 0 ? $('.call-out-contact') : $('main');

    contactScope.find('a[href^="mailto:"]').each((_, el) => {
        const addr = ($(el).attr('href') ?? '').replace(/^mailto:/i, '').split('?')[0].trim();
        if (addr && !addr.includes('example.com')) emailSet.add(addr);
    });

    contactScope.find('a[href^="tel:"]').each((_, el) => {
        const phone = ($(el).attr('href') ?? '').replace(/^tel:/i, '').trim();
        if (phone) phoneSet.add(phone);
    });

    $('.call-out-contact li').each((_, el) => {
        const txt = $(el).text().replace(/\s+/g, ' ').trim();
        const phoneMatch = txt.match(/Phone:\s*([0-9+\s()-]{6,})/i);
        if (phoneMatch) phoneSet.add(phoneMatch[1].trim());
        const emailMatch = txt.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
        if (emailMatch) emailSet.add(emailMatch[0].trim());
    });

    const lastUpdated =
        $('meta[name="dcterms.date"]').attr('content')?.trim() || null;

    return {
        applyUrl,
        contactEmails: [...emailSet],
        contactPhones: [...phoneSet],
        lastUpdated,
    };
}
