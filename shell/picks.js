// Member picks view model. The server is the only authority on lock, validity,
// and points. This module renders locksAtUtc and grades it already received.
// It never sends times, scores, odds, or points.

import { formatClock, formatDayLabel, formatMatchWhen, localDateISO } from './derive.js';
import { matchupPath } from './matchup.js';

// Optional pick confidence. The server accepts an integer 50-99 or null.
export const PICKS_CONFIDENCE_ENABLED = true;
export const CONFIDENCE_MIN = 50;
export const CONFIDENCE_MAX = 99;
export const CONFIDENCE_CHIPS = [50, 60, 70, 80, 90];
export const CONFIDENCE_SAVE_MS = 600;

export const PICKS_COPY = {
    open: 'Open',
    mine: 'My picks',
    leaders: 'Leaderboard',
    emptyOpen: 'No matches to pick right now. Check back soon.',
    yes: 'Yes',
    no: 'No',
    retry: 'Retry',
    freePick: 'Free pick · 1 point if you\'re right',
    howSure: 'How sure are you? Optional',
    clearConfidence: 'Clear',
    emptyMine: "You haven't made any picks yet.",
    emptyBoard: 'No results yet. Points show up after the first match finishes.',
    locked: 'Locked',
    lockedError: 'That match is locked.',
    saveError: "Couldn't save your pick. Try again.",
    saveHeld: "Couldn't save this pick.",
    signInSave: 'Sign in to save your pick.',
    boardPaused: "The leaderboard is paused. Picks on matches that finish during the pause won't count.",
    pausedAll: 'Picks are paused while we update the schedule.',
    matchPaused: 'This match is paused while we update the schedule.',
    pausedAtp: 'ATP picks are paused while we update the schedule.',
    pausedWta: 'WTA picks are paused while we update the schedule.',
    someHidden: 'Some matches are missing while we update the schedule.',
    notCountedCorrect: 'Correct \u00b7 Not counted',
    notCountedWrong: 'Wrong \u00b7 Not counted',
    pending: 'Pending',
    correct: 'Correct',
    wrong: 'Wrong',
    plus: '+1',
    check: '\u2713',
    cross: '\u2717',
    member: 'Member',
    tba: 'Time TBA',
};

export const PICK_SEGMENTS = [
    { id: 'open', label: PICKS_COPY.open },
    { id: 'mine', label: PICKS_COPY.mine },
    { id: 'leaders', label: PICKS_COPY.leaders },
];

const HOUR_MS = 60 * 60 * 1000;

export function displayNameOf(value) {
    if (typeof value !== 'string') return PICKS_COPY.member;
    const name = value.trim();
    return name || PICKS_COPY.member;
}

export function voidReasonLabel(reason) {
    if (reason === 'walkover') return 'Walkover';
    if (reason === 'cancelled') return 'Cancelled';
    if (reason === 'player_changed') return 'Player changed';
    return 'Void';
}

export function accuracyOf(points, graded) {
    const scored = Number(points);
    const decided = Number(graded);
    if (!Number.isFinite(scored) || !Number.isFinite(decided) || decided <= 0) return null;
    return scored / decided;
}

export function accuracyLabel(points, graded) {
    const value = accuracyOf(points, graded);
    if (value == null) return '';
    return `${Math.round(value * 100)}%`;
}

// One point is "1 pt". Every other count, including zero, is "N pts".
export function pointsLabel(points) {
    const n = Number(points);
    const value = Number.isFinite(n) ? n : 0;
    return value === 1 ? '1 pt' : `${value} pts`;
}

export function retryAfterSeconds(header, now = Date.now()) {
    if (header == null || header === '') return null;
    const text = String(header).trim();
    if (/^\d+(\.\d+)?$/.test(text)) return Math.max(0, Math.ceil(Number(text)));
    const when = Date.parse(text);
    if (!Number.isFinite(when)) return null;
    return Math.max(0, Math.ceil((when - now) / 1000));
}

export function rateLimitMessage(seconds) {
    if (seconds == null || seconds === '') return 'Too many changes. Try again in 60s.';
    const parsed = Number(seconds);
    const n = Number.isFinite(parsed) && parsed >= 0 ? Math.ceil(parsed) : 60;
    return `Too many changes. Try again in ${n}s.`;
}

function weekdayShort(iso, timeZone) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(date);
    } catch {
        return '';
    }
}

export function lockLabel(match, now, timeZone) {
    const row = match || {};
    if (row.locked) return PICKS_COPY.locked;
    const at = Date.parse(row.locksAtUtc || '');
    const clock = Number(now);
    if (!Number.isFinite(at) || !Number.isFinite(clock)) return '';
    if (at <= clock) return PICKS_COPY.locked;
    if (row.lockKind === 'day_start') {
        const day = weekdayShort(row.locksAtUtc, timeZone);
        const time = formatClock(row.locksAtUtc, timeZone);
        if (!day || !time) return '';
        return `Locks ${day} ${time}`;
    }
    const remaining = at - clock;
    if (remaining < HOUR_MS) {
        return `Locks in ${Math.ceil(remaining / 60000)} min`;
    }
    const time = formatClock(row.locksAtUtc, timeZone);
    return time ? `Locks at ${time}` : '';
}

export function matchSubline(match, timeZone, now) {
    const round = match && typeof match.round === 'string' ? match.round.trim() : '';
    let time = PICKS_COPY.tba;
    if (match && match.startsAtUtc) {
        const when = formatMatchWhen({ startsAtUtc: match.startsAtUtc }, timeZone, now);
        if (when) time = when;
    }
    return round ? `${round} \u00b7 ${time}` : time;
}

export function displayPlayerName(value) {
    if (typeof value !== 'string') return 'Player';
    const name = value.trim();
    return name || 'Player';
}

export function questionTitle(playerA, playerB) {
    return `Will ${displayPlayerName(playerA)} beat ${displayPlayerName(playerB)}?`;
}

export function startTimeLabel(match, timeZone, now) {
    if (match && match.startsAtUtc) {
        const when = formatMatchWhen({ startsAtUtc: match.startsAtUtc }, timeZone, now);
        if (when) return when;
    }
    return PICKS_COPY.tba;
}

export function cardEventLine(match, timeZone, now) {
    const event = match && typeof match.tournamentName === 'string' ? match.tournamentName.trim() : '';
    const round = match && typeof match.round === 'string' ? match.round.trim() : '';
    const time = startTimeLabel(match, timeZone, now);
    return [event, round, time].filter(Boolean).join(' \u00b7 ');
}

export function emptyOpenCopy(nextEvent) {
    const event = nextEvent && typeof nextEvent.event === 'string' ? nextEvent.event.trim() : '';
    const day = nextEvent && typeof nextEvent.day === 'string' ? nextEvent.day.trim() : '';
    if (event && day) return `No matches open for picks right now. Next: ${event} starts ${day}.`;
    return PICKS_COPY.emptyOpen;
}

export function nextPickEvent(tournaments, now, timeZone) {
    const rows = Array.isArray(tournaments) ? tournaments : [];
    if (!rows.length) return null;
    const today = localDateISO(now == null ? Date.now() : now, timeZone || 'UTC');
    if (!today) return null;
    const next = rows
        .filter((tournament) => tournament && tournament.tierClass === 'tour')
        .filter((tournament) => tournament.startDate && tournament.startDate >= today)
        .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate))
            || String(a.name || '').localeCompare(String(b.name || '')))[0];
    if (!next) return null;
    const event = typeof next.name === 'string' ? next.name.trim() : '';
    const day = formatDayLabel(next.startDate, now, timeZone || 'UTC');
    if (!event || !day) return null;
    return { event, day };
}

export function clampConfidence(value) {
    if (typeof value !== 'number' || !Number.isInteger(value)) return null;
    if (value < CONFIDENCE_MIN || value > CONFIDENCE_MAX) return null;
    return value;
}

export function readConfidenceField(row) {
    if (!row || typeof row !== 'object') return null;
    if (!Object.prototype.hasOwnProperty.call(row, 'confidence')) return null;
    if (row.confidence == null) return null;
    return clampConfidence(row.confidence);
}

export function stepConfidence(value, delta) {
    const current = clampConfidence(value);
    const step = Number(delta);
    if (current == null || !Number.isInteger(step) || step === 0) return current;
    return clampConfidence(current + step);
}

export function readPriceField(row) {
    if (!row || typeof row !== 'object') return null;
    if (!Object.prototype.hasOwnProperty.call(row, 'price')) return null;
    const value = row.price;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) return value.trim();
    return null;
}

export function confidenceView(match, options = {}) {
    if (!PICKS_CONFIDENCE_ENABLED && options.force !== true) return null;
    const picked = match && match.pick;
    if (!picked) return { kind: 'none' };
    const locked = Boolean(match.locked);
    const value = clampConfidence(match.confidence);
    const player = picked === match.player1Key
        ? displayPlayerName(match.player1Name)
        : picked === match.player2Key
            ? displayPlayerName(match.player2Name)
            : '';
    if (locked) {
        if (value == null) return { kind: 'none' };
        return { kind: 'locked', text: `You said ${value}%`, value };
    }
    if (value == null) {
        return { kind: 'blank', prompt: PICKS_COPY.howSure, chips: CONFIDENCE_CHIPS.slice() };
    }
    return {
        kind: 'set',
        text: `${value}% sure ${player} wins`,
        value,
        player,
    };
}

function text(value) {
    return typeof value === 'string' ? value : value == null ? '' : String(value);
}

export function readOpenPayload(data) {
    const rows = data && Array.isArray(data.matches) ? data.matches : [];
    return rows.map((row) => {
        if (!row || typeof row !== 'object') return null;
        const matchKey = text(row.matchKey).trim();
        if (!matchKey) return null;
        const pick = typeof row.pick === 'string' && row.pick ? row.pick : null;
        return {
            matchKey,
            tournamentKey: text(row.tournamentKey),
            tournamentName: text(row.tournamentName),
            tour: text(row.tour),
            tier: text(row.tier),
            round: text(row.round),
            date: text(row.date),
            startsAtUtc: text(row.startsAtUtc),
            locksAtUtc: text(row.locksAtUtc),
            lockKind: text(row.lockKind),
            status: text(row.status),
            player1Key: text(row.player1Key),
            player1Name: text(row.player1Name),
            player2Key: text(row.player2Key),
            player2Name: text(row.player2Name),
            pick,
            savedPick: pick,
            locked: false,
            generation: 0,
            price: readPriceField(row),
            confidence: readConfidenceField(row),
            savedConfidence: readConfidenceField(row),
        };
    }).filter(Boolean);
}

export function readMinePayload(data) {
    const rows = data && Array.isArray(data.picks) ? data.picks : [];
    return rows.map((row) => {
        if (!row || typeof row !== 'object') return null;
        const matchKey = text(row.matchKey).trim();
        if (!matchKey) return null;
        const result = row.result === 'correct' || row.result === 'wrong' || row.result === 'void'
            ? row.result
            : 'pending';
        return {
            matchKey,
            tournamentName: text(row.tournamentName),
            round: text(row.round),
            status: text(row.status),
            result,
            voidReason: result === 'void' ? (row.voidReason == null ? null : text(row.voidReason)) : null,
            pickedPlayerKey: text(row.pickedPlayerKey),
            pickedPlayerName: text(row.pickedPlayerName),
            player1Key: text(row.player1Key),
            player1Name: text(row.player1Name),
            player2Key: text(row.player2Key),
            player2Name: text(row.player2Name),
            counts: row.counts === true ? true : row.counts === false ? false : null,
            confidence: readConfidenceField(row),
            lockedAt: row.lockedAt == null || row.lockedAt === '' ? null : row.lockedAt,
            startsAtUtc: text(row.startsAtUtc),
            locksAtUtc: text(row.locksAtUtc),
            state: typeof row.state === 'string' ? row.state : '',
            provisionalResult: row.provisionalResult === 'correct' || row.provisionalResult === 'wrong' || row.provisionalResult === 'void'
                ? row.provisionalResult
                : '',
        };
    }).filter(Boolean);
}

const MINE_STATES = new Set([
    'open', 'paused', 'locked', 'provisional', 'settled_won', 'settled_lost', 'not_counted', 'void',
]);
const MINE_FILTERS = new Set(['open', 'locked', 'settled', 'void']);

export function readMineSummary(data) {
    const summary = data && data.summary && typeof data.summary === 'object' ? data.summary : null;
    if (!summary) return null;
    const open = Number(summary.open);
    const locked = Number(summary.locked);
    const settled = Number(summary.settled);
    const voidCount = Number(summary.void);
    if (![open, locked, settled, voidCount].every((n) => Number.isFinite(n) && n >= 0)) return null;
    return { open, locked, settled, void: voidCount };
}

export function mineFilterOf(value) {
    return MINE_FILTERS.has(value) ? value : '';
}

function bucketForState(state) {
    if (state === 'open' || state === 'paused') return 'open';
    if (state === 'locked' || state === 'provisional') return 'locked';
    if (state === 'settled_won' || state === 'settled_lost' || state === 'not_counted') return 'settled';
    if (state === 'void') return 'void';
    return '';
}

function startMs(value) {
    if (value == null || value === '') return NaN;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : NaN;
}

function openMatchFor(row, openMatches) {
    if (!openMatches || !row) return null;
    if (typeof openMatches.get === 'function') return openMatches.get(row.matchKey) || null;
    return null;
}

function matchLockMs(match) {
    if (!match) return NaN;
    const lock = startMs(match.locksAtUtc);
    if (Number.isFinite(lock)) return lock;
    return startMs(match.startsAtUtc);
}

export function deriveMineState(row, openMatches, now) {
    if (row && MINE_STATES.has(row.state)) return row.state;
    if (!row) return 'open';
    if (row.result === 'void') return 'void';
    if (row.result === 'correct' || row.result === 'wrong') {
        return row.counts === false ? 'not_counted' : (row.result === 'correct' ? 'settled_won' : 'settled_lost');
    }
    if (row.lockedAt != null && row.lockedAt !== '') return 'locked';
    const match = openMatchFor(row, openMatches);
    if (!match) return 'paused';
    const clock = Number.isFinite(now) ? now : Date.now();
    const when = matchLockMs(match);
    if (Number.isFinite(when) && when <= clock) return 'locked';
    return 'open';
}

export function mineBucketCounts(rows, summary, openMatches, now) {
    if (summary) {
        return {
            open: summary.open,
            locked: summary.locked,
            settled: summary.settled,
            void: summary.void,
        };
    }
    const counts = { open: 0, locked: 0, settled: 0, void: 0 };
    (rows || []).forEach((row) => {
        const bucket = bucketForState(deriveMineState(row, openMatches, now));
        if (bucket) counts[bucket] += 1;
    });
    return counts;
}

function mineStateLabel(state, row) {
    if (state === 'settled_won') return 'Correct +1';
    if (state === 'settled_lost') return 'Wrong';
    if (state === 'provisional') {
        if (row.provisionalResult === 'wrong') return 'Wrong \u00b7 Not final yet';
        if (row.provisionalResult === 'void') return 'Void \u00b7 Not final yet';
        if (row.provisionalResult === 'correct') return 'Correct \u00b7 Not final yet';
        if (row.result === 'wrong') return PICKS_COPY.wrong;
        if (row.result === 'void') {
            const reason = voidReasonLabel(row.voidReason);
            return reason === 'Void' ? 'Void' : `Void \u00b7 ${reason}`;
        }
        if (row.result === 'correct') return row.counts === false ? PICKS_COPY.notCountedCorrect : 'Correct +1';
        return PICKS_COPY.pending;
    }
    if (state === 'not_counted') return row.result === 'wrong' ? PICKS_COPY.notCountedWrong : PICKS_COPY.notCountedCorrect;
    if (state === 'void') {
        const reason = voidReasonLabel(row.voidReason);
        return reason === 'Void' ? 'Void' : `Void \u00b7 ${reason}`;
    }
    if (state === 'locked' || state === 'paused') return state === 'paused' ? PICKS_COPY.matchPaused : PICKS_COPY.locked;
    if (state === 'open') return 'Change';
    return PICKS_COPY.pending;
}

export function mineEmptyCopy(filter, total) {
    if (!total) return PICKS_COPY.emptyMine;
    if (filter === 'open') return 'No open picks.';
    if (filter === 'locked') return 'Nothing locked right now.';
    if (filter === 'settled') return 'No results yet. Picks settle after the match finishes.';
    if (filter === 'void') return 'No void picks.';
    return '';
}

export function readSomeHidden(data) {
    return Boolean(data && data.someHidden === true);
}

export function readPausedTours(data) {
    const raw = data && Array.isArray(data.pausedTours) ? data.pausedTours : [];
    const tours = [];
    raw.forEach((item) => {
        if ((item === 'ATP' || item === 'WTA') && !tours.includes(item)) tours.push(item);
    });
    return tours;
}

export function pausedTourNotice(pausedTours) {
    const tours = Array.isArray(pausedTours) ? pausedTours : [];
    const atp = tours.includes('ATP');
    const wta = tours.includes('WTA');
    if (atp && wta) return PICKS_COPY.pausedAll;
    if (wta) return PICKS_COPY.pausedWta;
    if (atp) return PICKS_COPY.pausedAtp;
    return '';
}

export function isLockedSave(status, code) {
    const key = typeof code === 'string' ? code : '';
    return key === 'locked' || (status === 409 && !key);
}

export function saveFailureCopy(status, code) {
    const key = typeof code === 'string' ? code : '';
    if (isLockedSave(status, key)) return PICKS_COPY.lockedError;
    if (key === 'other_tour' || key === 'tour_required') return PICKS_COPY.saveHeld;
    if (key === 'schedule_old') return PICKS_COPY.matchPaused;
    return '';
}

export function readLeaderboardPayload(data) {
    const rows = Array.isArray(data) ? data : [];
    return rows.map((row) => {
        if (!row || typeof row !== 'object') return null;
        const points = Number(row.points);
        const graded = Number(row.graded);
        return {
            rank: Number.isFinite(Number(row.rank)) ? Number(row.rank) : 0,
            displayName: displayNameOf(row.displayName),
            points: Number.isFinite(points) ? points : 0,
            graded: Number.isFinite(graded) ? graded : 0,
            // Only the boolean the server sets on the caller's own row. Names are not compared.
            isMe: row.isMe === true,
        };
    }).filter(Boolean);
}

export function readSavePayload(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    return {
        matchKey: text(data.matchKey),
        pickedPlayerKey: text(data.pickedPlayerKey),
        result: text(data.result || 'pending') || 'pending',
        voidReason: data.voidReason == null ? null : text(data.voidReason),
        locksAtUtc: text(data.locksAtUtc),
        confidence: readConfidenceField(data),
    };
}

export function attachMineConfidence(open, mine) {
    const byKey = new Map();
    (Array.isArray(mine) ? mine : []).forEach((row) => {
        if (row && row.matchKey) byKey.set(row.matchKey, row);
    });
    return (Array.isArray(open) ? open : []).map((match) => {
        const row = byKey.get(match.matchKey);
        const fromOpen = clampConfidence(match.confidence);
        const fromMine = row && match.pick && row.pickedPlayerKey === match.pick
            ? clampConfidence(row.confidence)
            : null;
        const confidence = fromOpen != null ? fromOpen : fromMine;
        return { ...match, confidence, savedConfidence: confidence };
    });
}

function tourRank(tour) {
    if (tour === 'ATP') return 0;
    if (tour === 'WTA') return 1;
    return 2;
}

export function groupOpenMatches(matches) {
    const groups = new Map();
    (matches || []).forEach((match) => {
        const key = match.tournamentKey || match.tournamentName || 'tournament';
        if (!groups.has(key)) {
            groups.set(key, {
                key,
                name: match.tournamentName || 'Tournament',
                tour: match.tour || '',
                matches: [],
            });
        }
        groups.get(key).matches.push(match);
    });
    const list = [...groups.values()];
    list.sort((a, b) => tourRank(a.tour) - tourRank(b.tour) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
    list.forEach((group) => {
        group.matches.sort((a, b) => {
            const as = a.startsAtUtc || a.locksAtUtc || '';
            const bs = b.startsAtUtc || b.locksAtUtc || '';
            if (as !== bs) return as < bs ? -1 : 1;
            return String(a.matchKey).localeCompare(String(b.matchKey));
        });
    });
    return list;
}

export function tallyPicks(rows) {
    let correct = 0;
    let wrong = 0;
    let points = 0;
    (rows || []).forEach((row) => {
        if (row.state === 'provisional' || row.provisionalResult) return;
        if (row.result === 'correct') {
            correct += 1;
            if (row.counts !== false) points += 1;
        } else if (row.result === 'wrong') wrong += 1;
    });
    return { correct, wrong, points };
}

export function meRecordLine(rows) {
    if (!rows || !rows.length) return '';
    const tally = tallyPicks(rows);
    return `${tally.correct}\u2013${tally.wrong} \u00b7 ${pointsLabel(tally.points)}`;
}

function pickedName(match, playerKey) {
    if (playerKey && playerKey === match.player1Key) return match.player1Name || 'Player';
    if (playerKey && playerKey === match.player2Key) return match.player2Name || 'Player';
    return '';
}

function mineRowView(row, openMatches, now) {
    const state = deriveMineState(row, openMatches, now);
    const playerA = displayPlayerName(row.player1Name);
    const playerB = displayPlayerName(row.player2Name);
    const picked = row.pickedPlayerName || pickedName(row, row.pickedPlayerKey) || 'Player';
    const label = mineStateLabel(state, row);
    return {
        matchKey: row.matchKey,
        question: questionTitle(playerA, playerB),
        line: [`You picked ${picked}`, row.tournamentName, row.round].filter(Boolean).join(' \u00b7 '),
        names: [playerA, playerB].join(' vs '),
        picked,
        meta: [row.tournamentName, row.round].filter(Boolean).join(' \u00b7 '),
        result: row.result,
        state,
        bucket: bucketForState(state),
        label,
        change: state === 'open',
        paused: state === 'paused',
        mark: '',
        extra: '',
    };
}

export function presentPicks(state, options = {}) {
    const source = state || {};
    const segment = PICK_SEGMENTS.some((item) => item.id === options.segment) ? options.segment : 'open';
    const now = Number.isFinite(options.now) ? options.now : Date.now();
    const timeZone = options.timeZone || 'UTC';
    const phase = source.phase || 'ready';
    const loading = phase === 'idle' || phase === 'loading';
    const mineRows = Array.isArray(source.mine) ? source.mine : [];
    const tally = tallyPicks(mineRows);
    const openByKey = new Map((Array.isArray(source.open) ? source.open : []).map((match) => [match.matchKey, match]));
    const mineFilter = mineFilterOf(options.mineFilter);
    const mineSummary = readMineSummary({ summary: source.mineSummary }) || source.mineSummary || null;
    const loadingNow = phase === 'idle' || phase === 'loading';
    const matchesFailed = source.openReady === false;
    const mineReady = !loadingNow && !matchesFailed;
    const mineCounts = mineReady
        ? mineBucketCounts(mineRows, mineSummary && mineSummary.open != null ? mineSummary : null, openByKey, now)
        : { open: 0, locked: 0, settled: 0, void: 0 };
    const mineViews = mineReady ? mineRows.map((row) => mineRowView(row, openByKey, now)) : [];
    const visibleMine = mineFilter ? mineViews.filter((row) => row.bucket === mineFilter) : mineViews;
    const boardRows = (Array.isArray(source.board) ? source.board : []).map((row) => ({
        rank: row.rank,
        displayName: row.displayName,
        points: row.points,
        graded: row.graded,
        accuracy: accuracyOf(row.points, row.graded),
        accuracyLabel: accuracyLabel(row.points, row.graded),
        pointsLabel: pointsLabel(row.points),
        mine: row.isMe === true,
    }));
    const pausedTours = Array.isArray(source.pausedTours) ? source.pausedTours : [];
    const bothPaused = pausedTours.includes('ATP') && pausedTours.includes('WTA');
    const openNotice = pausedTourNotice(pausedTours);
    const countingPaused = source.countingPaused === true;
    const someHidden = source.someHidden === true && !bothPaused;
    const openMatches = (Array.isArray(source.open) ? source.open : []).filter((match) => (
        !pausedTours.includes(match.tour)
    ));
    const groups = groupOpenMatches(openMatches).map((group) => ({
        key: group.key,
        name: group.name,
        tour: group.tour,
        matches: group.matches.map((match) => {
            const lockText = lockLabel(match, now, timeZone);
            const picked = match.pick || '';
            const playerA = displayPlayerName(match.player1Name);
            const playerB = displayPlayerName(match.player2Name);
            const locked = lockText === PICKS_COPY.locked;
            return {
                matchKey: match.matchKey,
                question: questionTitle(playerA, playerB),
                eventLine: cardEventLine(match, timeZone, now),
                subline: matchSubline(match, timeZone, now),
                lockText,
                locked,
                error: source.errors && source.errors[match.matchKey] ? source.errors[match.matchKey] : '',
                h2hHref: matchupPath(match.player1Key, match.player2Key, match.tour || group.tour),
                freePickLine: locked ? '' : PICKS_COPY.freePick,
                price: match.price == null ? null : match.price,
                playerAKey: match.player1Key,
                playerBKey: match.player2Key,
                playerAName: playerA,
                playerBName: playerB,
                noHint: `${playerB} wins`,
                yesPicked: Boolean(picked) && picked === match.player1Key,
                noPicked: Boolean(picked) && picked === match.player2Key,
                confidence: confidenceView({ ...match, locked }),
                players: [
                    {
                        key: match.player1Key,
                        name: playerA,
                        picked: Boolean(picked) && picked === match.player1Key,
                    },
                    {
                        key: match.player2Key,
                        name: playerB,
                        picked: Boolean(picked) && picked === match.player2Key,
                    },
                ],
            };
        }),
    }));
    const ready = phase === 'ready';
    const nextEvent = options.nextEvent || source.nextEvent || null;
    return {
        segment,
        loading,
        loadError: phase === 'error' ? (source.loadError || '') : '',
        groups,
        countingPauseNotice: ready && countingPaused && groups.length ? PICKS_COPY.boardPaused : '',
        openNotice: ready ? openNotice : '',
        someHiddenNotice: ready && someHidden ? PICKS_COPY.someHidden : '',
        emptyOpen: ready && !groups.length && !openNotice && !someHidden ? emptyOpenCopy(nextEvent) : '',
        mine: {
            showRecord: ready && mineReady && mineRows.length > 0,
            record: `${tally.correct}\u2013${tally.wrong}`,
            points: pointsLabel(tally.points),
            filter: mineFilter,
            counts: mineCounts,
            ready: mineReady,
            loadingText: loadingNow ? 'Loading your picks\u2026' : '',
            matchesError: matchesFailed && !loadingNow ? 'Couldn\'t load matches.' : '',
            chips: mineReady ? [
                { id: 'open', label: `${mineCounts.open} open`, pressed: mineFilter === 'open' },
                { id: 'locked', label: `${mineCounts.locked} locked`, pressed: mineFilter === 'locked' },
                { id: 'settled', label: `${mineCounts.settled} settled`, pressed: mineFilter === 'settled' },
            ].concat(mineCounts.void > 0 ? [{ id: 'void', label: `${mineCounts.void} void`, pressed: mineFilter === 'void' }] : []) : [
                { id: 'open', label: 'Open', pressed: false },
                { id: 'locked', label: 'Locked', pressed: false },
                { id: 'settled', label: 'Settled', pressed: false },
            ],
            rows: visibleMine,
            empty: ready && mineReady && !mineRows.length
                ? PICKS_COPY.emptyMine
                : (ready && mineReady && mineRows.length && !visibleMine.length ? mineEmptyCopy(mineFilter, mineRows.length) : ''),
            seeOpen: ready && mineReady && !mineRows.length,
            pauseNotice: ready && countingPaused && mineRows.length ? PICKS_COPY.boardPaused : '',
        },
        board: {
            rows: countingPaused ? [] : boardRows,
            empty: countingPaused ? '' : (ready && !boardRows.length ? PICKS_COPY.emptyBoard : ''),
            notice: ready && countingPaused ? PICKS_COPY.boardPaused : '',
        },
        meLine: meRecordLine(mineRows),
    };
}

function replaceMatch(open, matchKey, map) {
    return (open || []).map((match) => (match.matchKey === matchKey ? map(match) : match));
}

function upsertMine(mine, match, playerKey) {
    const row = {
        matchKey: match.matchKey,
        tournamentName: match.tournamentName || '',
        round: match.round || '',
        status: match.status || '',
        result: 'pending',
        voidReason: null,
        pickedPlayerKey: playerKey,
        pickedPlayerName: pickedName(match, playerKey),
        player1Key: match.player1Key,
        player1Name: match.player1Name,
        player2Key: match.player2Key,
        player2Name: match.player2Name,
        confidence: clampConfidence(match.confidence),
    };
    return [row, ...(mine || []).filter((item) => item.matchKey !== match.matchKey)];
}

export function reducePicks(state, action) {
    const current = state || { phase: 'ready', open: [], mine: [], board: [], errors: {} };
    const open = Array.isArray(current.open) ? current.open : [];
    const errors = { ...(current.errors || {}) };
    const base = {
        ...current,
        open,
        mine: Array.isArray(current.mine) ? current.mine : [],
        board: Array.isArray(current.board) ? current.board : [],
        errors,
        auth: '',
    };
    if (!action || !action.matchKey) return { state: base, request: null };
    const match = open.find((item) => item.matchKey === action.matchKey);
    if (!match) return { state: base, request: null };

    if (action.type === 'tap') {
        if (match.locked || !action.playerKey || match.pick === action.playerKey) {
            return { state: base, request: null };
        }
        const generation = Number(match.generation || 0) + 1;
        const opponentChanged = Boolean(match.pick) && match.pick !== action.playerKey;
        delete errors[match.matchKey];
        return {
            state: {
                ...base,
                errors,
                open: replaceMatch(open, match.matchKey, (item) => ({
                    ...item,
                    pick: action.playerKey,
                    generation,
                    confidence: opponentChanged ? null : item.confidence,
                })),
            },
            request: {
                matchKey: match.matchKey,
                playerKey: action.playerKey,
                generation,
                tour: match.tour === 'ATP' || match.tour === 'WTA' ? match.tour : '',
            },
        };
    }

    if (action.type === 'confidence') {
        if (match.locked || !match.pick) return { state: base, request: null };
        const nextValue = action.confidence == null ? null : clampConfidence(action.confidence);
        if (action.confidence != null && nextValue == null) return { state: base, request: null };
        if (clampConfidence(match.confidence) === nextValue && (match.confidence == null) === (nextValue == null)) {
            return { state: base, request: null };
        }
        const generation = Number(match.generation || 0) + 1;
        delete errors[match.matchKey];
        return {
            state: {
                ...base,
                errors,
                open: replaceMatch(open, match.matchKey, (item) => ({
                    ...item,
                    confidence: nextValue,
                    generation,
                })),
            },
            request: {
                matchKey: match.matchKey,
                playerKey: match.pick,
                generation,
                tour: match.tour === 'ATP' || match.tour === 'WTA' ? match.tour : '',
                confidence: nextValue,
            },
        };
    }

    if (action.type === 'ok') {
        const savedConfidence = action.confidence !== undefined
            ? clampConfidence(action.confidence)
            : (match.savedPick && match.savedPick !== action.playerKey ? null : clampConfidence(match.savedConfidence));
        if (action.generation != null && action.generation !== match.generation) {
            return {
                state: {
                    ...base,
                    open: replaceMatch(open, match.matchKey, (item) => ({
                        ...item,
                        savedPick: action.playerKey,
                        savedConfidence,
                    })),
                },
                request: null,
            };
        }
        delete errors[match.matchKey];
        const nextMatch = {
            ...match,
            pick: action.playerKey,
            savedPick: action.playerKey,
            confidence: savedConfidence,
            savedConfidence,
        };
        return {
            state: {
                ...base,
                errors,
                open: replaceMatch(open, match.matchKey, () => nextMatch),
                mine: upsertMine(base.mine, nextMatch, action.playerKey),
            },
            request: null,
        };
    }

    if (action.type === 'fail') {
        if (action.status === 401) {
            return {
                state: {
                    ...idleBoard(),
                    auth: 'signed-out',
                    signedOutAfterSave: true,
                },
                request: null,
            };
        }
        if (isLockedSave(action.status, action.code)) {
            errors[match.matchKey] = PICKS_COPY.lockedError;
            const nextMatch = {
                ...match,
                pick: match.savedPick || null,
                confidence: match.savedPick ? clampConfidence(match.savedConfidence) : null,
                locked: true,
            };
            return {
                state: { ...base, errors, open: replaceMatch(open, match.matchKey, () => nextMatch) },
                request: null,
            };
        }
        if (action.generation != null && action.generation !== match.generation) {
            return { state: base, request: null };
        }
        const auth = action.status === 403 ? 'guest' : '';
        if (action.status === 429) errors[match.matchKey] = rateLimitMessage(action.retryAfter);
        else if (!auth) errors[match.matchKey] = saveFailureCopy(action.status, action.code) || PICKS_COPY.saveError;
        else delete errors[match.matchKey];
        return {
            state: {
                ...base,
                auth,
                errors,
                open: replaceMatch(open, match.matchKey, (item) => ({
                    ...item,
                    pick: item.savedPick || null,
                    confidence: item.savedPick ? clampConfidence(item.savedConfidence) : null,
                })),
            },
            request: null,
        };
    }

    return { state: base, request: null };
}

export function actionFromSave(pending, result) {
    const common = {
        matchKey: pending.matchKey,
        playerKey: pending.playerKey,
        generation: pending.generation,
    };
    if (!result || result.network || result.status === 0) return { type: 'fail', status: 0, ...common };
    if (result.ok) {
        const data = result.data;
        const hasConfidence = Boolean(data && typeof data === 'object'
            && Object.prototype.hasOwnProperty.call(data, 'confidence'));
        return {
            type: 'ok',
            ...common,
            ...(hasConfidence ? { confidence: readConfidenceField(data) } : {}),
        };
    }
    return {
        type: 'fail',
        status: result.status,
        code: typeof result.code === 'string' ? result.code : '',
        retryAfter: retryAfterSeconds(result.retryAfter),
        ...common,
    };
}

export function rowOffScreen(row, frame) {
    if (!row || !frame) return false;
    if (!row.height && !row.bottom && !row.top) return false;
    const inset = Number(frame.insetBottom) || 0;
    const bottom = frame.bottom - inset;
    return row.top < frame.top || row.bottom > bottom;
}

export function emptyBoardState() {
    return { phase: 'ready', open: [], mine: [], board: [], errors: {}, pausedTours: [], countingPaused: false, someHidden: false };
}

export function idleBoard() {
    return { phase: 'idle', open: [], mine: [], board: [], errors: {}, pausedTours: [], countingPaused: false, someHidden: false };
}

export function sampleBoard(now) {
    const clock = Number.isFinite(now) ? now : Date.now();
    const inHours = (hours) => new Date(clock + hours * HOUR_MS).toISOString();
    const inMinutes = (minutes) => new Date(clock + minutes * 60000).toISOString();
    return {
        phase: 'ready',
        openReady: true,
        errors: {},
        open: readOpenPayload({
            matches: [
                {
                    matchKey: 'sample-sf-1',
                    tournamentKey: 'sample-hard',
                    tournamentName: 'Preview Hard Open',
                    tour: 'ATP',
                    tier: 'tour',
                    round: 'Semifinal',
                    date: '2026-11-24',
                    startsAtUtc: inHours(3),
                    locksAtUtc: inHours(3),
                    lockKind: 'start',
                    status: 'Not Started',
                    player1Key: 'p-casey',
                    player1Name: 'Casey Preview',
                    player2Key: 'p-avery',
                    player2Name: 'Avery Sample',
                    pick: 'p-casey',
                },
                {
                    matchKey: 'sample-sf-2',
                    tournamentKey: 'sample-hard',
                    tournamentName: 'Preview Hard Open',
                    tour: 'ATP',
                    tier: 'tour',
                    round: 'Semifinal',
                    date: '2026-11-24',
                    startsAtUtc: inMinutes(42),
                    locksAtUtc: inMinutes(42),
                    lockKind: 'start',
                    status: 'Not Started',
                    player1Key: 'p-blake',
                    player1Name: 'Blake Fixture',
                    player2Key: 'p-drew',
                    player2Name: 'Drew Harness',
                    pick: null,
                },
                {
                    matchKey: 'sample-rr-1',
                    tournamentKey: 'sample-finals',
                    tournamentName: 'Sample ATP Finals',
                    tour: 'ATP',
                    tier: 'tour',
                    round: 'Round Robin',
                    date: '2026-11-25',
                    startsAtUtc: '',
                    locksAtUtc: inHours(26),
                    lockKind: 'day_start',
                    status: 'Not Started',
                    player1Key: 'p-ellis',
                    player1Name: 'Ellis Dataset',
                    player2Key: 'p-finn',
                    player2Name: 'Finn Placeholder',
                    pick: null,
                },
                {
                    matchKey: 'sample-wta-qf',
                    tournamentKey: 'sample-wta',
                    tournamentName: 'Sample WTA Hard',
                    tour: 'WTA',
                    tier: 'tour',
                    round: 'Quarterfinal',
                    date: '2026-11-24',
                    startsAtUtc: inHours(5),
                    locksAtUtc: inHours(5),
                    lockKind: 'start',
                    status: 'Not Started',
                    player1Key: 'p-jordan',
                    player1Name: 'Jordan Sample',
                    player2Key: 'p-kendall',
                    player2Name: 'Kendall Fixture',
                    pick: null,
                },
            ],
        }),
        mine: readMinePayload({
            picks: [
                mineFixture('sample-final', 'correct', null, 'Casey Preview', 'Casey Preview', 'Avery Sample', 'Preview Hard Open', 'Final'),
                mineFixture('sample-sf', 'correct', null, 'Jordan Sample', 'Jordan Sample', 'Kendall Fixture', 'Sample WTA Hard', 'Semifinal'),
                mineFixture('sample-qf', 'wrong', null, 'Blake Fixture', 'Blake Fixture', 'Drew Harness', 'Preview Hard Open', 'Quarterfinal'),
                mineFixture('sample-rr-1', 'pending', null, 'Ellis Dataset', 'Ellis Dataset', 'Finn Placeholder', 'Sample ATP Finals', 'Round Robin'),
                mineFixture('sample-wo', 'void', 'walkover', 'Gray Example', 'Gray Example', 'Harper Mock', 'Preview Hard Open', 'Round of 16'),
                mineFixture('sample-cx', 'void', 'cancelled', 'Logan Preview', 'Logan Preview', 'Morgan Harness', 'Sample WTA Hard', 'Round of 16'),
                mineFixture('sample-swap', 'void', 'player_changed', 'Avery Sample', 'Avery Sample', 'Casey Preview', 'Sample ATP Finals', 'Semifinal'),
                mineFixture('sample-unknown', 'void', null, 'Drew Harness', 'Drew Harness', 'Finn Placeholder', 'Preview Hard Open', 'Round Robin'),
            ],
        }),
        board: readLeaderboardPayload([
            { rank: 1, displayName: 'Jordan Sample', points: 5, graded: 6 },
            { rank: 2, displayName: 'Sample Member', points: 3, graded: 4, isMe: true },
            { rank: 3, displayName: '', points: 2, graded: 5 },
            { rank: 4, displayName: 'Blake Fixture', points: 1, graded: 4 },
        ]),
    };
}

function mineFixture(matchKey, result, voidReason, picked, p1, p2, tournament, round) {
    const key = picked === p1 ? 'p1' : 'p2';
    return {
        matchKey,
        tournamentName: tournament,
        round,
        status: result === 'pending' ? 'Not Started' : 'Finished',
        startsAtUtc: result === 'pending' ? '2027-12-01T12:00:00.000Z' : '',
        lockedAt: null,
        result,
        voidReason,
        pickedPlayerKey: key,
        pickedPlayerName: picked,
        player1Key: 'p1',
        player1Name: p1,
        player2Key: 'p2',
        player2Name: p2,
    };
}

export const PICKS_API_FIXTURES = {
    open: {
        matches: [
            {
                matchKey: 'atp-finals-sf1',
                tournamentKey: 'nitto-2026',
                tournamentName: 'Nitto ATP Finals',
                tour: 'ATP',
                tier: 'tour',
                round: 'Semifinal',
                date: '2026-11-21',
                time: '20:30',
                startsAtUtc: '2026-11-21T19:30:00.000Z',
                locksAtUtc: '2026-11-21T19:30:00.000Z',
                lockKind: 'start',
                status: 'Not Started',
                player1Key: 'sinner',
                player1Name: 'Jannik Sinner',
                player2Key: 'alcaraz',
                player2Name: 'Carlos Alcaraz',
                pick: null,
            },
            {
                matchKey: 'atp-finals-rr2',
                tournamentKey: 'nitto-2026',
                tournamentName: 'Nitto ATP Finals',
                tour: 'ATP',
                tier: 'tour',
                round: 'Round Robin',
                date: '2026-11-17',
                time: '',
                startsAtUtc: '',
                locksAtUtc: '2026-11-16T23:00:00.000Z',
                lockKind: 'day_start',
                status: 'Not Started',
                player1Key: 'zverev',
                player1Name: 'Alexander Zverev',
                player2Key: 'fritz',
                player2Name: 'Taylor Fritz',
                pick: 'zverev',
            },
        ],
    },
    mine: {
        picks: [
            {
                matchKey: 'm-correct',
                tournamentName: 'Nitto ATP Finals',
                round: 'Final',
                status: 'Finished',
                result: 'correct',
                voidReason: null,
                pickedPlayerKey: 'sinner',
                pickedPlayerName: 'Jannik Sinner',
                player1Key: 'sinner',
                player1Name: 'Jannik Sinner',
                player2Key: 'alcaraz',
                player2Name: 'Carlos Alcaraz',
                updatedAt: 1763800000000,
                lockedAt: 1763790000000,
            },
            {
                matchKey: 'm-wrong',
                tournamentName: 'Nitto ATP Finals',
                round: 'Semifinal',
                status: 'Finished',
                result: 'wrong',
                voidReason: null,
                pickedPlayerKey: 'fritz',
                pickedPlayerName: 'Taylor Fritz',
                player1Key: 'zverev',
                player1Name: 'Alexander Zverev',
                player2Key: 'fritz',
                player2Name: 'Taylor Fritz',
                updatedAt: 1763700000000,
                lockedAt: 1763690000000,
            },
            {
                matchKey: 'm-pending',
                tournamentName: 'Nitto ATP Finals',
                round: 'Round Robin',
                status: 'Not Started',
                result: 'pending',
                voidReason: null,
                pickedPlayerKey: 'sinner',
                pickedPlayerName: 'Jannik Sinner',
                player1Key: 'sinner',
                player1Name: 'Jannik Sinner',
                player2Key: 'medvedev',
                player2Name: 'Daniil Medvedev',
                updatedAt: 1763600000000,
                lockedAt: null,
                startsAtUtc: '2026-11-17T19:30:00.000Z',
            },
            {
                matchKey: 'm-walkover',
                tournamentName: 'Nitto ATP Finals',
                round: 'Round Robin',
                status: 'Walkover',
                result: 'void',
                voidReason: 'walkover',
                pickedPlayerKey: 'rublev',
                pickedPlayerName: 'Andrey Rublev',
                player1Key: 'rublev',
                player1Name: 'Andrey Rublev',
                player2Key: 'de-minaur',
                player2Name: 'Alex de Minaur',
                updatedAt: 1763500000000,
                lockedAt: 1763490000000,
            },
            {
                matchKey: 'm-cancelled',
                tournamentName: 'Nitto ATP Finals',
                round: 'Round Robin',
                status: 'Cancelled',
                result: 'void',
                voidReason: 'cancelled',
                pickedPlayerKey: 'ruud',
                pickedPlayerName: 'Casper Ruud',
                player1Key: 'ruud',
                player1Name: 'Casper Ruud',
                player2Key: 'rune',
                player2Name: 'Holger Rune',
                updatedAt: 1763400000000,
                lockedAt: 1763390000000,
            },
            {
                matchKey: 'm-changed',
                tournamentName: 'Nitto ATP Finals',
                round: 'Semifinal',
                status: 'Finished',
                result: 'void',
                voidReason: 'player_changed',
                pickedPlayerKey: 'sinner',
                pickedPlayerName: 'Jannik Sinner',
                player1Key: 'alcaraz',
                player1Name: 'Carlos Alcaraz',
                player2Key: 'fritz',
                player2Name: 'Taylor Fritz',
                updatedAt: 1763300000000,
                lockedAt: 1763290000000,
            },
            {
                matchKey: 'm-void-unknown',
                tournamentName: 'Nitto ATP Finals',
                round: 'Round Robin',
                status: 'Finished',
                result: 'void',
                voidReason: null,
                pickedPlayerKey: 'zverev',
                pickedPlayerName: 'Alexander Zverev',
                player1Key: 'zverev',
                player1Name: 'Alexander Zverev',
                player2Key: 'sinner',
                player2Name: 'Jannik Sinner',
                updatedAt: 1763200000000,
                lockedAt: 1763190000000,
            },
        ],
    },
    leaderboard: [
        { rank: 1, displayName: 'Ada', points: 4, graded: 5, isMe: true },
        { rank: 1, displayName: '', points: 4, graded: 5 },
        { rank: 3, displayName: 'Nico', points: 1, graded: 3 },
    ],
    save: {
        matchKey: 'atp-finals-sf1',
        pickedPlayerKey: 'sinner',
        result: 'pending',
        voidReason: null,
        locksAtUtc: '2026-11-21T19:30:00.000Z',
    },
    polluted: {
        matches: [
            {
                matchKey: 'atp-finals-sf1',
                tournamentName: 'Nitto ATP Finals',
                tour: 'ATP',
                tier: 'tour',
                round: 'Semifinal',
                startsAtUtc: '2026-11-21T19:30:00.000Z',
                locksAtUtc: '2026-11-21T19:30:00.000Z',
                lockKind: 'start',
                player1Key: 'sinner',
                player1Name: 'Jannik Sinner',
                player2Key: 'alcaraz',
                player2Name: 'Carlos Alcaraz',
                pick: null,
                email: 'ada@example.com',
                memberId: 'member-9',
                rank_gap: 4,
                odds: 1.4,
                points: 3,
                score: '6-4 6-3',
            },
        ],
    },
};
