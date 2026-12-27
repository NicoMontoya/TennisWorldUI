// Shared live-score age rule.
// A match is Live only while the last update had it in play and that update
// is 10 minutes old or less. Age comes from X-Fetched-At, then statusAsOf or
// asOf. A missing or 1970 time counts as old. The browser clock is used only
// to measure age, never as the update time.

(function (root) {
    'use strict';

    const LIVE_MS = 10 * 60 * 1000;
    const FUTURE_SKEW_MS = 5 * 60 * 1000;
    const LAST_SCORE_HOLD_MS = 12 * 60 * 60 * 1000;
    const RECHECK_MS = 30 * 1000;
    const NO_UPDATE_TEXT = "Scores haven't been updated yet.";

    function parseTime(value) {
        if (value == null || value === '') return null;
        const ms = value instanceof Date ? value.getTime() : Date.parse(value);
        if (!Number.isFinite(ms) || ms < Date.UTC(1980, 0, 1)) return null;
        return ms;
    }

    function readUpdateTime(headerValue, body) {
        const headerMs = parseTime(typeof headerValue === 'string' ? headerValue.trim() : headerValue);
        if (headerMs != null) return new Date(headerMs).toISOString();
        const src = body && typeof body === 'object' ? body : null;
        if (!src) return null;
        const nested = src.data && typeof src.data === 'object' && !Array.isArray(src.data) ? src.data : null;
        const candidates = [src.statusAsOf, src.asOf];
        if (nested) candidates.push(nested.statusAsOf, nested.asOf);
        for (let i = 0; i < candidates.length; i += 1) {
            const ms = parseTime(candidates[i]);
            if (ms != null) return new Date(ms).toISOString();
        }
        return null;
    }

    function clockMs(now) {
        if (now instanceof Date) return now.getTime();
        if (typeof now === 'number' && Number.isFinite(now)) return now;
        return Date.now();
    }

    function isFresh(updateAt, now) {
        const t = parseTime(updateAt);
        if (t == null) return false;
        const age = clockMs(now) - t;
        if (age < -FUTURE_SKEW_MS) return false;
        return age <= LIVE_MS;
    }

    function statusText(match) {
        return String(match && match.status != null ? match.status : '').trim().toLowerCase();
    }

    function isTerminal(match) {
        if (!match) return false;
        if (match.finished === true) return true;
        if (match.winnerId != null && String(match.winnerId) !== '') return true;
        if (match.winner === 'player1' || match.winner === 'player2') return true;
        const s = statusText(match);
        return s === 'finished' || s === 'ended' || s === 'retired'
            || s === 'walkover' || s === 'w/o'
            || s === 'delayed' || s === 'postponed' || s === 'suspended'
            || s === 'cancelled' || s === 'canceled';
    }

    function seenInPlay(match) {
        if (!match || isTerminal(match)) return false;
        if (match.isLive === true) return true;
        const s = statusText(match);
        return s === 'live' || s === '1' || s === 'inplay' || s === 'in play'
            || s === 'in-progress' || s === 'in progress';
    }

    function setScoreLine(match) {
        if (!match || match.setScores == null || match.setScores === '') return '';
        if (typeof match.setScores === 'string') return match.setScores.trim();
        if (!Array.isArray(match.setScores) || !match.setScores.length) return '';
        return match.setScores.map(function (set) {
            if (set == null || set === '') return '';
            if (typeof set === 'string' || typeof set === 'number') return String(set).trim();
            const p1 = set.p1 != null ? set.p1 : set.player1;
            const p2 = set.p2 != null ? set.p2 : set.player2;
            if (p1 == null || p2 == null) return '';
            return p1 + '-' + p2;
        }).filter(Boolean).join(' ');
    }

    function startMs(match) {
        if (!match) return null;
        return parseTime(match.startsAtUtc) || parseTime(match.date);
    }

    function formatClock(ms, timeZone) {
        const opts = { hour: 'numeric', minute: '2-digit' };
        if (timeZone) opts.timeZone = timeZone;
        return new Intl.DateTimeFormat('en-US', opts).format(new Date(ms));
    }

    function sameLocalDay(aMs, bMs, timeZone) {
        const opts = { year: 'numeric', month: '2-digit', day: '2-digit' };
        if (timeZone) opts.timeZone = timeZone;
        const fmt = new Intl.DateTimeFormat('en-CA', opts);
        return fmt.format(new Date(aMs)) === fmt.format(new Date(bMs));
    }

    function formatAsOf(updateAt, timeZone) {
        const t = parseTime(updateAt);
        if (t == null) return '';
        return 'as of ' + formatClock(t, timeZone);
    }

    function isInvalidFuture(updateAt, now) {
        const t = parseTime(updateAt);
        if (t == null) return false;
        return t - clockMs(now) > FUTURE_SKEW_MS;
    }

    function pageNote(updateAt, now, timeZone) {
        const t = parseTime(updateAt);
        if (t == null || isInvalidFuture(updateAt, now)) return NO_UPDATE_TEXT;
        const nowMs = clockMs(now);
        const time = formatClock(t, timeZone);
        if (sameLocalDay(t, nowMs, timeZone)) return 'Scores updated ' + time;
        const opts = { weekday: 'short', month: 'short', day: 'numeric' };
        if (timeZone) opts.timeZone = timeZone;
        const day = new Intl.DateTimeFormat('en-US', opts).format(new Date(t));
        return 'Scores updated ' + day + ', ' + time;
    }

    function displayFor(match, updateAt, now, timeZone) {
        if (!seenInPlay(match)) {
            return { kind: 'other', live: false, label: '', score: setScoreLine(match), asOf: '', aria: '' };
        }
        const score = setScoreLine(match);
        if (isFresh(updateAt, now)) {
            return { kind: 'live', live: true, label: 'Live', score: score, asOf: '', aria: '' };
        }
        const started = startMs(match);
        if (started != null && clockMs(now) - started > LAST_SCORE_HOLD_MS) {
            return { kind: 'no-result', live: false, label: 'Awaiting score', score: '', asOf: '', aria: '' };
        }
        const asOf = isInvalidFuture(updateAt, now) ? '' : formatAsOf(updateAt, timeZone);
        if (score) {
            return { kind: 'last', live: false, label: 'Last score', score: score, asOf: asOf, aria: '' };
        }
        return { kind: 'in-play', live: false, label: 'In play', score: '', asOf: asOf, aria: '' };
    }

    function isCurrentlyLive(match, updateAt, now) {
        return displayFor(match, updateAt, now).live === true;
    }

    function sectionHeading(matches, updateAt, now) {
        const list = matches || [];
        let anyLive = false;
        let anyOld = false;
        for (let i = 0; i < list.length; i += 1) {
            const shown = displayFor(list[i], updateAt, now);
            if (shown.live) anyLive = true;
            else if (shown.kind === 'last' || shown.kind === 'in-play') anyOld = true;
        }
        if (anyLive) return 'Live';
        if (anyOld) return 'In play at last update';
        return '';
    }

    function lastScoreAria(p1, p2, score, updateAt, timeZone) {
        const asOf = formatAsOf(updateAt, timeZone);
        const bits = ['Last score', (p1 || 'Player') + ' vs ' + (p2 || 'Player')];
        if (score) bits.push(score);
        if (asOf) bits.push(asOf);
        return bits.join(', ');
    }

    const api = {
        LIVE_MS: LIVE_MS,
        FUTURE_SKEW_MS: FUTURE_SKEW_MS,
        LAST_SCORE_HOLD_MS: LAST_SCORE_HOLD_MS,
        RECHECK_MS: RECHECK_MS,
        NO_UPDATE_TEXT: NO_UPDATE_TEXT,
        parseTime: parseTime,
        readUpdateTime: readUpdateTime,
        isFresh: isFresh,
        seenInPlay: seenInPlay,
        isTerminal: isTerminal,
        setScoreLine: setScoreLine,
        isCurrentlyLive: isCurrentlyLive,
        displayFor: displayFor,
        sectionHeading: sectionHeading,
        pageNote: pageNote,
        formatAsOf: formatAsOf,
        lastScoreAria: lastScoreAria,
    };

    root.TW = root.TW || {};
    root.TW.ScoreAge = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
