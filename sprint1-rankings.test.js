import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLocation } from './shell/router.js';
import {
    RANKINGS_ERROR,
    createStandingsSession,
    formatRankingsHeading,
    normalizeStandingsPayload,
    presentStandings,
    standingsKey,
    standingsPath,
} from './shell/standings.js';
import { buildView, playerHeaderLine } from './shell/viewModel.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const NOW = Date.parse('2026-12-24T16:00:00.000Z');
const ZONE = 'America/Denver';

function row(spec) {
    return {
        rank: spec.rank,
        movement: spec.movement == null ? 0 : spec.movement,
        playerKey: spec.playerKey,
        name: spec.name,
        country: spec.country,
        birthday: Object.prototype.hasOwnProperty.call(spec, 'birthday') ? spec.birthday : null,
        points: spec.points,
        rankingDate: spec.rankingDate || '2026-12-21',
        tour: spec.tour,
    };
}

function payload(tour, rows, extra = {}) {
    return { ok: true, data: rows, ...extra };
}

function jsonResponse(body, ok = true) {
    return {
        ok,
        json: async () => body,
    };
}

function liveView(path, search, standings) {
    return buildView({
        data: {
            mode: 'live',
            now: NOW,
            fetchedAt: '2026-12-24T16:00:00.000Z',
            stale: false,
            error: null,
            neverHadData: false,
            callsNetwork: true,
            tournaments: [],
            matches: [],
            players: [
                { id: '24008', tour: 'ATP', name: 'Fixture Name', country: '', rank: null, rankMove: 0, age: null },
            ],
            meetings: [],
            gates: [],
        },
        route: parseLocation(path, search || ''),
        now: NOW,
        timeZone: ZONE,
        viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        standings,
    });
}

describe('standings payload', () => {
    it('builds ATP and WTA paths and keys players by tour plus id', () => {
        expect(standingsPath('ATP')).toBe('/api/standings?tour=ATP');
        expect(standingsPath('WTA')).toBe('/api/standings?tour=WTA');
        expect(standingsKey('ATP', '83795')).toBe('ATP:83795');
        expect(standingsKey('WTA', '83795')).toBe('WTA:83795');
        expect(standingsKey('ATP', '83795')).not.toBe(standingsKey('WTA', '83795'));
    });

    it('keeps official rank order and rank numbers for both tours', () => {
        const atp = normalizeStandingsPayload(payload('ATP', [
            row({ rank: 2, playerKey: '2', name: 'Second', country: 'Italy', points: 20, tour: 'ATP' }),
            row({ rank: 1, playerKey: '1', name: 'First', country: 'Spain', points: 30, tour: 'ATP' }),
            row({ rank: 4, playerKey: '4', name: 'Fourth', country: 'USA', points: 10, tour: 'ATP' }),
        ]), 'ATP');
        const wta = normalizeStandingsPayload(payload('WTA', [
            row({ rank: 2, playerKey: '2', name: 'Wta Two', country: 'Poland', points: 18, tour: 'WTA' }),
            row({ rank: 1, playerKey: '1', name: 'Wta One', country: 'Kazakhstan', points: 22, tour: 'WTA' }),
        ]), 'WTA');
        expect(atp.rows.map((item) => item.rank)).toEqual(['1', '2', '4']);
        expect(atp.rows.map((item) => item.name)).toEqual(['First', 'Second', 'Fourth']);
        expect(wta.rows.map((item) => item.name)).toEqual(['Wta One', 'Wta Two']);
        expect(wta.rows.every((item) => item.tour === 'WTA')).toBe(true);
    });

    it('skips Unknown Player rows and keeps the remaining rank numbers', () => {
        const parsed = normalizeStandingsPayload(payload('ATP', [
            row({ rank: 1, playerKey: '1', name: 'First', country: 'Spain', points: 30, tour: 'ATP' }),
            row({ rank: 2, playerKey: '2', name: 'Unknown Player', country: 'Italy', points: 20, tour: 'ATP' }),
            row({ rank: 3, playerKey: '3', name: 'Third', country: 'USA', points: 10, tour: 'ATP' }),
        ]), 'ATP');
        expect(parsed.rows.map((item) => item.rank)).toEqual(['1', '3']);
        expect(parsed.rows.map((item) => item.name)).toEqual(['First', 'Third']);
    });

    it('drops a row from the other tour and never prints null, undefined, or NaN', () => {
        const parsed = normalizeStandingsPayload(payload('ATP', [
            row({
                rank: 1,
                playerKey: '10',
                name: 'Safe Name',
                country: null,
                birthday: null,
                points: null,
                rankingDate: '2026-12-21',
                tour: 'ATP',
                movement: 0,
            }),
            row({
                rank: null,
                playerKey: '11',
                name: undefined,
                country: 'France',
                points: 'NaN',
                tour: 'ATP',
            }),
            row({
                rank: 4,
                playerKey: '12',
                name: 'Has Points',
                country: 'France',
                points: 1200,
                tour: 'WTA',
            }),
            {
                rank: 'undefined',
                movement: 'null',
                playerKey: '13',
                name: 'Loose Fields',
                country: 'undefined',
                birthday: 'null',
                points: 'NaN',
                rankingDate: null,
                tour: 'ATP',
            },
        ]), 'ATP');
        expect(parsed.rows.map((item) => item.id)).toEqual(['10', '13']);
        const view = presentStandings({ status: 'ready', ...parsed }, { tour: 'ATP' }, (id) => `/p/${id}`);
        const text = view.rows.map((item) => [item.rank, item.name, item.country, item.points].join(' ')).join('\n');
        expect(text).not.toMatch(/null|undefined|NaN/);
        expect(view.rows[0].country).toBe('');
        expect(view.rows[0].points).toBe('');
        expect(view.rows[0].age).toBeUndefined();
        expect(view.rows[0].move).toBeUndefined();
        expect(view.rows[1].rank).toBe('');
        expect(view.rows[1].country).toBe('');
        expect(view.rows[1].points).toBe('');
    });

    it('never exposes age or movement on the rankings view', () => {
        const parsed = normalizeStandingsPayload(payload('WTA', [
            row({ rank: 1, playerKey: '1', name: 'A', country: 'Italy', points: 10, tour: 'WTA', birthday: '2001-08-16', movement: 2 }),
        ]), 'WTA');
        const view = presentStandings({ status: 'ready', ...parsed }, { tour: 'WTA' });
        expect(view.rows[0].age).toBeUndefined();
        expect(view.rows[0].move).toBeUndefined();
        expect(JSON.stringify(view)).not.toMatch(/No move|Age/);
    });

    it('heads the list with the ranking date', () => {
        expect(formatRankingsHeading('2026-12-21')).toBe('Rankings of Dec 21, 2026');
        const parsed = normalizeStandingsPayload(payload('ATP', [
            row({ rank: 1, playerKey: '1', name: 'A', country: 'Italy', points: 10350, tour: 'ATP' }),
        ]), 'ATP');
        const view = presentStandings({ status: 'ready', ...parsed }, { tour: 'ATP' });
        expect(view.rankingDate).toBe('Rankings of Dec 21, 2026');
        expect(view.rows[0].points).toBe('10,350');
        expect(view.rows[0].country).toBe('Italy');
        expect(view.rows[0].countryLabel).toBe('Italy');
        expect(view.rows[0].rank).toBe('1');
    });

    it('treats an empty list as a failed load', () => {
        const parsed = normalizeStandingsPayload(payload('WTA', []), 'WTA');
        const view = presentStandings({ status: 'ready', ...parsed }, { tour: 'WTA' });
        expect(view.status).toBe('error');
        expect(view.error).toBe(RANKINGS_ERROR);
        expect(view.rows).toEqual([]);
        expect(view.error).not.toMatch(/Schedule is updating/);
    });
});

describe('standings session', () => {
    it('fetches a tour once per session and does not call other APIs', async () => {
        const calls = [];
        const session = createStandingsSession({
            fetchImpl: async (url) => {
                calls.push(String(url));
                const tour = String(url).includes('WTA') ? 'WTA' : 'ATP';
                return jsonResponse(payload(tour, [
                    row({ rank: 1, playerKey: '1', name: `${tour} One`, country: 'Italy', points: 10, tour }),
                ]));
            },
        });
        await session.load('ATP');
        await session.load('ATP');
        await session.load('WTA');
        await session.load('WTA');
        expect(calls).toEqual(['/api/standings?tour=ATP', '/api/standings?tour=WTA']);
        expect(session.peek('ATP').rows[0].name).toBe('ATP One');
        expect(session.peek('WTA').rows[0].name).toBe('WTA One');
        expect(session.lookup('ATP', '1').name).toBe('ATP One');
        expect(session.lookup('WTA', '1').name).toBe('WTA One');
    });

    it('keeps the selected tour when responses arrive out of order', async () => {
        let releaseAtp;
        const atpGate = new Promise((resolve) => { releaseAtp = resolve; });
        const session = createStandingsSession({
            fetchImpl: async (url) => {
                if (String(url).includes('tour=ATP')) {
                    await atpGate;
                    return jsonResponse(payload('ATP', [
                        row({ rank: 1, playerKey: '83795', name: 'Jaime Faria', country: 'Portugal', points: 10, tour: 'ATP' }),
                    ]));
                }
                return jsonResponse(payload('WTA', [
                    row({ rank: 1, playerKey: '83795', name: 'Alana Subasic', country: 'Montenegro', points: 9, tour: 'WTA' }),
                ]));
            },
        });
        const atpLoad = session.load('ATP');
        const wta = await session.load('WTA');
        expect(wta.rows[0].name).toBe('Alana Subasic');
        expect(session.peek('WTA').rows[0].name).toBe('Alana Subasic');
        releaseAtp();
        await atpLoad;
        expect(session.peek('WTA').rows[0].name).toBe('Alana Subasic');
        expect(session.peek('ATP').rows[0].name).toBe('Jaime Faria');
        const view = liveView('/rankings', '?tour=WTA', session.peek('WTA'));
        expect(view.rankings.rows.map((item) => item.name)).toEqual(['Alana Subasic']);
        expect(view.rankings.rows.map((item) => item.name)).not.toContain('Jaime Faria');
    });

    it('retries a failed request on force and keeps the error copy', async () => {
        let fail = true;
        const calls = [];
        const session = createStandingsSession({
            fetchImpl: async (url) => {
                calls.push(String(url));
                if (fail) return jsonResponse({ ok: false }, false);
                return jsonResponse(payload('ATP', [
                    row({ rank: 1, playerKey: '1', name: 'Recovered', country: 'Italy', points: 10, tour: 'ATP' }),
                ]));
            },
        });
        const failed = await session.load('ATP');
        expect(failed.status).toBe('error');
        const errorView = presentStandings(failed, { tour: 'ATP' });
        expect(errorView.error).toBe("Couldn't load rankings.");
        fail = false;
        await session.load('ATP');
        expect(calls).toHaveLength(1);
        const retried = await session.load('ATP', { force: true });
        expect(retried.status).toBe('ready');
        expect(retried.rows[0].name).toBe('Recovered');
        expect(calls).toHaveLength(2);
    });
});

describe('live rankings view', () => {
    it('uses standings rows instead of fixture players and keeps player links', () => {
        const parsed = normalizeStandingsPayload(payload('ATP', [
            row({ rank: 1, playerKey: '24008', name: 'Alexander Zverev', country: 'Germany', points: 10350, tour: 'ATP' }),
            row({ rank: 2, playerKey: '47275', name: 'Jannik Sinner', country: 'Italy', points: 7950, tour: 'ATP' }),
        ]), 'ATP');
        const view = liveView('/rankings', '', { status: 'ready', ...parsed });
        expect(view.rankings.rows.map((item) => item.name)).toEqual(['Alexander Zverev', 'Jannik Sinner']);
        expect(view.rankings.rows[0].href).toContain('/p/atp/24008');
        const wta = liveView('/rankings', '?tour=WTA', {
            status: 'ready',
            ...normalizeStandingsPayload(payload('WTA', [
                row({ rank: 1, playerKey: '83795', name: 'Alana Subasic', country: 'Montenegro', points: 9, tour: 'WTA' }),
            ]), 'WTA'),
        });
        expect(wta.rankings.rows[0].href).toContain('/p/wta/83795');
        expect(view.rankings.rows[0].rank).toBe('1');
        expect(view.rankings.rows[0].points).toBe('10,350');
        expect(view.rankings.rankingDate).toBe('Rankings of Dec 21, 2026');
        const shown = view.rankings.rows.map((item) => [item.rank, item.name, item.country, item.points].join(' ')).join('\n');
        expect(shown).not.toMatch(/null|undefined|NaN|Schedule is updating|No move/);
        expect(view.banner).not.toBe('Schedule is updating. Check back soon.');
    });

    it('fills player rank and country from standings already loaded for that tour', () => {
        const parsed = normalizeStandingsPayload(payload('ATP', [
            row({ rank: 1, playerKey: '24008', name: 'Alexander Zverev', country: 'Germany', points: 10350, tour: 'ATP' }),
        ]), 'ATP');
        const view = liveView('/p/atp/24008', '', { status: 'ready', ...parsed });
        expect(view.player.rank).toBe('#1');
        expect(view.player.country).toBe('Germany');
    });

    it('opens a standings-only player on ATP and WTA without mixing shared ids', () => {
        const atp = normalizeStandingsPayload(payload('ATP', [
            row({ rank: 4, playerKey: '83795', name: 'Jaime Faria', country: 'Portugal', points: 1200, tour: 'ATP', movement: 0 }),
        ]), 'ATP');
        const wta = normalizeStandingsPayload(payload('WTA', [
            row({ rank: 8, playerKey: '83795', name: 'Alana Subasic', country: 'Montenegro', points: 640, tour: 'WTA', movement: 0 }),
        ]), 'WTA');
        const atpView = liveView('/p/atp/83795', '', { status: 'ready', ...atp });
        expect(atpView.player.missing).toBe(false);
        expect(atpView.player.name).toBe('Jaime Faria');
        expect(atpView.player.rank).toBe('#4');
        expect(atpView.player.country).toBe('Portugal');
        expect(atpView.player.points).toBe('1,200 pts');
        expect(atpView.player.tour).toBe('ATP');
        expect(atpView.player.next).toBeNull();
        const wtaView = liveView('/p/wta/83795', '?tour=WTA', { status: 'ready', ...wta });
        expect(wtaView.player.name).toBe('Alana Subasic');
        expect(wtaView.player.rank).toBe('#8');
        expect(wtaView.player.country).toBe('Montenegro');
        expect(wtaView.player.points).toBe('640 pts');
        expect(wtaView.player.tour).toBe('WTA');
        const crossed = liveView('/p/wta/83795', '?tour=WTA', { status: 'ready', ...atp });
        expect(crossed.player.missing).toBe(true);
        const unknown = liveView('/p/atp/999001', '', { status: 'ready', ...atp });
        expect(unknown.player.missing).toBe(true);
        expect(JSON.stringify(unknown.player)).not.toMatch(/999001/);
    });

    it('joins the player header without a leading lone dash', () => {
        expect(playerHeaderLine({
            country: '',
            tour: 'ATP',
            rank: '#1',
            points: '10,350 pts',
            move: { glyph: '–', text: 'No move', dir: 'flat' },
        })).toBe('ATP · #1 · 10,350 pts · No move');
        expect(playerHeaderLine({
            country: 'Spain',
            tour: '',
            rank: '#1',
            points: '',
            move: { glyph: '–', text: 'No move', dir: 'flat' },
        })).toBe('Spain · #1 · No move');
        expect(playerHeaderLine({
            country: '',
            tour: '',
            rank: '#1',
            points: '',
            move: { glyph: '–', text: 'No move', dir: 'flat' },
        })).toBe('#1 · No move');
        expect(playerHeaderLine({
            rank: '#1',
            move: { glyph: '–', text: 'No move', dir: 'flat' },
        })).not.toMatch(/^–/);
    });

    it('does not use Schedule is updating for live rankings copy', () => {
        const loading = liveView('/rankings', '', { status: 'loading', tour: 'ATP', rows: [] });
        expect(loading.rankings.loading).toBe('Loading rankings…');
        const failed = liveView('/rankings', '?tour=WTA', { status: 'error', tour: 'WTA', rows: [] });
        expect(failed.rankings.error).toBe("Couldn't load rankings.");
        expect(`${failed.rankings.error} ${failed.rankings.empty} ${failed.banner}`).not.toMatch(/Schedule is updating/);
    });
});

describe('rankings shell boundaries', () => {
    it('fetches standings only from the rankings screen and renders with textContent', () => {
        const app = read('./shell/sprint1.js');
        const feed = read('./shell/liveFeed.js');
        const standings = read('./shell/standings.js');
        const view = read('./shell/viewModel.js');
        const render = app.slice(app.indexOf('function renderRankings'), app.indexOf('function boardState'));
        expect(app).toMatch(/standingsSession\.load\(route\.tour\)/);
        expect(app).toMatch(/route\.view === 'rankings'/);
        expect(app).toMatch(/standings-retry/);
        expect(app).toMatch(/rankings-more/);
        expect(app).toMatch(/STANDINGS_PAGE/);
        expect(app).toMatch(/RANKINGS_SKIP/);
        expect(read('./shell/standings.js')).toMatch(/Skip rankings list/);
        expect(render).toMatch(/\['Rank', 'Player', 'Points'\]/);
        expect(render).toMatch(/scope', 'col'/);
        expect(render).toMatch(/rankings-table--standings/);
        expect(read('./shell/sprint1.css')).toMatch(/\.rankings-table--standings\s*\{[^}]*table-layout:\s*fixed/);
        expect(read('./shell/sprint1.css')).toMatch(/overflow-wrap:\s*break-word/);
        expect(read('./shell/sprint1.css')).toMatch(/min-width:\s*0/);
        expect(read('./shell/sprint1.css')).not.toMatch(/\.rankings-table\s*\{[^}]*table-layout:\s*fixed/);
        expect(render).toMatch(/aria-hidden/);
        expect(render).toMatch(/s1-rank-country/);
        expect(render).not.toMatch(/Age|Move|No move/);
        expect(app).not.toMatch(/\/api\/player-stats|\/api\/player\?/);
        expect(app).not.toMatch(/innerHTML|insertAdjacentHTML|apiFetch/);
        expect(standings).toMatch(/\/api\/standings\?tour=/);
        expect(standings).not.toMatch(/\/api\/(?!standings)/);
        expect(feed).not.toMatch(/\/api\/standings/);
        expect(view).toMatch(/presentStandings/);
        expect(read('./shell/router.js')).toMatch(/path.endsWith\('\/rankings'\)/);
        expect(read('./sw.js')).toMatch(/CACHE_VERSION\s*=\s*'tw-v70'/);
        expect(read('./styles.css')).toMatch(/--text-muted:\s*#666670/);
        expect(read('./styles.css')).toMatch(/--text-muted:\s*#848d97/);
        expect(read('./shell/sprint1.css')).toMatch(/\.s1-rankings-date\s*\{[^}]*margin:\s*0 0 16px/);
        expect(read('./shell/sprint1.css')).toMatch(/\.s1-rankings-tour\s*\{[^}]*max-width:\s*320px/);
        const rankingsPaint = app.slice(app.indexOf("route.view === 'rankings'"), app.indexOf("} else if (!allowed && !liveFeed)"));
        expect(rankingsPaint).not.toMatch(/loadLiveFeed/);
    });
});
