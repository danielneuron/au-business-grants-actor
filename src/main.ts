import { Actor, log } from 'apify';
import { fetchGrants } from './coveo.js';
import type { ActorInput } from './types.js';

async function safeCharge(
    eventName: string,
    count: number = 1,
): Promise<boolean> {
    try {
        const res = await Actor.charge({ eventName, count });
        return !res?.eventChargeLimitReached;
    } catch {
        // Local runs without PPE pricing context should continue smoothly.
        return true;
    }
}

await Actor.init();

try {
    const input = (await Actor.getInput<ActorInput>()) ?? {};
    log.info('Starting Australian Business Grants & Rebates Scraper', {
        query: input.query ?? '',
        statuses: input.statuses ?? ['Open', 'Coming soon'],
        states: input.states ?? [],
        enrichDetails: Boolean(input.enrichDetails),
        maxResults: input.maxResults ?? 100,
    });

    const canProceed = await safeCharge('actor-start', 1);
    if (!canProceed) {
        log.warning('Charge limit reached on actor-start; exiting cleanly.');
        await Actor.exit();
    }

    const { grants, totalMatchedBeforeLimit } = await fetchGrants(input, {
        onEnrichProgress: (done, total) => {
            if (done === total || done % 25 === 0) {
                log.info(`Enriched ${done}/${total} grant detail pages`);
            }
        },
    });

    let pushedCount = 0;
    let enrichedCharged = 0;

    for (const grant of grants) {
        const recordAllowed = await safeCharge('grant-record', 1);
        if (!recordAllowed) {
            log.warning('Pay-per-event spending limit reached; stopping dataset push.');
            break;
        }
        if (input.enrichDetails && (grant.applyUrl || grant.contactEmails.length > 0)) {
            const enrichAllowed = await safeCharge('grant-detail-enriched', 1);
            if (enrichAllowed) {
                enrichedCharged += 1;
            }
        }
        await Actor.pushData(grant);
        pushedCount += 1;
    }

    const summary = {
        totalMatchedBeforeLimit,
        pushedCount,
        enrichedCount: enrichedCharged,
        statusesRequested: input.statuses ?? ['Open', 'Coming soon'],
        generatedAt: new Date().toISOString(),
        source: 'https://business.gov.au/grants-and-programs',
    };

    await Actor.setValue('OUTPUT', summary);
    log.info('Actor completed successfully', summary);
} catch (error) {
    log.exception(error as Error, 'Actor execution failed');
    throw error;
} finally {
    await Actor.exit();
}
