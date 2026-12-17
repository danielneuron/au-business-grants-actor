export interface ActorInput {
    query?: string;
    statuses?: string[];
    states?: string[];
    supportTypes?: string[];
    businessTypes?: string[];
    businessStages?: string[];
    objectives?: string[];
    industries?: string[];
    indigenousOnly?: boolean;
    minFundingAud?: number;
    maxFundingAud?: number;
    closingWithinDays?: number;
    enrichDetails?: boolean;
    maxResults?: number;
}

export interface CoveoConfig {
    organizationId: string;
    searchKey: string;
}

export interface ParsedFunding {
    minFundingAud: number | null;
    maxFundingAud: number | null;
}

export interface GrantDetailEnrichment {
    applyUrl: string | null;
    contactEmails: string[];
    contactPhones: string[];
    lastUpdated: string | null;
}

export interface GrantRecord {
    id: string;
    slug: string;
    title: string;
    status: string;
    jurisdiction: string;
    states: string[];
    supportType: string | null;
    objectives: string[];
    industries: string[];
    businessTypes: string[];
    businessStages: string[];
    indigenousOnly: boolean;
    fundingSummary: string;
    minFundingAud: number | null;
    maxFundingAud: number | null;
    whoCanApplySummary: string;
    overviewText: string;
    eligibilityCriteria: string[];
    shortDescription: string;
    closingDateIso: string | null;
    daysUntilClose: number | null;
    isOngoing: boolean;
    sourceUrl: string;
    applyUrl: string | null;
    contactEmails: string[];
    contactPhones: string[];
    lastUpdated: string | null;
}

export interface ExportSnapshot {
    generatedAt: string;
    source: string;
    totalGrants: number;
    countsByStatus: Record<string, number>;
    closingWithin30Days: number;
    nationalCount: number;
    facets: {
        statuses: string[];
        states: string[];
        supportTypes: string[];
        businessTypes: string[];
        businessStages: string[];
        objectives: string[];
        industries: string[];
    };
    grants: GrantRecord[];
}
