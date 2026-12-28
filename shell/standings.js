// Official rankings for the Sprint 1 shell.
// GET /api/standings?tour=ATP|WTA only. One in-memory copy per tour per session.
// Strings stay data. Missing fields stay blank.

export const STANDINGS_PAGE = 100;
export const RANKINGS_LOADING = 'Loading rankings…';
export const RANKINGS_ERROR = "Couldn't load rankings.";
export const RANKINGS_RETRY = 'Try again';
export const RANKINGS_MORE = 'Show more';
export const RANKINGS_SKIP = 'Skip rankings list';

const TOURS = new Set(['ATP', 'WTA']);
const BAD_TEXT = /^(null|undefined|nan)$/i;
const UNKNOWN_PLAYER = /^unknown player$/i;
const COUNTRY_LABELS = {
    'Korea, Rep.': 'South Korea',
    'FYR Macedonia': 'North Macedonia',
    "Cote d'Ivoire": "Côte d'Ivoire",
};

export function displayCountry(country) {
    const stored = textField(country);
    if (!stored) return '';
    return COUNTRY_LABELS[stored] || stored;
}

export function standingsTour(value) {
    return value === 'WTA' ? 'WTA' : 'ATP';
}

export function standingsPath(tour) {
    return `/api/standings?tour=${standingsTour(tour)}`;
}

export function standingsKey(tour, playerKey) {
    const id = textField(playerKey);
    if (!id) return '';
    return `${standingsTour(tour)}:${id}`;
}

function textField(value) {
    if (value == null) return '';
    if (typeof value === 'number' && !Number.isFinite(value)) return '';
    const text = String(value).trim();
    if (!text || BAD_TEXT.test(text)) return '';
    return text;
}

function finiteNumber(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'string' && BAD_TEXT.test(value.trim())) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function integerOrNull(value) {
    const n = finiteNumber(value);
    if (n == null) return null;
    if (!Number.isInteger(n)) return null;
    return n;
}

function rankingDateValue(value) {
    const text = textField(value);
    if (!text) return '';
    const day = text.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
}

function pointsLabel(value) {
    const n = finiteNumber(value);
    if (n == null) return '';
    return Math.round(n).toLocaleString('en-US');
}

export function formatRankingsHeading(isoDate) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''));
    if (!match) return '';
    const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    const label = new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
    }).format(utc);
    return label ? `Rankings of ${label}` : '';
}

function compareRank(a, b) {
    const aRank = a.rankValue;
    const bRank = b.rankValue;
    if (aRank == null && bRank == null) return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    if (aRank == null) return 1;
    if (bRank == null) return -1;
    if (aRank !== bRank) return aRank - bRank;
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

export function normalizeStandingRow(raw, tour) {
    if (!raw || typeof raw !== 'object') return null;
    const id = textField(raw.playerKey);
    const name = textField(raw.name);
    if (!id || !name || UNKNOWN_PLAYER.test(name)) return null;
    const rowTour = textField(raw.tour).toUpperCase();
    if (rowTour && TOURS.has(rowTour) && rowTour !== standingsTour(tour)) return null;
    const rankValue = integerOrNull(raw.rank);
    const movement = integerOrNull(raw.movement);
    return {
        id,
        key: standingsKey(tour, id),
        tour: standingsTour(tour),
        rankValue,
        rank: rankValue == null ? '' : String(rankValue),
        name,
        country: textField(raw.country),
        points: pointsLabel(raw.points),
        movement,
        rankingDate: rankingDateValue(raw.rankingDate),
    };
}

export function normalizeStandingsPayload(body, tour) {
    const selected = standingsTour(tour);
    if (!body || typeof body !== 'object' || body.ok !== true || !Array.isArray(body.data)) {
        return { ok: false, tour: selected, rows: [], rankingDate: '' };
    }
    const rows = [];
    const seen = new Set();
    body.data.forEach((raw) => {
        const row = normalizeStandingRow(raw, selected);
        if (!row || seen.has(row.key)) return;
        seen.add(row.key);
        rows.push(row);
    });
    rows.sort(compareRank);
    const rankingDate = rows.map((row) => row.rankingDate).find(Boolean)
        || rankingDateValue(body.data.find((raw) => raw && raw.rankingDate)?.rankingDate)
        || '';
    const byId = {};
    rows.forEach((row) => {
        byId[row.id] = row;
    });
    return {
        ok: true,
        tour: selected,
        rows,
        byId,
        rankingDate,
    };
}

export function presentStandings(snapshot, route, hrefForPlayer) {
    const tour = standingsTour(route && route.tour);
    if (!snapshot || snapshot.tour !== tour || snapshot.status === 'idle' || snapshot.status === 'loading') {
        return {
            tour,
            status: 'loading',
            rows: [],
            empty: '',
            error: '',
            loading: RANKINGS_LOADING,
            rankingDate: '',
        };
    }
    if (snapshot.status === 'error') {
        return {
            tour,
            status: 'error',
            rows: [],
            empty: '',
            error: RANKINGS_ERROR,
            loading: '',
            rankingDate: '',
        };
    }
    const rows = (snapshot.rows || []).map((row) => ({
        id: row.id,
        key: row.key,
        rank: row.rank,
        name: row.name,
        country: row.country,
        countryLabel: displayCountry(row.country),
        points: row.points,
        href: typeof hrefForPlayer === 'function' ? hrefForPlayer(row.id) : '',
    }));
    const failed = rows.length === 0;
    return {
        tour,
        status: failed ? 'error' : 'ready',
        rows,
        empty: '',
        error: failed ? RANKINGS_ERROR : '',
        loading: '',
        rankingDate: formatRankingsHeading(snapshot.rankingDate),
    };
}

async function readStandings(fetchImpl, tour) {
    const selected = standingsTour(tour);
    const url = standingsPath(selected);
    try {
        const response = await fetchImpl(url, {
            method: 'GET',
            headers: { Accept: 'application/json' },
        });
        let body = null;
        try {
            body = await response.json();
        } catch (err) {
            body = null;
        }
        if (!response || !response.ok) {
            return { status: 'error', tour: selected, rows: [], rankingDate: '' };
        }
        const parsed = normalizeStandingsPayload(body, selected);
        if (!parsed.ok) {
            return { status: 'error', tour: selected, rows: [], rankingDate: '' };
        }
        return { status: 'ready', ...parsed };
    } catch (err) {
        return { status: 'error', tour: selected, rows: [], rankingDate: '' };
    }
}

export function createStandingsSession(options = {}) {
    const fetchImpl = options.fetchImpl || globalThis.fetch;
    const cache = new Map();
    const inflight = new Map();
    const tokens = { ATP: 0, WTA: 0 };

    function peek(tour) {
        const selected = standingsTour(tour);
        return cache.get(selected) || { status: 'idle', tour: selected, rows: [], rankingDate: '' };
    }

    function lookup(tour, playerKey) {
        const snap = peek(tour);
        if (snap.status !== 'ready' || !snap.byId) return null;
        const id = textField(playerKey);
        return id && snap.byId[id] ? snap.byId[id] : null;
    }

    async function load(tour, loadOptions = {}) {
        const selected = standingsTour(tour);
        const force = loadOptions.force === true;
        const current = peek(selected);
        if (!force && (current.status === 'ready' || current.status === 'error')) return current;
        if (!force && inflight.has(selected)) return inflight.get(selected);

        const token = tokens[selected] + 1;
        tokens[selected] = token;
        cache.set(selected, {
            status: 'loading',
            tour: selected,
            rows: [],
            rankingDate: '',
        });

        const pending = readStandings(fetchImpl, selected).then((result) => {
            if (tokens[selected] !== token) return peek(selected);
            cache.set(selected, result);
            inflight.delete(selected);
            return result;
        });
        inflight.set(selected, pending);
        return pending;
    }

    return { peek, load, lookup };
}
