const PAGE_SIZE = 30;

const form = document.getElementById('grants-filter-form');
const queryInput = document.getElementById('filter-query');
const stateSelect = document.getElementById('filter-state');
const statusSelect = document.getElementById('filter-status');
const supportSelect = document.getElementById('filter-support');
const entitySelect = document.getElementById('filter-entity');
const objectiveSelect = document.getElementById('filter-objective');
const urgentInput = document.getElementById('filter-urgent');
const resetBtn = document.getElementById('reset-filters-btn');
const grantsList = document.getElementById('grants-list');
const resultsCount = document.getElementById('results-count');
const loadMoreBtn = document.getElementById('load-more-btn');

let snapshotData = null;
let filteredGrants = [];
let visibleCount = PAGE_SIZE;

function populateSelect(selectEl, items) {
  for (const item of items) {
    const opt = document.createElement('option');
    opt.value = item;
    opt.textContent = item;
    selectEl.append(opt);
  }
}

function createBadge(text, className) {
  const span = document.createElement('span');
  span.className = `badge ${className}`;
  span.textContent = text;
  return span;
}

function formatAud(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '';
  return `A$${val.toLocaleString('en-AU')}`;
}

function renderGrantCard(g) {
  const card = document.createElement('article');
  card.className = 'grant-card';

  const badges = document.createElement('div');
  badges.className = 'card-badges';

  const statusClass =
    g.status === 'Open'
      ? 'badge-open'
      : g.status === 'Coming soon'
        ? 'badge-coming'
        : 'badge-closed';
  badges.append(createBadge(g.status, statusClass));

  if (g.isOngoing) {
    badges.append(createBadge('Ongoing', 'badge-neutral'));
  } else if (g.daysUntilClose !== null && g.daysUntilClose >= 0) {
    const urgencyClass = g.daysUntilClose <= 30 ? 'badge-urgent' : 'badge-neutral';
    badges.append(
      createBadge(
        `Closes ${g.closingDateIso} (${g.daysUntilClose}d)`,
        urgencyClass,
      ),
    );
  }

  badges.append(createBadge(g.jurisdiction, 'badge-neutral'));
  if (g.supportType) {
    badges.append(createBadge(g.supportType, 'badge-neutral'));
  }

  const title = document.createElement('h3');
  title.className = 'grant-title';
  title.textContent = g.title;

  const funding = document.createElement('p');
  funding.className = 'grant-funding';
  funding.textContent =
    g.fundingSummary ||
    (g.maxFundingAud ? `Up to ${formatAud(g.maxFundingAud)}` : 'See official funding guidelines');

  const meta = document.createElement('p');
  meta.className = 'grant-meta';
  meta.textContent = g.whoCanApplySummary || g.shortDescription || '';

  card.append(badges, title, funding, meta);

  if (Array.isArray(g.eligibilityCriteria) && g.eligibilityCriteria.length > 0) {
    const details = document.createElement('details');
    details.className = 'grant-details';

    const summary = document.createElement('summary');
    summary.textContent = `Eligibility & details (${g.eligibilityCriteria.length})`;

    const ul = document.createElement('ul');
    ul.className = 'eligibility-list';
    for (const item of g.eligibilityCriteria.slice(0, 6)) {
      const li = document.createElement('li');
      li.textContent = item;
      ul.append(li);
    }

    details.append(summary, ul);
    card.append(details);
  }

  const links = document.createElement('div');
  links.className = 'card-links';

  if (g.applyUrl) {
    const applyLink = document.createElement('a');
    applyLink.className = 'btn btn-primary';
    applyLink.href = g.applyUrl;
    applyLink.target = '_blank';
    applyLink.rel = 'noopener noreferrer';
    applyLink.textContent = 'Apply Directly';
    links.append(applyLink);
  }

  const guideLink = document.createElement('a');
  guideLink.className = g.applyUrl ? 'btn btn-secondary' : 'btn btn-primary';
  guideLink.href = g.sourceUrl;
  guideLink.target = '_blank';
  guideLink.rel = 'noopener noreferrer';
  guideLink.textContent = 'Official Guide';
  links.append(guideLink);

  card.append(links);
  return card;
}

function renderVisibleGrants() {
  grantsList.replaceChildren();
  const slice = filteredGrants.slice(0, visibleCount);
  const fragment = document.createDocumentFragment();

  for (const grant of slice) {
    fragment.append(renderGrantCard(grant));
  }
  grantsList.append(fragment);

  const remaining = filteredGrants.length - slice.length;
  loadMoreBtn.hidden = remaining <= 0;
  if (remaining > 0) {
    loadMoreBtn.textContent = `Load ${Math.min(PAGE_SIZE, remaining)} More (${remaining} remaining)`;
  }

  resultsCount.textContent =
    filteredGrants.length === 0
      ? 'No matching grants found. Try broadening your filters.'
      : `Showing ${slice.length} of ${filteredGrants.length} matching grants`;
}

function applyFilters() {
  if (!snapshotData) return;

  const q = queryInput.value.trim().toLowerCase();
  const stateVal = stateSelect.value;
  const statusVal = statusSelect.value;
  const supportVal = supportSelect.value;
  const entityVal = entitySelect.value;
  const objVal = objectiveSelect.value;
  const urgentOnly = urgentInput.checked;

  filteredGrants = snapshotData.grants.filter((g) => {
    if (statusVal === 'OpenAndComing') {
      if (g.status !== 'Open' && g.status !== 'Coming soon') return false;
    } else if (statusVal !== 'All' && g.status !== statusVal) {
      return false;
    }

    if (stateVal && !(g.states ?? []).includes(stateVal)) return false;
    if (supportVal && g.supportType !== supportVal) return false;
    if (entityVal && !(g.businessTypes ?? []).includes(entityVal)) return false;
    if (objVal && !(g.objectives ?? []).includes(objVal)) return false;

    if (urgentOnly) {
      if (g.isOngoing || g.daysUntilClose === null || g.daysUntilClose < 0 || g.daysUntilClose > 30) {
        return false;
      }
    }

    if (q) {
      const haystack = [
        g.title,
        g.jurisdiction,
        g.fundingSummary,
        g.whoCanApplySummary,
        g.shortDescription,
        g.overviewText,
        ...(g.objectives ?? []),
        ...(g.industries ?? []),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  visibleCount = PAGE_SIZE;
  renderVisibleGrants();
}

async function init() {
  try {
    const res = await fetch('./data/grants.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    snapshotData = await res.json();

    document.getElementById('stat-open').textContent = String(
      snapshotData.countsByStatus?.Open ?? 0,
    );
    document.getElementById('stat-closing').textContent = String(
      snapshotData.closingWithin30Days ?? 0,
    );
    document.getElementById('stat-national').textContent = String(
      snapshotData.nationalCount ?? 0,
    );
    document.getElementById('stat-total').textContent = String(
      snapshotData.totalGrants ?? 0,
    );
    document.getElementById('last-updated-pill').textContent =
      `Synced ${snapshotData.generatedAt.slice(0, 10)} • business.gov.au`;

    populateSelect(stateSelect, snapshotData.facets?.states ?? []);
    populateSelect(supportSelect, snapshotData.facets?.supportTypes ?? []);
    populateSelect(entitySelect, snapshotData.facets?.businessTypes ?? []);
    populateSelect(objectiveSelect, snapshotData.facets?.objectives ?? []);

    applyFilters();
  } catch (err) {
    resultsCount.textContent = `Could not load grant snapshot (${err.message}).`;
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  applyFilters();
});

queryInput.addEventListener('input', () => {
  applyFilters();
});

for (const el of [stateSelect, statusSelect, supportSelect, entitySelect, objectiveSelect, urgentInput]) {
  el.addEventListener('change', applyFilters);
}

resetBtn.addEventListener('click', () => {
  form.reset();
  statusSelect.value = 'Open';
  applyFilters();
});

loadMoreBtn.addEventListener('click', () => {
  visibleCount += PAGE_SIZE;
  renderVisibleGrants();
});

init();
