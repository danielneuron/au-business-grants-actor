import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchGrants } from './coveo.js';
import type { ExportSnapshot, GrantRecord } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function csvEscape(value: string | number | boolean | null | undefined): string {
    if (value === null || value === undefined) return '';
    const str = String(value);
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function grantsToCsv(grants: GrantRecord[]): string {
    const headers = [
        'ID',
        'Title',
        'Status',
        'Jurisdiction',
        'States',
        'Support_Type',
        'Funding_Summary',
        'Min_Funding_AUD',
        'Max_Funding_AUD',
        'Closing_Date_ISO',
        'Days_Until_Close',
        'Is_Ongoing',
        'Who_Can_Apply',
        'Business_Types',
        'Business_Stages',
        'Objectives',
        'Industries',
        'Indigenous_Only',
        'Eligibility_Criteria',
        'Overview',
        'Official_Guide_URL',
        'Direct_Apply_URL',
        'Contact_Emails',
        'Contact_Phones',
        'Last_Updated',
    ];

    const lines = [headers.join(',')];
    for (const g of grants) {
        const row = [
            g.id,
            g.title,
            g.status,
            g.jurisdiction,
            g.states.join(' | '),
            g.supportType ?? '',
            g.fundingSummary,
            g.minFundingAud ?? '',
            g.maxFundingAud ?? '',
            g.closingDateIso ?? (g.isOngoing ? 'Ongoing' : ''),
            g.daysUntilClose ?? '',
            g.isOngoing ? 'Yes' : 'No',
            g.whoCanApplySummary,
            g.businessTypes.join(' | '),
            g.businessStages.join(' | '),
            g.objectives.join(' | '),
            g.industries.join(' | '),
            g.indigenousOnly ? 'Yes' : 'No',
            g.eligibilityCriteria.join(' ; '),
            g.overviewText,
            g.sourceUrl,
            g.applyUrl ?? '',
            g.contactEmails.join(' | '),
            g.contactPhones.join(' | '),
            g.lastUpdated ?? '',
        ];
        lines.push(row.map(csvEscape).join(','));
    }

    // Prefix UTF-8 BOM so Excel opens Australian text and symbols cleanly
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function collectUniqueFacet(grants: GrantRecord[], pick: (g: GrantRecord) => string[]): string[] {
    const set = new Set<string>();
    for (const g of grants) {
        for (const item of pick(g)) {
            if (item) set.add(item);
        }
    }
    return [...set].sort((a, b) => a.localeCompare(b));
}

async function run(): Promise<void> {
    console.log('[export-snapshot] Fetching full Australian Business Grants dataset...');
    const { grants } = await fetchGrants(
        {
            statuses: ['Open', 'Coming soon', 'Closed'],
            maxResults: 1000,
            enrichDetails: true,
        },
        {
            // Enrich all Open & Coming Soon grants so Apply URLs and contacts are populated
            enrichPredicate: (g) => g.status !== 'Closed',
            onEnrichProgress: (done, total) => {
                if (done === total || done % 40 === 0) {
                    console.log(`[export-snapshot] Enriched ${done}/${total} Open/Coming Soon grants`);
                }
            },
        },
    );

    const countsByStatus: Record<string, number> = {};
    let closingWithin30Days = 0;
    let nationalCount = 0;

    for (const g of grants) {
        countsByStatus[g.status] = (countsByStatus[g.status] ?? 0) + 1;
        if (
            g.status === 'Open' &&
            !g.isOngoing &&
            g.daysUntilClose !== null &&
            g.daysUntilClose >= 0 &&
            g.daysUntilClose <= 30
        ) {
            closingWithin30Days += 1;
        }
        if (g.status === 'Open' && g.jurisdiction.startsWith('National')) {
            nationalCount += 1;
        }
    }

    const snapshot: ExportSnapshot = {
        generatedAt: new Date().toISOString(),
        source: 'https://business.gov.au/grants-and-programs',
        totalGrants: grants.length,
        countsByStatus,
        closingWithin30Days,
        nationalCount,
        facets: {
            statuses: ['Open', 'Coming soon', 'Closed'],
            states: collectUniqueFacet(grants, (g) => g.states),
            supportTypes: collectUniqueFacet(grants, (g) =>
                g.supportType ? [g.supportType] : [],
            ),
            businessTypes: collectUniqueFacet(grants, (g) => g.businessTypes),
            businessStages: collectUniqueFacet(grants, (g) => g.businessStages),
            objectives: collectUniqueFacet(grants, (g) => g.objectives),
            industries: collectUniqueFacet(grants, (g) => g.industries),
        },
        grants,
    };

    const docsDataDir = path.join(PROJECT_ROOT, 'docs', 'data');
    const releaseDir = path.join(PROJECT_ROOT, 'release-assets');
    await mkdir(docsDataDir, { recursive: true });
    await mkdir(releaseDir, { recursive: true });

    const jsonPath = path.join(docsDataDir, 'grants.json');
    const csvPath = path.join(releaseDir, 'au-grants-live.csv');

    await writeFile(jsonPath, JSON.stringify(snapshot, null, 2), 'utf-8');
    await writeFile(csvPath, grantsToCsv(grants), 'utf-8');

    console.log(
        `[export-snapshot] Done! Total=${grants.length}, Statuses=${JSON.stringify(countsByStatus)}, Closing<=30d=${closingWithin30Days}`,
    );
    console.log(`[export-snapshot] Wrote ${jsonPath} and ${csvPath}`);
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
