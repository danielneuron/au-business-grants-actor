import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAdvancedQuery } from '../src/coveo.js';
import {
    computeDaysUntilClose,
    deriveJurisdiction,
    extractBulletsFromHtml,
    formatAuDate,
    mapCoveoResultToGrant,
    parseAudFunding,
    parseGrantDetailHtml,
} from '../src/parser.js';

test('parseAudFunding parses standard, range, million, k, and multi-payment strings without capturing years', () => {
    assert.deepEqual(parseAudFunding('Funding of up to $2,500.'), {
        minFundingAud: null,
        maxFundingAud: 2_500,
    });

    assert.deepEqual(parseAudFunding('Loans from $100,000 to $5 million.'), {
        minFundingAud: 100_000,
        maxFundingAud: 5_000_000,
    });

    assert.deepEqual(
        parseAudFunding('4 payments of $100,000 over 4 financial years (2026/27 to 2029/30).'),
        {
            minFundingAud: 100_000,
            maxFundingAud: 100_000,
        },
    );

    assert.deepEqual(parseAudFunding('Matched grants from $50k to $1.5M.'), {
        minFundingAud: 50_000,
        maxFundingAud: 1_500_000,
    });

    assert.deepEqual(parseAudFunding('Free mentoring for 2026 startups with 50% co-contribution.'), {
        minFundingAud: null,
        maxFundingAud: null,
    });
});

test('formatAuDate converts epoch ms to Australia/Sydney calendar date accurately', () => {
    // 1799586000000 === 2027-01-10T13:00:00.000Z === Monday 11 January 2027 in AEDT (UTC+11)
    assert.equal(formatAuDate(1799586000000), '2027-01-11');
    assert.equal(formatAuDate(null), null);
});

test('computeDaysUntilClose calculates positive and zero calendar day diffs in Sydney timezone', () => {
    // 2026-12-17T00:30:00+11:00 -> 2026-12-16T13:30:00Z
    const now = new Date('2026-12-16T13:30:00.000Z');
    assert.equal(computeDaysUntilClose('2027-01-11', now), 25);
    assert.equal(computeDaysUntilClose('2026-12-17', now), 0);
    assert.equal(computeDaysUntilClose(null, now), null);
});

test('deriveJurisdiction distinguishes National vs State lists', () => {
    assert.equal(
        deriveJurisdiction([
            'New South Wales',
            'Victoria',
            'Queensland',
            'Western Australia',
            'South Australia',
            'Tasmania',
            'Australian Capital Territory',
            'Northern Territory',
            'Other Australian territory',
        ]),
        'National (All States & Territories)',
    );
    assert.equal(deriveJurisdiction(['New South Wales', 'Victoria']), 'New South Wales, Victoria');
});

test('extractBulletsFromHtml extracts eligibility list items cleanly', () => {
    const html = `
        <h2>Check if you can apply</h2>
        <p>To be eligible, businesses must:</p>
        <ul>
            <li>have an active Australian business number (ABN)</li>
            <li>be based in NSW</li>
        </ul>
    `;
    assert.deepEqual(extractBulletsFromHtml(html), [
        'have an active Australian business number (ABN)',
        'be based in NSW',
    ]);
});

test('mapCoveoResultToGrant maps ongoing vs dated grants cleanly', () => {
    const ongoing = mapCoveoResultToGrant({
        permanentid: 'ABC123',
        ctitle: 'Digital Jobs AI Program VIC',
        curl: '/grants-and-programs/digital-jobs-vic',
        cgs: 'Open',
        cloc: ['Victoria'],
        cst: 'Subsidies and rebates',
        cgrantsort: 'SO199999999',
        noz32xclosez32xtime: 1,
        whatz32xyouz32xget: '<p>Subsidies up to $5,000 per trainee.</p>',
    });

    assert.ok(ongoing);
    assert.equal(ongoing.isOngoing, true);
    assert.equal(ongoing.closingDateIso, null);
    assert.equal(ongoing.daysUntilClose, null);
    assert.equal(ongoing.maxFundingAud, 5_000);
    assert.equal(ongoing.sourceUrl, 'https://business.gov.au/grants-and-programs/digital-jobs-vic');
});

test('parseGrantDetailHtml extracts Apply URL, emails, phones, and dcterms.date', () => {
    const html = `
        <html>
            <head><meta name="dcterms.date" content="10 December 2026" /></head>
            <body>
                <main>
                    <div class="cta-standard">
                        <a href="https://www.nsw.gov.au/grants-and-funding/example" class="btn">Learn how to apply</a>
                    </div>
                    <div class="call-out-contact">
                        <ul>
                            <li><strong>Email:</strong> <a href="mailto:grants@nsw.gov.au">grants@nsw.gov.au</a></li>
                            <li><strong>Phone:</strong> 03 9686 3411</li>
                        </ul>
                    </div>
                </main>
            </body>
        </html>
    `;
    const detail = parseGrantDetailHtml(
        html,
        'https://business.gov.au/grants-and-programs/example',
    );
    assert.equal(detail.applyUrl, 'https://www.nsw.gov.au/grants-and-funding/example');
    assert.deepEqual(detail.contactEmails, ['grants@nsw.gov.au']);
    assert.deepEqual(detail.contactPhones, ['03 9686 3411']);
    assert.equal(detail.lastUpdated, '10 December 2026');
});

test('buildAdvancedQuery constructs valid Coveo aq filters', () => {
    const aq = buildAdvancedQuery({
        statuses: ['Open', 'Coming soon'],
        states: ['New South Wales'],
        indigenousOnly: true,
    });
    assert.ok(aq.includes('@source=="Coveo_web_index - BGA Prod Environment"'));
    assert.ok(aq.includes('@z95xtemplatename=="Grant"'));
    assert.ok(aq.includes('(@cgs=="Open" OR @cgs=="Coming soon")'));
    assert.ok(aq.includes('@cloc=="New South Wales"'));
    assert.ok(aq.includes('@cib=="Only show Indigenous business opportunities"'));
});
