// Matchup detail view model.
// Names, events, and scores stay data. The DOM layer assigns them with
// textContent. Opening a matchup reads GET /api/matchup only.
//
// Carpet counts as hard for v1. That is wrong for older matchups: carpet
// was its own surface, and folding it into hard hides that split. The
// server import does the same fold, so the client matches it.

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export const SURFACES = [
    { id: 'all', label: 'All surfaces' },
    { id: 'hard', label: 'Hard' },
    { id: 'clay', label: 'Clay' },
    { id: 'grass', label: 'Grass' },
];

export const SPANS = [
    { id: 'career', label: 'Career' },
    { id: '2y', label: 'Last 2 years' },
    { id: '12m', label: 'Last 12 months' },
];

export const MIN_H2H_MEETINGS = 3;

export const STAT_ROWS = [
    { key: 'pointsWonPct', label: 'Total points won %', kind: 'pct' },
    { key: 'serviceGamesHeldPct', label: 'Service games held %', kind: 'pct' },
    { key: 'returnGamesWonPct', label: 'Return games won (break %)', kind: 'pct' },
    { key: 'firstServeInPct', label: '1st serve in %', kind: 'pct' },
    { key: 'firstServeWonPct', label: '1st serve points won %', kind: 'pct' },
    { key: 'secondServeWonPct', label: '2nd serve points won %', kind: 'pct' },
    { key: 'returnPointsWonPct', label: 'Return points won %', kind: 'pct' },
    {
        key: 'breakConverted',
        label: 'Break points converted',
        kind: 'ratio',
        won: 'breakPointsWon',
        total: 'breakPointChances',
    },
    {
        key: 'breakSaved',
        label: 'Break points saved',
        kind: 'ratio',
        won: 'breakPointsSaved',
        total: 'breakPointsSaveFaced',
    },
    { key: 'acesPerServiceGame', label: 'Aces per service game', kind: 'rate' },
    { key: 'doubleFaultsPerServiceGame', label: 'Double faults per service game', kind: 'rate' },
];

export const MATCHUP_COPY = {
    never: "They haven't played each other on tour yet.",
    noHistory: 'No stored match history for this pair.',
    noStats: 'No serve stats for these matches yet.',
    creditBefore: 'Match history adapted from Jeff Sackmann / Tennis Abstract, ',
    creditLicense: 'CC BY-NC-SA 4.0',
    creditHref: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    showAll: 'Show all surfaces',
    missing: "We couldn't find this matchup.",
    backToday: 'Back to Today',
    error: "Couldn't load this matchup. Try again.",
    retry: 'Retry',
    back: 'Back',
    timeTba: 'Time TBA',
    noStatsTag: 'No stats',
    h2hLink: 'Head-to-head \u203a',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EN = '\u2013';

export function safePlayerId(raw) {
    const text = String(raw == null ? '' : raw).trim();
    return ID_RE.test(text) ? text : '';
}

export function comparePlayerIds(a, b) {
    if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
        const diff = Number(a) - Number(b);
        if (diff !== 0) return diff < 0 ? -1 : 1;
    }
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
}

export function sortPair(a, b) {
    const left = safePlayerId(a);
    const right = safePlayerId(b);
    if (!left || !right || left === right) return null;
    return comparePlayerIds(left, right) <= 0 ? [left, right] : [right, left];
}

function encodeId(id) {
    return encodeURIComponent(id).replace(/-/g, '%2D');
}

function decodeId(part) {
    try {
        return safePlayerId(decodeURIComponent(String(part || '')));
    } catch {
        return '';
    }
}

function tourSegment(tour) {
    const value = String(tour || '').trim().toLowerCase();
    return value === 'atp' || value === 'wta' ? value : '';
}

export function matchupPath(a, b, tour) {
    const pair = sortPair(a, b);
    if (!pair) return '';
    const segment = `${encodeId(pair[0])}-${encodeId(pair[1])}`;
    const tourPart = tourSegment(tour);
    return tourPart ? `/matchup/${tourPart}/${segment}` : `/matchup/${segment}`;
}

export function parseMatchupSegment(segment) {
    const parts = String(segment || '').split('-');
    if (parts.length !== 2) return { invalid: true };
    const a = decodeId(parts[0]);
    const b = decodeId(parts[1]);
    const pair = sortPair(a, b);
    if (!pair) return { invalid: true };
    return {
        a: pair[0],
        b: pair[1],
        invalid: false,
        swapped: pair[0] !== a || pair[1] !== b,
    };
}

export function parseMatchupPath(pathname) {
    const path = String(pathname || '/').split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
    const scoped = path.match(/\/matchup\/(atp|wta)\/([^/]+)$/i);
    if (scoped) {
        const parsed = parseMatchupSegment(scoped[2]);
        if (!parsed || parsed.invalid) return parsed;
        const tour = scoped[1].toLowerCase();
        return {
            ...parsed,
            tour: tour === 'wta' ? 'WTA' : 'ATP',
            tourCase: scoped[1] !== tour,
        };
    }
    const match = path.match(/\/matchup\/([^/]+)$/);
    if (!match) return null;
    return parseMatchupSegment(match[1]);
}

export function matchupRequestUrl(a, b, tour) {
    const pair = sortPair(a, b);
    if (!pair) return '';
    const tourPart = tourSegment(tour);
    const tourQuery = tourPart ? `&tour=${tourPart.toUpperCase()}` : '';
    return `/api/matchup?a=${encodeURIComponent(pair[0])}&b=${encodeURIComponent(pair[1])}${tourQuery}`;
}

export function formatLongDate(iso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!match) return '';
    const month = MONTHS[Number(match[2]) - 1];
    if (!month) return '';
    return `${month} ${Number(match[3])}, ${match[1]}`;
}

export function formatShortDate(iso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!match) return '';
    const month = MONTHS_SHORT[Number(match[2]) - 1];
    if (!month) return '';
    return `${month} ${Number(match[3])}, ${match[1]}`;
}

export function surfaceWord(id) {
    if (id === 'hard') return 'hard';
    if (id === 'clay') return 'clay';
    if (id === 'grass') return 'grass';
    return 'all surfaces';
}

export function filterEmptyCopy(surface) {
    return `No meetings on ${surfaceWord(surface)} in this period.`;
}

export function tourAverageCopy(surface) {
    return `Not enough meetings for head-to-head stats. Showing each player's tour average on ${surfaceWord(surface)}.`;
}

function matchCount(n) {
    const count = Number.isFinite(Number(n)) ? Number(n) : 0;
    return `${count} ${count === 1 ? 'match' : 'matches'}`;
}

export function footerCopy(n, iso) {
    const date = formatLongDate(iso);
    const phrase = `Serve stats from ${matchCount(n)}`;
    return date ? `${phrase} \u00b7 data through ${date}` : phrase;
}

function footerLine(mode, n, aN, bN, nameA, nameB, iso, includesChallenger) {
    if (mode === 'h2h') return footerCopy(n, iso);
    const aCount = Number.isFinite(Number(aN)) ? Number(aN) : 0;
    const bCount = Number.isFinite(Number(bN)) ? Number(bN) : 0;
    const word = aCount === 1 ? 'match' : 'matches';
    const lead = includesChallenger ? 'Tour and Challenger averages' : 'Tour averages';
    const phrase = `${lead} from ${aCount} ${word} (${lastName(nameA)}) and ${bCount} (${lastName(nameB)})`;
    const date = formatLongDate(iso);
    return date ? `${phrase} \u00b7 data through ${date}` : phrase;
}

export function displayEventName(name) {
    const text = String(name || '').trim();
    if (text === 'Us Open') return 'US Open';
    if (text === 'Tour Finals') return 'ATP Finals';
    return text;
}

export function eventYearLabel(meeting) {
    const event = displayEventName(meeting && meeting.event);
    const year = String(meeting && meeting.date || '').slice(0, 4);
    if (event && /^\d{4}$/.test(year) && !event.includes(year)) return `${event} ${year}`;
    return event;
}

// The parenthetical tie-break number is the set loser's points. In an h2h
// set that value is tiebreak.p2, whichever player lost the set. Taking the
// lower of p1 and p2 can show the wrong parenthetical.
export function formatSetScores(sets) {
    if (!Array.isArray(sets) || !sets.length) return '';
    const parts = [];
    for (const set of sets) {
        const p1 = Number(set && set.p1);
        const p2 = Number(set && set.p2);
        if (!Number.isFinite(p1) || !Number.isFinite(p2)) continue;
        let bit = `${p1}${EN}${p2}`;
        const loserPoints = set && set.tiebreak ? Number(set.tiebreak.p2) : NaN;
        if (Number.isFinite(loserPoints)) bit += `(${loserPoints})`;
        parts.push(bit);
    }
    return parts.join(' ');
}

export function displayScore(score, sets) {
    const fromSets = formatSetScores(sets);
    const raw = fromSets || String(score || '').trim();
    if (!raw) return '';
    if (/^(w\/o|walkover)$/i.test(raw)) return 'Walkover';
    return raw
        .replace(/(\d)\s*-\s*(\d)/g, `$1${EN}$2`)
        .replace(/\bRET\b/gi, 'Ret.');
}

export function recordThroughCopy(meeting) {
    const label = eventYearLabel(meeting);
    return label ? `Record through ${label}` : '';
}

export function recordAsOfCopy(iso) {
    const date = formatLongDate(iso);
    return date ? `Record as of ${date}` : '';
}

export function rateLimitCopy(seconds) {
    if (seconds == null || seconds === '') return 'Too many requests. Try again in 60s.';
    const parsed = Number(seconds);
    const n = Number.isFinite(parsed) && parsed >= 0 ? Math.ceil(parsed) : 60;
    return `Too many requests. Try again in ${n}s.`;
}

export function normalizeSurface(value) {
    const raw = String(value || '').trim().toLowerCase();
    if (raw.includes('clay')) return 'clay';
    if (raw.includes('grass')) return 'grass';
    return 'hard';
}

function finite(value) {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

export function formatPct(value) {
    const n = finite(value);
    if (n == null) return { text: EN, value: null };
    const rounded = Math.round(n);
    return { text: `${rounded}%`, value: rounded };
}

export function formatRate(value) {
    const n = finite(value);
    if (n == null) return { text: EN, value: null };
    const rounded = Math.round(n * 100) / 100;
    return { text: String(rounded), value: rounded };
}

export function formatRatio(won, total) {
    const attempts = finite(total);
    const made = finite(won);
    if (attempts == null || attempts <= 0 || made == null || made < 0) {
        return { text: EN, value: null };
    }
    const pct = Math.round((made / attempts) * 100);
    return { text: `${made}/${attempts} \u00b7 ${pct}%`, value: pct };
}

function lastName(name) {
    const parts = String(name || '').trim().split(/\s+/);
    return parts[parts.length - 1] || '';
}

function rankText(rank) {
    if (rank == null || rank === '') return '';
    const text = String(rank).trim();
    if (!text || text === 'null') return '';
    return text.startsWith('#') ? text : `#${text}`;
}

function anchorIso(payload) {
    const dates = [payload && payload.recordAsOf, payload && payload.statsThrough]
        .map((value) => String(value || '').slice(0, 10))
        .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value))
        .sort();
    return dates.length ? dates[dates.length - 1] : '';
}

function spanStart(anchor, span) {
    if (!anchor || span === 'career') return '';
    const [year, month, day] = anchor.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (span === '2y') date.setUTCFullYear(date.getUTCFullYear() - 2);
    else date.setUTCMonth(date.getUTCMonth() - 12);
    const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(date.getUTCDate()).padStart(2, '0');
    return `${date.getUTCFullYear()}-${mm}-${dd}`;
}

export function meetingInFilter(meeting, surface, span, anchor) {
    if (!meeting || typeof meeting !== 'object') return false;
    if (surface !== 'all' && normalizeSurface(meeting.surface) !== surface) return false;
    if (span === 'career') return true;
    const day = String(meeting.date || '').slice(0, 10);
    const start = spanStart(anchor, span);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !start) return false;
    return day >= start && day <= anchor;
}

function sideOf(block, key) {
    const side = block && block[key];
    return side && typeof side === 'object' ? side : null;
}

function meetingLevel(meeting) {
    return String(meeting && meeting.level || 'tour').toLowerCase() === 'challenger' ? 'challenger' : 'tour';
}

function sampleCount(block, meetings) {
    if (block && Number.isFinite(Number(block.n))) return Number(block.n);
    // Record, surface splits, and the stats blocks are tour-level only.
    // A Challenger meeting can appear in the list without adding to that count.
    return (meetings || []).filter((meeting) => meeting && meeting.hasStats && meetingLevel(meeting) === 'tour').length;
}

function blockAt(map, surface, span) {
    if (!map || typeof map !== 'object') return null;
    // Fixtures use all:career. The live API uses career-all.
    const block = map[`${surface}:${span}`] || map[`${span}-${surface}`];
    return block && typeof block === 'object' ? block : null;
}

function highs(a, b) {
    if (a == null || b == null || a === b) return [false, false];
    return [a > b, b > a];
}

function statCells(row, aSide, bSide) {
    if (row.kind === 'ratio') {
        const a = formatRatio(aSide && aSide[row.won], aSide && aSide[row.total]);
        const b = formatRatio(bSide && bSide[row.won], bSide && bSide[row.total]);
        const [aHi, bHi] = highs(a.value, b.value);
        return { aText: a.text, bText: b.text, aHi, bHi };
    }
    const format = row.kind === 'rate' ? formatRate : formatPct;
    const a = format(aSide && aSide[row.key]);
    const b = format(bSide && bSide[row.key]);
    const [aHi, bHi] = highs(a.value, b.value);
    return { aText: a.text, bText: b.text, aHi, bHi };
}

export function faceOffRows(aSide, bSide) {
    return STAT_ROWS.map((row) => ({
        label: row.label,
        ...statCells(row, aSide, bSide),
    }));
}

function playerModel(player, flagFn) {
    const name = player && player.name ? String(player.name) : 'Player';
    const country = player && player.country ? String(player.country) : '';
    const flag = country && typeof flagFn === 'function' ? flagFn(country) : '';
    return {
        id: player && player.id != null ? String(player.id) : '',
        name,
        rank: rankText(player && player.rank),
        country,
        flag: flag && flag !== '🏳' ? flag : (country ? flag : ''),
    };
}

function orderPlayers(players, a, b, flagFn) {
    const list = Array.isArray(players) ? players : [];
    const left = list.find((player) => player && String(player.id) === String(a)) || list[0] || null;
    const right = list.find((player) => player && String(player.id) === String(b)) || list[1] || null;
    return [playerModel(left, flagFn), playerModel(right, flagFn)];
}

export function shareTitle(players) {
    const a = players && players[0] && players[0].name;
    const b = players && players[1] && players[1].name;
    if (!a || !b || a === 'Player' || b === 'Player') return 'TennisWorld';
    return `${a} vs ${b} \u2014 TennisWorld`;
}

export function lastMetLine(meeting, players) {
    if (!meeting || typeof meeting !== 'object') return '';
    const year = String(meeting.date || '').slice(0, 4);
    const event = displayEventName(meeting.event);
    const eventLabel = year && event && !event.includes(year) ? `${event} ${year}` : event;
    const winner = (players || []).find((player) => String(player.id) === String(meeting.winnerId));
    const who = winner ? lastName(winner.name) : '';
    const score = meeting.walkover ? 'Walkover' : displayScore(meeting.score, meeting.setScores);
    const result = who && score ? `${who} won ${score}` : (who || score);
    const bits = [eventLabel, meeting.round, result].map((bit) => String(bit || '').trim()).filter(Boolean);
    if (!bits.length) return '';
    return `Last met: ${bits.join(' \u00b7 ')}`;
}

function contextLine(upcoming) {
    if (!upcoming || typeof upcoming !== 'object') return '';
    const event = String(upcoming.event || '').trim();
    const round = String(upcoming.round || '').trim();
    if (!event && !round) return '';
    const time = String(upcoming.startLocal || upcoming.time || '').trim() || MATCHUP_COPY.timeTba;
    return [event, round, time].filter(Boolean).join(' \u00b7 ');
}

function splitsOf(bySurface) {
    const rows = ['hard', 'clay', 'grass'].map((id) => {
        const cell = bySurface && bySurface[id] ? bySurface[id] : {};
        const a = Number(cell.a) || 0;
        const b = Number(cell.b) || 0;
        return { id, a, b, total: a + b };
    }).filter((row) => row.id !== 'grass' || row.total > 0);
    const sum = rows.reduce((n, row) => n + row.total, 0);
    return rows.map((row) => ({
        id: row.id,
        label: row.id.charAt(0).toUpperCase() + row.id.slice(1),
        a: row.a,
        b: row.b,
        share: sum > 0 ? row.total / sum : 0,
        text: `${row.id.charAt(0).toUpperCase() + row.id.slice(1)} ${row.a}${EN}${row.b}`,
    }));
}

function meetingRows(meetings, players) {
    return [...(meetings || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).map((meeting) => {
        const winner = players.find((player) => String(player.id) === String(meeting.winnerId));
        const surfaceId = normalizeSurface(meeting.surface);
        return {
            date: '',
            event: eventYearLabel(meeting),
            surfaceId,
            surface: surfaceId.charAt(0).toUpperCase() + surfaceId.slice(1),
            round: String(meeting.round || ''),
            score: meeting.walkover ? 'Walkover' : displayScore(meeting.score, meeting.setScores),
            winner: winner ? winner.name : '',
            noStats: meeting.hasStats !== true,
            challenger: meetingLevel(meeting) === 'challenger',
        };
    });
}

function sampleLabel(n) {
    return `in ${matchCount(n)}`;
}

export function presentLoading() {
    return { status: 'loading', title: 'TennisWorld' };
}

export function presentMissing() {
    return {
        status: 'missing',
        title: 'TennisWorld',
        message: MATCHUP_COPY.missing,
        backLabel: MATCHUP_COPY.backToday,
    };
}

export function presentError() {
    return {
        status: 'error',
        title: 'TennisWorld',
        message: MATCHUP_COPY.error,
        retryLabel: MATCHUP_COPY.retry,
    };
}

export function presentLimited(seconds) {
    return {
        status: 'limited',
        title: 'TennisWorld',
        message: rateLimitCopy(seconds),
    };
}

export function presentMatchup(payload, options = {}) {
    const data = payload && typeof payload === 'object' ? payload : {};
    const surface = SURFACES.some((item) => item.id === options.surface) ? options.surface : 'all';
    const span = SPANS.some((item) => item.id === options.span) ? options.span : 'career';
    const flagFn = typeof options.flag === 'function' ? options.flag : null;
    const pair = sortPair(
        options.a || (data.players && data.players[0] && data.players[0].id),
        options.b || (data.players && data.players[1] && data.players[1].id),
    );
    const ids = pair || ['', ''];
    const players = orderPlayers(data.players, ids[0], ids[1], flagFn);
    const anchor = anchorIso(data);
    const allMeetings = Array.isArray(data.meetings) ? data.meetings.filter(Boolean) : [];
    const filtered = allMeetings.filter((meeting) => meetingInFilter(meeting, surface, span, anchor));
    const record = data.record && typeof data.record === 'object' ? data.record : {};
    const winsA = Number(record.a) || 0;
    const winsB = Number(record.b) || 0;
    const met = allMeetings.length > 0 || winsA + winsB > 0;
    const h2hBlock = blockAt(data.stats, surface, span);
    const n = sampleCount(h2hBlock, filtered);
    let mode = 'h2h';
    // Live API today omits history. Only an explicit stored:false means the
    // pair has no stored history. A bare 0-0 from the current API stays 0-0.
    if (data.history && data.history.stored === false) mode = 'nohistory';
    else if (!met) mode = 'never';
    else if (!filtered.length) mode = 'empty';
    else if (data.linked === false) mode = 'nostats';
    else if (n >= MIN_H2H_MEETINGS && h2hBlock) mode = 'h2h';
    else if (n > 0) mode = 'tour';
    else mode = 'nostats';

    const tourBlock = blockAt(data.tourAvg, surface, span) || blockAt(data.tourAvg, 'all', 'career');
    const active = mode === 'h2h' ? h2hBlock : mode === 'tour' || mode === 'never' ? tourBlock : null;
    const aSide = sideOf(active, 'a');
    const bSide = sideOf(active, 'b');
    const rows = active ? faceOffRows(aSide, bSide) : [];
    const aN = aSide && Number.isFinite(Number(aSide.n)) ? Number(aSide.n) : (mode === 'h2h' ? n : 0);
    const bN = bSide && Number.isFinite(Number(bSide.n)) ? Number(bSide.n) : (mode === 'h2h' ? n : 0);
    const leader = winsA === winsB ? '' : winsA > winsB ? 'a' : 'b';
    const last = data.lastMeeting && typeof data.lastMeeting === 'object'
        ? data.lastMeeting
        : [...allMeetings].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];

    return {
        status: 'ready',
        mode,
        title: shareTitle(players),
        players,
        context: contextLine(options.upcoming || data.upcoming),
        recordText: mode === 'nohistory' ? '' : `${winsA}${EN}${winsB}`,
        leader: mode === 'nohistory' ? '' : leader,
        lastMet: met && mode !== 'nohistory' ? lastMetLine(last, players) : '',
        recordAsOf: mode === 'nohistory' ? '' : recordThroughCopy(last),
        splits: (splitsOf(record.bySurface).some((row) => row.a + row.b > 0) ? splitsOf(record.bySurface) : []),
        surface,
        span,
        message: mode === 'nohistory'
            ? MATCHUP_COPY.noHistory
            : mode === 'never'
            ? MATCHUP_COPY.never
            : mode === 'empty'
                ? filterEmptyCopy(surface)
                : mode === 'nostats'
                    ? MATCHUP_COPY.noStats
                    : mode === 'tour' || mode === 'never'
                        ? ''
                        : '',
        tourNote: mode === 'never' || mode === 'tour' ? tourAverageCopy(mode === 'never' ? (surface || 'all') : surface) : '',
        showAllSurfaces: mode === 'empty' && surface !== 'all',
        rows,
        aSample: active ? sampleLabel(aN) : '',
        bSample: active ? sampleLabel(bN) : '',
        footer: active
            ? footerLine(
                mode,
                n,
                aN,
                bN,
                players[0].name,
                players[1].name,
                data.statsThrough,
                !!(data.tourAvg && data.tourAvg.includesChallenger === true),
            )
            : '',
        meetings: mode === 'never' || mode === 'empty' || mode === 'nohistory' ? [] : meetingRows(filtered, players),
        showMeetings: mode === 'h2h' || mode === 'tour' || mode === 'nostats',
        showCredit: !!(data.source && data.source.matchLog === true) && mode !== 'nohistory' && mode !== 'never',
        creditBefore: MATCHUP_COPY.creditBefore,
        creditLicense: MATCHUP_COPY.creditLicense,
        creditHref: MATCHUP_COPY.creditHref,
    };
}
