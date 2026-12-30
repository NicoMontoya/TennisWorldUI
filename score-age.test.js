import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildView } from './shell/viewModel.js';
import { parseLocation } from './shell/router.js';
import { buildMatchRow } from './shell/matchRow.js';

const require = createRequire(import.meta.url);
const ScoreAge = require('./scoreAge.js');
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const NOW = Date.parse('2026-12-24T16:10:00.000Z');
const ZONE = 'UTC';

function liveMatch(extra = {}) {
    return {
        id: 'm1',
        player1Name: 'Ada',
        player2Name: 'Bea',
        isLive: true,
        status: 'Live',
        setScores: ['6-4', '3-2'],
        startsAtUtc: '2026-12-24T14:00:00.000Z',
        ...extra,
    };
}

describe('shared live score age rule', () => {
    it('treats an update more than 5 minutes ahead as not fresh', () => {
        const oneAhead = new Date(NOW + 60 * 1000).toISOString();
        const sixAhead = new Date(NOW + 6 * 60 * 1000).toISOString();
        const threeDays = new Date(NOW + 3 * 24 * 60 * 60 * 1000).toISOString();
        const tenOld = new Date(NOW - 10 * 60 * 1000).toISOString();
        expect(ScoreAge.isFresh(oneAhead, NOW)).toBe(true);
        expect(ScoreAge.displayFor(liveMatch(), oneAhead, NOW, ZONE).label).toBe('Live');
        expect(ScoreAge.isFresh(sixAhead, NOW)).toBe(false);
        expect(ScoreAge.displayFor(liveMatch(), sixAhead, NOW, ZONE).label).toBe('Last score');
        expect(ScoreAge.displayFor(liveMatch(), sixAhead, NOW, ZONE).live).toBe(false);
        expect(ScoreAge.pageNote(sixAhead, NOW, ZONE)).toBe("Scores haven't been updated yet.");
        expect(ScoreAge.isFresh(threeDays, NOW)).toBe(false);
        expect(ScoreAge.pageNote(threeDays, NOW, ZONE)).toBe("Scores haven't been updated yet.");
        expect(ScoreAge.isFresh(tenOld, NOW)).toBe(true);
        expect(ScoreAge.displayFor(liveMatch(), tenOld, NOW, ZONE).label).toBe('Live');
    });

    it('marks 9 minutes as Live and 11 minutes as Last score', () => {
        const nine = new Date(NOW - 9 * 60 * 1000).toISOString();
        const eleven = new Date(NOW - 11 * 60 * 1000).toISOString();
        expect(ScoreAge.displayFor(liveMatch(), nine, NOW, ZONE).label).toBe('Live');
        const old = ScoreAge.displayFor(liveMatch(), eleven, NOW, ZONE);
        expect(old.label).toBe('Last score');
        expect(old.asOf).toMatch(/^as of /);
        expect(old.score).toBe('6-4 3-2');
        expect(old.live).toBe(false);
    });

    it('uses In play when an old in-play match has no set score', () => {
        const eleven = new Date(NOW - 11 * 60 * 1000).toISOString();
        const shown = ScoreAge.displayFor(liveMatch({ setScores: [] }), eleven, NOW, ZONE);
        expect(shown.label).toBe('In play');
        expect(shown.asOf).toMatch(/^as of /);
    });

    it('treats a missing or 1970 time as old and never uses a browser refresh time', () => {
        expect(ScoreAge.readUpdateTime(null, {})).toBe(null);
        expect(ScoreAge.readUpdateTime('1970-01-01T00:00:00.000Z', {})).toBe(null);
        expect(ScoreAge.isFresh(null, NOW)).toBe(false);
        expect(ScoreAge.pageNote(null, NOW, ZONE)).toBe("Scores haven't been updated yet.");
        expect(ScoreAge.displayFor(liveMatch(), null, NOW, ZONE).label).toBe('Last score');
        const src = read('./scoreAge.js');
        expect(src).not.toMatch(/Date\.now\(\).*readUpdateTime|refresh/);
    });

    it('reads X-Fetched-At before statusAsOf or asOf', () => {
        expect(ScoreAge.readUpdateTime('2026-12-24T16:01:00.000Z', {
            statusAsOf: '2026-12-24T15:00:00.000Z',
            asOf: '2026-12-24T14:00:00.000Z',
        })).toBe('2026-12-24T16:01:00.000Z');
        expect(ScoreAge.readUpdateTime('', { statusAsOf: '2026-12-24T15:00:00.000Z' }))
            .toBe('2026-12-24T15:00:00.000Z');
        expect(ScoreAge.readUpdateTime('', { asOf: '2026-12-24T14:00:00.000Z' }))
            .toBe('2026-12-24T14:00:00.000Z');
    });

    it('keeps Final, W/O, Delayed and Cancelled from expiring', () => {
        const old = new Date(NOW - 40 * 60 * 1000).toISOString();
        expect(ScoreAge.displayFor({ status: 'Finished', isLive: false, setScores: ['6-4'] }, old, NOW).kind).toBe('other');
        expect(ScoreAge.displayFor({ status: 'Walkover', isLive: true }, old, NOW).kind).toBe('other');
        expect(ScoreAge.displayFor({ status: 'Delayed', isLive: true }, old, NOW).kind).toBe('other');
        expect(ScoreAge.displayFor({ status: 'Cancelled', isLive: true }, old, NOW).kind).toBe('other');
    });

    it('uses No result yet 12 hours after the start', () => {
        const old = new Date(NOW - 11 * 60 * 1000).toISOString();
        const shown = ScoreAge.displayFor(liveMatch({
            startsAtUtc: '2026-12-24T03:00:00.000Z',
        }), old, NOW, ZONE);
        expect(shown.label).toBe('No result yet');
    });

    it('keeps the pre-12-hour label at 11h59m', () => {
        const old = new Date(NOW - 11 * 60 * 1000).toISOString();
        const shown = ScoreAge.displayFor(liveMatch({
            startsAtUtc: new Date(NOW - ((11 * 60 + 59) * 60 * 1000)).toISOString(),
        }), old, NOW, ZONE);
        expect(shown.label).toBe('Last score');
    });

    it('uses No result yet at 12h01m', () => {
        const old = new Date(NOW - 11 * 60 * 1000).toISOString();
        const shown = ScoreAge.displayFor(liveMatch({
            startsAtUtc: new Date(NOW - ((12 * 60 + 1) * 60 * 1000)).toISOString(),
        }), old, NOW, ZONE);
        expect(shown.label).toBe('No result yet');
    });

    it('builds the Last score screen reader label', () => {
        const eleven = new Date(NOW - 11 * 60 * 1000).toISOString();
        expect(ScoreAge.lastScoreAria('Ada', 'Bea', '6-4 3-2', eleven, ZONE))
            .toBe('Last score, Ada vs Bea, 6-4 3-2, as of 3:59 PM');
    });

    it('clamps a future update time to now', () => {
        const ahead = new Date(NOW + 60 * 1000).toISOString();
        expect(ScoreAge.formatAsOf(ahead, ZONE, NOW)).toBe('as of 4:10 PM');
        expect(ScoreAge.pageNote(ahead, NOW, ZONE)).toBe('Scores updated 4:10 PM');
        expect(ScoreAge.formatAsOf(ahead, ZONE, NOW)).not.toBe('as of 4:11 PM');
    });

    it('formats the page note for today, an earlier day, and a missing time', () => {
        expect(ScoreAge.pageNote('2026-12-24T14:10:00.000Z', NOW, ZONE)).toBe('Scores updated 2:10 PM');
        expect(ScoreAge.pageNote('2026-12-23T21:40:00.000Z', NOW, ZONE)).toBe('Scores updated Wed, Dec 23, 9:40 PM');
        expect(ScoreAge.pageNote('', NOW, ZONE)).toBe("Scores haven't been updated yet.");
    });

    it('does not use a tournament heading for live or older scores', () => {
        const nine = new Date(NOW - 9 * 60 * 1000).toISOString();
        const eleven = new Date(NOW - 11 * 60 * 1000).toISOString();
        expect(ScoreAge.displayFor(liveMatch(), nine, NOW, ZONE).label).toBe('Live');
        expect(ScoreAge.displayFor(liveMatch(), eleven, NOW, ZONE).label).toBe('Last score');
        expect(ScoreAge.displayFor(liveMatch(), eleven, NOW, ZONE).asOf).toMatch(/^as of /);
    });

    it('rechecks on a 30 second timer and removes the old banner copy', () => {
        expect(ScoreAge.RECHECK_MS).toBe(30 * 1000);
        expect(read('./scores.js')).not.toMatch(/Updated \$\{secs\}s ago/);
        expect(read('./scores.js')).not.toMatch(/Live scores are temporarily unavailable/);
        expect(read('./draws.js')).not.toMatch(/Updated moments ago/);
        expect(read('./draws.js')).toMatch(/subEl\.textContent/);
        expect(read('./shell/derive.js')).not.toMatch(/Scores may be a few minutes behind/);
        expect(read('./scores.js')).toMatch(/function gameText\(\) \{\s*return '';/);
        expect(read('./shell/picks.js')).toMatch(/locked/);
        expect(read('./sw.js')).toMatch(/'\/scoreAge\.js'/);
        expect(read('./sw.js')).toMatch(/CACHE_VERSION\s*=\s*'tw-v66'/);
    });
});

describe('shell rows follow the shared rule', () => {
    function view(statusAsOf, tourTimes) {
        return buildView({
            data: {
                mode: 'live',
                now: NOW,
                fetchedAt: statusAsOf,
                statusAsOf,
                tourTimes,
                stale: false,
                error: null,
                neverHadData: false,
                callsNetwork: true,
                tournaments: [{ id: 't1', tour: 'ATP', name: 'Open', tier: 'ATP', tierClass: 'tour', surface: 'hard', startDate: '2026-12-24', endDate: '2026-12-24' }],
                matches: [{
                    id: 'm1', tournamentId: 't1', roundId: 12, roundName: 'Final',
                    player1Id: 'p1', player2Id: 'p2', player1Seed: '', player2Seed: '',
                    startsAtUtc: '2026-12-24T14:00:00.000Z', date: '2026-12-24',
                    isLive: true, winnerId: null, finished: false, setScores: ['6-4', '3-2'], status: 'Live',
                }],
                players: [
                    { id: 'p1', name: 'Ada', tour: 'ATP' },
                    { id: 'p2', name: 'Bea', tour: 'ATP' },
                ],
                meetings: [],
                gates: [],
            },
            route: parseLocation('/today', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
    }

    it('shows Live once when a live match has no set score', () => {
        const nine = new Date(NOW - 9 * 60 * 1000).toISOString();
        const row = buildView({
            data: {
                mode: 'live',
                now: NOW,
                fetchedAt: nine,
                statusAsOf: nine,
                tourTimes: { ATP: nine, WTA: nine },
                stale: false,
                error: null,
                neverHadData: false,
                callsNetwork: true,
                tournaments: [{ id: 't1', tour: 'ATP', name: 'Open', tier: 'ATP', tierClass: 'tour', surface: 'hard', startDate: '2026-12-24', endDate: '2026-12-24' }],
                matches: [{
                    id: 'm1', tournamentId: 't1', roundId: 12, roundName: 'Final',
                    player1Id: 'p1', player2Id: 'p2', player1Seed: '', player2Seed: '',
                    startsAtUtc: '2026-12-24T14:00:00.000Z', date: '2026-12-24',
                    isLive: true, winnerId: null, finished: false, setScores: [], status: 'Live',
                }],
                players: [
                    { id: 'p1', name: 'Ada', tour: 'ATP' },
                    { id: 'p2', name: 'Bea', tour: 'ATP' },
                ],
                meetings: [],
                gates: [],
            },
            route: parseLocation('/today', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        }).today.groups[0].rows[0];
        expect(row.slot).toBe('Live');
        expect(row.detail).toBe('');
        expect(row.liveLabel).toBe('Live, Ada vs Bea');
        expect(row.liveLabel.endsWith(',')).toBe(false);
    });

    it('prints In play once and names it once for a screen reader', () => {
        const eleven = new Date(NOW - 11 * 60 * 1000).toISOString();
        const row = buildView({
            data: {
                mode: 'live',
                now: NOW,
                fetchedAt: eleven,
                statusAsOf: eleven,
                tourTimes: { ATP: eleven, WTA: eleven },
                stale: false,
                error: null,
                neverHadData: false,
                callsNetwork: true,
                tournaments: [{ id: 't1', tour: 'ATP', name: 'Open', tier: 'ATP', tierClass: 'tour', surface: 'hard', startDate: '2026-12-24', endDate: '2026-12-24' }],
                matches: [{
                    id: 'm1', tournamentId: 't1', roundId: 12, roundName: 'Final',
                    player1Id: 'p1', player2Id: 'p2', player1Seed: '', player2Seed: '',
                    startsAtUtc: '2026-12-24T14:00:00.000Z', date: '2026-12-24',
                    isLive: true, winnerId: null, finished: false, setScores: [], status: 'Live',
                }],
                players: [
                    { id: 'p1', name: 'Ada', tour: 'ATP' },
                    { id: 'p2', name: 'Bea', tour: 'ATP' },
                ],
                meetings: [],
                gates: [],
            },
            route: parseLocation('/today', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        }).today.groups[0].rows[0];
        expect(row.slot).toBe('In play');
        expect(row.detail).toBe('');
        expect(row.liveLabel).toBe('In play, Ada vs Bea, as of 3:59 PM');
        expect(row.liveLabel.match(/In play/g)).toHaveLength(1);
    });

    it('prints No result yet once and names it once for a screen reader', () => {
        const eleven = new Date(NOW - 11 * 60 * 1000).toISOString();
        const row = buildView({
            data: {
                mode: 'live',
                now: NOW,
                fetchedAt: eleven,
                statusAsOf: eleven,
                tourTimes: { ATP: eleven, WTA: eleven },
                stale: false,
                error: null,
                neverHadData: false,
                callsNetwork: true,
                tournaments: [{ id: 't1', tour: 'ATP', name: 'Open', tier: 'ATP', tierClass: 'tour', surface: 'hard', startDate: '2026-12-24', endDate: '2026-12-24' }],
                matches: [{
                    id: 'm1', tournamentId: 't1', roundId: 12, roundName: 'Final',
                    player1Id: 'p1', player2Id: 'p2', player1Seed: '', player2Seed: '',
                    startsAtUtc: '2026-12-24T03:00:00.000Z', date: '2026-12-24',
                    isLive: true, winnerId: null, finished: false, setScores: [], status: 'Live',
                }],
                players: [
                    { id: 'p1', name: 'Ada', tour: 'ATP' },
                    { id: 'p2', name: 'Bea', tour: 'ATP' },
                ],
                meetings: [],
                gates: [],
            },
            route: parseLocation('/today', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        }).today.groups[0].rows[0];
        expect(row.slot).toBe('No result yet');
        expect(row.detail).toBe('');
        expect(row.liveLabel).toBe('No result yet, Ada vs Bea');
        expect(row.liveLabel.match(/No result yet/g)).toHaveLength(1);
    });

    it('shows Live at 9 minutes and Last score at 11 minutes', () => {
        const nine = new Date(NOW - 9 * 60 * 1000).toISOString();
        const eleven = new Date(NOW - 11 * 60 * 1000).toISOString();
        const fresh = view(nine).today.groups[0].rows[0];
        const old = view(eleven).today.groups[0].rows[0];
        expect(fresh.slot).toBe('Live');
        expect(old.slot).toBe('Last score');
        expect(old.asOfLine).toMatch(/^as of /);
        expect(old.liveLabel).toMatch(/^Last score, Ada vs Bea, 6-4 3-2, as of /);
        expect(view(eleven).today.groups[0].heading).toBe('');
    });

    it('orders Last score before Awaiting score', () => {
        const eleven = new Date(NOW - 11 * 60 * 1000).toISOString();
        const built = buildView({
            data: {
                mode: 'live',
                now: NOW,
                fetchedAt: eleven,
                statusAsOf: eleven,
                tourTimes: { ATP: eleven, WTA: eleven },
                stale: false,
                error: null,
                neverHadData: false,
                callsNetwork: true,
                tournaments: [{ id: 't1', tour: 'ATP', name: 'Open', tier: 'ATP', tierClass: 'tour', surface: 'hard', startDate: '2026-12-24', endDate: '2026-12-24' }],
                matches: [
                    {
                        id: 'await', tournamentId: 't1', roundId: 12, roundName: 'Final',
                        player1Id: 'p1', player2Id: 'p2', player1Seed: '', player2Seed: '',
                        startsAtUtc: '2026-12-24T03:00:00.000Z', date: '2026-12-24',
                        isLive: true, winnerId: null, finished: false, setScores: ['6-4'], status: 'Live',
                    },
                    {
                        id: 'last', tournamentId: 't1', roundId: 12, roundName: 'Final',
                        player1Id: 'p1', player2Id: 'p2', player1Seed: '', player2Seed: '',
                        startsAtUtc: '2026-12-24T14:00:00.000Z', date: '2026-12-24',
                        isLive: true, winnerId: null, finished: false, setScores: ['6-4', '3-2'], status: 'Live',
                    },
                ],
                players: [
                    { id: 'p1', name: 'Ada', tour: 'ATP' },
                    { id: 'p2', name: 'Bea', tour: 'ATP' },
                ],
                meetings: [],
                gates: [],
            },
            route: parseLocation('/today', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        const rows = built.today.groups[0].rows;
        expect(rows.map((row) => row.id)).toEqual(['last', 'await']);
        expect(rows[0].slot).toBe('Last score');
        expect(rows[1].slot).toBe('No result yet');
        expect(rows[0].asOfLine).toMatch(/^as of /);
    });

    it('keeps ATP and WTA times separate', () => {
        const fresh = new Date(NOW - 9 * 60 * 1000).toISOString();
        const old = new Date(NOW - 11 * 60 * 1000).toISOString();
        const atp = view(fresh, { ATP: fresh, WTA: old });
        expect(atp.today.groups[0].rows[0].slot).toBe('Live');
    });
});
