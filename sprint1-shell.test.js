import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STALE_AT, loadShellData } from './shell/dataSource.js';
import { deriveMatchPhase, formatStartLocal, isSameLocalDay, tournamentChip } from './shell/derive.js';
import { SAMPLE_NOW, buildSampleDataset } from './shell/fixtures.js';
import { applyNav, planClick } from './shell/navPlan.js';
import { sampleFixturesAllowed } from './shell/previewGate.js';
import { hrefFor, parseLocation, resolveLegacyEntity } from './shell/router.js';
import { buildView, lookupPlayer, sanitizeDisplayName, viewerFromUser } from './shell/viewModel.js';
import { classify, ensureSample } from './scripts/sprint1-preview.mjs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const ZONE = 'America/Denver';
const NOW = Date.parse(SAMPLE_NOW);

function keysDeep(value, acc = []) {
    if (Array.isArray(value)) value.forEach((item) => keysDeep(item, acc));
    else if (value && typeof value === 'object') {
        Object.entries(value).forEach(([key, item]) => {
            acc.push(key);
            keysDeep(item, acc);
        });
    }
    return acc;
}

function stringsDeep(value, acc = []) {
    if (typeof value === 'string') acc.push(value);
    else if (Array.isArray(value)) value.forEach((item) => stringsDeep(item, acc));
    else if (value && typeof value === 'object') Object.values(value).forEach((item) => stringsDeep(item, acc));
    return acc;
}

function sampleView(route) {
    const data = loadShellData({
        allowed: true,
        state: route.state,
        dataset: buildSampleDataset(),
        now: NOW,
    });
    return buildView({
        data,
        route: { ...route, sample: true },
        now: NOW,
        timeZone: ZONE,
        viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
    });
}

describe('preview gate', () => {
    const ok = { hostname: 'localhost', search: '?sample=1', preview: 'sprint1' };

    it('allows loopback only with the preview document and sample=1', () => {
        expect(sampleFixturesAllowed(ok)).toBe(true);
        expect(sampleFixturesAllowed({ ...ok, hostname: '127.0.0.1' })).toBe(true);
        expect(sampleFixturesAllowed({ ...ok, hostname: '[::1]' })).toBe(true);
    });

    it('stays off for production hosts, missing opt-in, and a forced hold', () => {
        expect(sampleFixturesAllowed({ ...ok, hostname: 'tennisworld.dev' })).toBe(false);
        expect(sampleFixturesAllowed({ ...ok, hostname: 'preview.tennisworld.dev' })).toBe(false);
        expect(sampleFixturesAllowed({ ...ok, search: '' })).toBe(false);
        expect(sampleFixturesAllowed({ ...ok, search: '?sample=true' })).toBe(false);
        expect(sampleFixturesAllowed({ ...ok, preview: 'home' })).toBe(false);
        expect(sampleFixturesAllowed({ ...ok, forceProduction: true })).toBe(false);
    });
});

describe('sample fixtures', () => {
    const data = buildSampleDataset();

    it('has no status, probability, estimate, odds, or email fields', () => {
        const keys = new Set(keysDeep(data));
        ['status', 'probability', 'estimate', 'odds', 'email', 'winProbability'].forEach((key) => {
            expect(keys.has(key)).toBe(false);
        });
        expect(stringsDeep(data).join('\n')).not.toMatch(/@/);
    });

    it('does not fetch or touch storage', () => {
        const src = read('./shell/fixtures.js');
        expect(src).not.toMatch(/\bfetch\s*\(/);
        expect(src).not.toMatch(/localStorage|sessionStorage|indexedDB|caches\./);
    });
});

describe('derived status and local time', () => {
    it('formats startsAtUtc in the viewer zone with a short zone label', () => {
        const local = formatStartLocal('2026-11-07T14:30:00.000Z', ZONE);
        expect(local.time).toBe('7:30 AM');
        expect(local.zone).toBe('MST');
        expect(local.label).toBe('7:30 AM MST');
        expect(local.date).toBe('Nov 7');
    });

    it('uses the viewer calendar day, not the feed day', () => {
        const iso = '2026-11-07T06:00:00.000Z';
        expect(isSameLocalDay(iso, NOW, 'Europe/London')).toBe(true);
        expect(isSameLocalDay(iso, NOW, ZONE)).toBe(false);
    });

    it('ignores a hard-coded status string', () => {
        const upcoming = {
            startsAtUtc: '2026-11-07T21:30:00.000Z',
            isLive: false,
            winnerId: null,
            status: 'Live',
        };
        expect(deriveMatchPhase(upcoming, NOW)).toBe('upcoming');
        const live = {
            startsAtUtc: '2026-11-07T17:20:00.000Z',
            isLive: true,
            winnerId: null,
            status: 'Scheduled',
        };
        expect(deriveMatchPhase(live, NOW)).toBe('live');
        expect(deriveMatchPhase({ ...live, winnerId: 'p-casey', status: 'Live' }, NOW)).toBe('final');
    });

    it('labels the sample tournaments Live, Final, and Starts', () => {
        const data = buildSampleDataset();
        const chip = (id) => {
            const tournament = data.tournaments.find((item) => item.id === id);
            const matches = data.matches.filter((item) => item.tournamentId === id);
            return tournamentChip(tournament, matches, NOW, ZONE).text;
        };
        expect(chip('sample-hard')).toBe('Live');
        expect(chip('sample-clay')).toBe('Final');
        expect(chip('sample-grass')).toBe('Starts Nov 16');
    });
});

describe('shell data and view', () => {
    const base = parseLocation('/schedule', '?sample=1');

    it('does not call the network for sample, empty, error, stale, or production', () => {
        const dataset = buildSampleDataset();
        ['ready', 'empty', 'error', 'stale'].forEach((state) => {
            const data = loadShellData({ allowed: true, state, dataset, now: NOW });
            expect(data.callsNetwork).toBe(false);
        });
        const held = loadShellData({ allowed: false, state: 'error', dataset, now: NOW });
        expect(held.mode).toBe('production-hold');
        expect(held.matches).toEqual([]);
        expect(held.callsNetwork).toBe(false);
        expect(held.fetchedAt).toBeNull();
    });

    it('keeps a stored sample copy on error and stamps a stale as-of', () => {
        const data = loadShellData({
            allowed: true,
            state: 'error',
            dataset: buildSampleDataset(),
            now: NOW,
        });
        expect(data.error).toMatch(/sample feed/);
        expect(data.matches.length).toBeGreaterThan(0);
        expect(data.fetchedAt).toBe(STALE_AT);
        expect(data.stale).toBe(true);
        const view = buildView({
            data,
            route: { ...base, state: 'error', sample: true },
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        expect(view.error).toMatch(/sample feed/);
        expect(view.stale).toMatch(/^as of /);
        expect(view.schedule.cards.length).toBeGreaterThan(0);
    });

    it('uses the empty state only when nothing has been stored', () => {
        const view = sampleView({ ...base, state: 'empty' });
        expect(view.schedule.empty).toBe('No schedule has been stored yet.');
        expect(view.schedule.cards).toEqual([]);
        expect(view.banner).toMatch(/Sample data/);
    });

    it('opens Schedule, tournament, match, and player within three steps', () => {
        const schedule = sampleView(base);
        const card = schedule.schedule.cards.find((item) => item.id === 'sample-hard');
        expect(card.chip).toBe('Live');
        expect(card.href).toContain('/t/atp/sample-hard');
        const tournament = sampleView(parseLocation('/t/atp/sample-hard', '?sample=1'));
        const row = tournament.tournament.matches.find((item) => item.id === 'm-hard-qf2');
        expect(row.chip).toBe('Live');
        expect(row.primary).toBe('6-4 3-3');
        expect(row.startLabel).toContain('MST');
        expect(row.href).toContain('/matchup/');
        expect(row.nav).toBe('view');
        expect(row.href).toContain('p%2Dcasey');
        const sheetRoute = parseLocation('/t/atp/sample-hard', '?sample=1&match=m-hard-qf2');
        const opened = sampleView(sheetRoute);
        expect(opened.sheet.p1.name).toBe('Casey Preview');
        expect(opened.sheet.p1.href).toContain('/p/atp/p-casey');
        expect(opened.sheet.pickLabel).toBe('Picks open soon');
        expect(opened.sheet.h2h.data.coverageNote).toMatch(/Sample/);
        const player = sampleView(parseLocation('/p/atp/p-casey', '?sample=1'));
        const legacyPlayer = sampleView(parseLocation('/p/p-casey', '?sample=1'));
        expect(legacyPlayer.player.name).toBe('Casey Preview');
        expect(player.player.name).toBe('Casey Preview');
        expect(player.player.form).toHaveLength(10);
        const copy = stringsDeep(opened).join('\n').toLowerCase();
        expect(copy).toContain('not probabilities');
        expect(copy).not.toMatch(/model estimate|betting tip|win probability|\d+%/);
    });

    it('defaults Schedule to Now and falls forward only when Now is empty', () => {
        const view = sampleView({ ...base, tour: 'ATP' });
        expect(view.schedule.segment).toBe('now');
        expect(view.schedule.cards.map((card) => card.id)).toEqual(['sample-hard', 'sample-wta']);
        expect(view.schedule.lowerCards).toEqual([]);
        expect(view.schedule.seasonOver).toBe('');
        const past = sampleView({ ...base, segment: 'past' });
        expect(past.schedule.cards.map((card) => card.id)).toEqual(['sample-clay']);
        const next = sampleView({ ...base, segment: 'upnext' });
        expect(next.schedule.cards.map((card) => card.id)).toEqual(['sample-grass']);
    });

    it('shows Today live and later-today rows from the sample clock', () => {
        const view = sampleView(parseLocation('/today', '?sample=1'));
        expect(view.today.live.map((row) => row.id)).toEqual(['m-hard-qf2']);
        expect(view.today.upNext.map((row) => row.id)).toEqual(['m-hard-qf3']);
        expect(view.today.emptyLive).toBe(false);
    });

    it('keeps picks disabled and Me free of email', () => {
        const picks = sampleView(parseLocation('/picks', '?sample=1'));
        expect(picks.picks.gate).toBe('closed');
        expect(picks.picks.teaser).toBe('Pick winners with friends and family. Invite-only.');
        expect(picks.picks.action).toBe('Have an invite?');
        const user = viewerFromUser({
            firstName: 'Ada',
            lastName: 'Lovelace',
            email: 'ada@example.com',
            favorites: [{ playerKey: 'p-avery', name: 'Avery Sample', email: 'hidden@example.com' }],
        });
        expect(user.displayName).toBe('Ada Lovelace');
        expect(user.member).toBe(false);
        expect(JSON.stringify(user)).not.toMatch(/@/);
        expect(sanitizeDisplayName('ada@example.com', '')).toBe('');
        const me = buildView({
            data: loadShellData({ allowed: true, state: 'ready', dataset: buildSampleDataset(), now: NOW }),
            route: { ...parseLocation('/me', '?sample=1'), sample: true },
            now: NOW,
            timeZone: ZONE,
            viewer: { ...user, member: true, sampleSession: false },
        });
        expect(me.me.displayName).toBe('Ada Lovelace');
        expect(me.me.recordNote).toBe('');
        expect(JSON.stringify(me.me)).not.toMatch(/@/);
        const memberPicks = buildView({
            data: loadShellData({ allowed: true, state: 'ready', dataset: buildSampleDataset(), now: NOW }),
            route: { ...parseLocation('/picks', '?sample=1'), sample: true },
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: true, member: true, displayName: 'Ada Lovelace', follows: [], sampleSession: false },
        });
        expect(memberPicks.picks.gate).toBe('member');
        expect(memberPicks.picks.segment).toBe('open');
        expect(memberPicks.picks.teaser).toBe('');
        const withRecord = buildView({
            data: loadShellData({ allowed: true, state: 'ready', dataset: buildSampleDataset(), now: NOW }),
            route: { ...parseLocation('/me', '?sample=1'), sample: true },
            now: NOW,
            timeZone: ZONE,
            viewer: {
                signedIn: true,
                member: true,
                displayName: 'Ada Lovelace',
                follows: [],
                sampleSession: false,
                record: '2\u20131 \u00b7 2 pts',
            },
        });
        expect(withRecord.me.recordNote).toBe('2\u20131 \u00b7 2 pts');
    });
});

describe('routing, back, and scroll', () => {
    it('round-trips tournament and match links', () => {
        const href = hrefFor({
            view: 'tournament',
            entityId: 'sample-hard',
            matchId: 'm-hard-qf2',
            sample: true,
            tour: 'ATP',
            fileMode: false,
        }, '/today');
        const route = parseLocation(href.split('?')[0], `?${href.split('?')[1]}`);
        expect(route.view).toBe('tournament');
        expect(route.entityId).toBe('sample-hard');
        expect(href).toContain('/t/atp/sample-hard');
        expect(route.matchId).toBe('m-hard-qf2');
        expect(route.sample).toBe(true);
        expect(safeReject('<script>')).toBeNull();
    });

    it('restores the schedule scroll after tournament, sheet, and player', () => {
        const stack = [];
        let index = -1;
        let scroll = 480;
        const api = {
            getScroll: () => scroll,
            setScroll: (y) => { scroll = y; },
            getState: () => (index >= 0 ? stack[index].state : null),
            commitScroll(y) { stack[index].state = { ...stack[index].state, scrollY: y }; },
            pushState(state, href) {
                stack.splice(index + 1);
                stack.push({ state, href });
                index += 1;
            },
            replaceState(state, href) { stack[index] = { state, href }; },
            back() {
                if (index > 0) index -= 1;
                scroll = stack[index].state.scrollY;
            },
        };
        api.pushState({ tw: true, scrollY: 480, navDepth: 0 }, '/schedule?sample=1');
        const schedule = { view: 'schedule', sample: true, fileMode: false };
        scroll = 480;
        applyNav(api, { ...planClick(schedule, {
            kind: 'view',
            route: { ...schedule, view: 'tournament', entityId: 'sample-hard' },
        }), href: '/t/atp/sample-hard?sample=1' });
        expect(scroll).toBe(0);
        scroll = 200;
        applyNav(api, { ...planClick(
            { ...schedule, view: 'tournament', entityId: 'sample-hard' },
            { kind: 'sheet', matchId: 'm-hard-qf2' },
        ), href: '/t/atp/sample-hard?sample=1&match=m-hard-qf2' });
        expect(scroll).toBe(200);
        applyNav(api, { ...planClick(
            { view: 'tournament', entityId: 'sample-hard', matchId: 'm-hard-qf2' },
            { kind: 'view', route: { view: 'player', entityId: 'p-casey', sample: true, fileMode: false } },
        ), href: '/p/atp/p-casey?sample=1' });
        expect(scroll).toBe(0);
        api.back();
        expect(scroll).toBe(200);
        expect(stack[index].href).toContain('match=m-hard-qf2');
        api.back();
        expect(scroll).toBe(200);
        api.back();
        expect(scroll).toBe(480);
        expect(stack[index].href).toContain('/schedule');
    });
});

function safeReject(value) {
    return parseLocation('/p/' + value, '').entityId;
}

describe('player and tournament links', () => {
    it('parses the tour path and keeps file mode working', () => {
        expect(parseLocation('/p/atp/47275', '')).toMatchObject({
            view: 'player', entityId: '47275', tour: 'ATP', legacyEntity: false,
        });
        expect(parseLocation('/p/wta/36558', '')).toMatchObject({
            view: 'player', entityId: '36558', tour: 'WTA',
        });
        expect(parseLocation('/t/atp/21364', '?tab=draw')).toMatchObject({
            view: 'tournament', entityId: '21364', tour: 'ATP', tab: 'draw',
        });
        expect(parseLocation('/p/88766', '?tour=WTA')).toMatchObject({
            view: 'player', entityId: '88766', tour: null, legacyEntity: true,
        });
        expect(parseLocation('/t/21364', '')).toMatchObject({
            view: 'tournament', entityId: '21364', tour: null, legacyEntity: true,
        });
        expect(parseLocation('/sprint1.html', '?view=player&id=47275&tour=WTA')).toMatchObject({
            view: 'player', entityId: '47275', tour: 'WTA', fileMode: true,
        });
        expect(hrefFor({
            view: 'player', entityId: '47275', tour: 'ATP', fileMode: false,
        }, '/today')).toBe('/p/atp/47275');
        expect(hrefFor({
            view: 'player', entityId: '36558', tour: 'WTA', fileMode: false,
        }, '/today')).toBe('/p/wta/36558');
        expect(hrefFor({
            view: 'tournament', entityId: '21364', tour: 'ATP', fileMode: false,
        }, '/today')).toBe('/t/atp/21364');
        expect(hrefFor({
            view: 'player', entityId: '47275', tour: 'WTA', fileMode: true,
        }, '/sprint1.html')).toBe('/sprint1.html?tour=WTA&view=player&id=47275');
        const missing = parseLocation('/p/itf/47275', '');
        expect(missing.view).toBe('player');
        expect(missing.invalidEntity).toBe(true);
        expect(missing.entityId).toBeNull();
        expect(parseLocation('/p/ATP/47275', '')).toMatchObject({
            view: 'player', entityId: '47275', tour: 'ATP', tourCase: true, invalidEntity: false,
        });
        expect(parseLocation('/t/Wta/17465', '')).toMatchObject({
            view: 'tournament', entityId: '17465', tour: 'WTA', tourCase: true, invalidEntity: false,
        });
        expect(parseLocation('/p/atp/47275', '').tourCase).toBe(false);
        expect(hrefFor(parseLocation('/p/ATP/47275', ''), '/today')).toBe('/p/atp/47275');
        expect(hrefFor(parseLocation('/t/Wta/17465', ''), '/today')).toBe('/t/wta/17465');
        const otherTour = parseLocation('/p/ITF/47275', '');
        expect(otherTour.invalidEntity).toBe(true);
        expect(otherTour.entityId).toBeNull();
        expect(classify('/p/ATP/47275')).toBe('shell');
        expect(classify('/t/Wta/17465')).toBe('shell');
    });

    it('does not show the other tour when a shared id is missing', () => {
        const data = {
            mode: 'live',
            now: NOW,
            fetchedAt: '2026-11-15T23:40:00.000Z',
            stale: false,
            error: null,
            neverHadData: false,
            tournaments: [
                { id: '21364', tour: 'ATP', name: 'ATP Event', tier: 'ATP', tierClass: 'tour', surface: 'hard', startDate: '2026-11-14', endDate: '2026-11-22' },
            ],
            matches: [],
            players: [
                { id: '47275', tour: 'ATP', name: 'ATP Player', country: '', rank: 1, rankMove: 0, age: 24, recentResults: [], surfaces: null, career: [] },
                { id: '47275', tour: 'WTA', name: 'WTA Player', country: '', rank: 2, rankMove: 0, age: 23, recentResults: [], surfaces: null, career: [] },
            ],
            meetings: [],
            gates: [],
        };
        const atp = buildView({
            data,
            route: parseLocation('/p/atp/47275', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        const wta = buildView({
            data,
            route: parseLocation('/p/wta/47275', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        const missing = buildView({
            data,
            route: parseLocation('/p/wta/99999', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        const wrongTournament = buildView({
            data,
            route: parseLocation('/t/wta/21364', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        expect(atp.view).toBe('player');
        expect(atp.player.name).toBe('ATP Player');
        expect(wta.player.name).toBe('WTA Player');
        expect(missing.view).toBe('player');
        expect(missing.player.missing).toBe(true);
        expect(missing.today).toBeNull();
        expect(wrongTournament.view).toBe('tournament');
        expect(wrongTournament.tournament.missing).toBe(true);
        expect(wrongTournament.schedule).toBeNull();
    });

    it('keeps shared player ids on the linked tour', () => {
        const data = {
            mode: 'live',
            now: NOW,
            fetchedAt: null,
            stale: false,
            error: null,
            neverHadData: false,
            tournaments: [
                { id: '10', tour: 'ATP', name: 'ATP Open', tier: 'ATP', tierClass: 'tour', surface: 'hard', startDate: '2026-11-02', endDate: '2026-11-08' },
                { id: '20', tour: 'WTA', name: 'WTA Open', tier: 'WTA', tierClass: 'tour', surface: 'hard', startDate: '2026-11-02', endDate: '2026-11-08' },
            ],
            players: [
                { id: '38911', tour: 'ATP', name: 'Ugo Humbert', country: '', rank: null, rankMove: 0, age: null, recentResults: [], surfaces: null, career: [] },
                { id: '38911', tour: 'WTA', name: 'Juvan', country: '', rank: null, rankMove: 0, age: null, recentResults: [], surfaces: null, career: [] },
                { id: '14609', tour: 'ATP', name: 'Monteiro', country: '', rank: null, rankMove: 0, age: null, recentResults: [], surfaces: null, career: [] },
                { id: '14609', tour: 'WTA', name: 'Dart', country: '', rank: null, rankMove: 0, age: null, recentResults: [], surfaces: null, career: [] },
            ],
            matches: [
                { id: 'a1', tournamentId: '10', tour: 'ATP', player1Id: '38911', player2Id: '14609', startsAtUtc: '2026-11-07T20:00:00.000Z', winnerId: null, setScores: [], finished: false },
                { id: 'w1', tournamentId: '20', tour: 'WTA', player1Id: '38911', player2Id: '14609', startsAtUtc: '2026-11-07T21:00:00.000Z', winnerId: null, setScores: [], finished: false },
            ],
            meetings: [],
            gates: [],
        };
        const humbert = buildView({
            data, route: parseLocation('/p/atp/38911', ''), now: NOW, timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        const juvan = buildView({
            data, route: parseLocation('/p/wta/38911', ''), now: NOW, timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        const monteiro = buildView({
            data, route: parseLocation('/p/atp/14609', ''), now: NOW, timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        const dart = buildView({
            data, route: parseLocation('/p/wta/14609', ''), now: NOW, timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        expect(humbert.player.name).toBe('Ugo Humbert');
        expect(humbert.player.next.p2.name).toBe('Monteiro');
        expect(juvan.player.name).toBe('Juvan');
        expect(juvan.player.next.p2.name).toBe('Dart');
        expect(monteiro.player.name).toBe('Monteiro');
        expect(dart.player.name).toBe('Dart');
        const follows = buildView({
            data,
            route: parseLocation('/today', '?tour=WTA'),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: true, displayName: '', follows: [{ playerKey: '38911', name: 'Followed' }], sampleSession: false },
        });
        expect(follows.today.follows[0].name).toBe('Juvan');
        expect(follows.today.follows[0].href).toContain('/p/wta/38911');
    });

    it('looks up a player on a copied tour:id map', () => {
        const players = new Map([
            ['ATP:83795', { id: '83795', tour: 'ATP', name: 'Jaime Faria' }],
            ['WTA:83795', { id: '83795', tour: 'WTA', name: 'Alana Subasic' }],
        ]);
        const copied = new Map(players);
        expect(copied.lookup).toBeUndefined();
        expect(lookupPlayer(copied, '83795', 'ATP').name).toBe('Jaime Faria');
        expect(lookupPlayer(copied, '83795', 'WTA').name).toBe('Alana Subasic');
        expect(lookupPlayer(copied, '83795', null)).toBeNull();
        expect(read('./shell/viewModel.js')).not.toMatch(/\.lookup\s*=/);
        const view = buildView({
            data: {
                mode: 'live',
                now: NOW,
                fetchedAt: null,
                stale: false,
                error: null,
                neverHadData: false,
                tournaments: [],
                matches: [],
                players: [
                    { id: '83795', tour: 'ATP', name: 'Jaime Faria', country: '', rank: null, rankMove: 0, age: null, recentResults: [], surfaces: null, career: [] },
                    { id: '83795', tour: 'WTA', name: 'Alana Subasic', country: '', rank: null, rankMove: 0, age: null, recentResults: [], surfaces: null, career: [] },
                ],
                meetings: [],
                gates: [],
            },
            route: parseLocation('/p/wta/83795', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        expect(view.player.name).toBe('Alana Subasic');
    });

    it('keeps next match and recent results on the linked tour when an id is shared', () => {
        const data = {
            mode: 'live',
            now: NOW,
            fetchedAt: '2026-11-07T18:00:00.000Z',
            stale: false,
            error: null,
            neverHadData: false,
            tournaments: [
                { id: '100', tour: 'ATP', name: 'Lisbon ATP', tier: 'ATP', tierClass: 'tour', surface: 'hard', startDate: '2026-11-02', endDate: '2026-11-08' },
                { id: '200', tour: 'WTA', name: 'Lisbon WTA', tier: 'WTA', tierClass: 'tour', surface: 'hard', startDate: '2026-11-02', endDate: '2026-11-08' },
            ],
            players: [
                { id: '83795', tour: 'ATP', name: 'Jaime Faria', country: '', rank: null, rankMove: 0, age: null, recentResults: [], surfaces: null, career: [] },
                { id: '83795', tour: 'WTA', name: 'Alana Subasic', country: '', rank: null, rankMove: 0, age: null, recentResults: [], surfaces: null, career: [] },
                { id: '11', tour: 'ATP', name: 'ATP Opponent', country: '', rank: null, rankMove: 0, age: null, recentResults: [], surfaces: null, career: [] },
                { id: '22', tour: 'WTA', name: 'WTA Opponent', country: '', rank: null, rankMove: 0, age: null, recentResults: [], surfaces: null, career: [] },
            ],
            matches: [
                { id: 'atp-next', tournamentId: '100', player1Id: '83795', player2Id: '11', startsAtUtc: '2026-11-07T20:00:00.000Z', isLive: false, winnerId: null, setScores: [], finished: false },
                { id: 'wta-next', tournamentId: '200', player1Id: '83795', player2Id: '22', startsAtUtc: '2026-11-07T21:00:00.000Z', isLive: false, winnerId: null, setScores: [], finished: false },
                { id: 'atp-final', tournamentId: '100', player1Id: '83795', player2Id: '11', startsAtUtc: '2026-11-06T16:00:00.000Z', isLive: false, winnerId: '83795', setScores: ['6-4', '6-2'], finished: true },
                { id: 'wta-final', tournamentId: '200', player1Id: '83795', player2Id: '22', startsAtUtc: '2026-11-06T17:00:00.000Z', isLive: false, winnerId: '22', setScores: ['6-3', '6-1'], finished: true },
            ],
            meetings: [],
            gates: [],
        };
        const atp = buildView({
            data,
            route: parseLocation('/p/atp/83795', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        const wta = buildView({
            data,
            route: parseLocation('/p/wta/83795', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        expect(atp.player.name).toBe('Jaime Faria');
        expect(atp.player.next.tournamentName).toBe('Lisbon ATP');
        expect(atp.player.next.p2.name).toBe('ATP Opponent');
        expect(atp.player.recent).toHaveLength(1);
        expect(atp.player.recent[0].text).toContain('ATP Opponent');
        expect(atp.player.recent[0].text).toContain('Lisbon ATP');
        expect(atp.player.recent[0].text).not.toContain('WTA Opponent');
        expect(wta.player.name).toBe('Alana Subasic');
        expect(wta.player.next.tournamentName).toBe('Lisbon WTA');
        expect(wta.player.next.p2.name).toBe('WTA Opponent');
        expect(wta.player.recent).toHaveLength(1);
        expect(wta.player.recent[0].text).toContain('WTA Opponent');
        expect(wta.player.recent[0].text).toContain('Lisbon WTA');
        expect(wta.player.recent[0].text).not.toContain('ATP Opponent');
    });

    it('rewrites a legacy digits link in the shell and keeps textContent rendering', () => {
        const app = read('./shell/sprint1.js');
        expect(app).toMatch(/resolveLegacyEntity/);
        expect(app).toMatch(/legacyEntity/);
        expect(app).not.toMatch(/innerHTML|insertAdjacentHTML/);
        expect(read('./sw.js')).toMatch(/pathname\.startsWith\('\/p\/'\)/);
        expect(read('./sw.js')).toMatch(/pathname\.startsWith\('\/t\/'\)/);
        expect(read('./shell/liveFeed.js')).toMatch(/\/api\/fixtures/);
        expect(read('./shell/liveFeed.js')).not.toMatch(/\/api\/players/);
    });

    it('resolves an id-only link after data arrives and never assumes ATP', () => {
        const route = parseLocation('/p/83795', '');
        expect(route.tour).toBeNull();
        const pending = resolveLegacyEntity(route, { players: [], tournaments: [] });
        expect(pending.status).toBe('empty');
        expect(pending.route.legacyEntity).toBe(true);

        const later = {
            players: [
                { id: '83795', tour: 'WTA', name: 'Alana Subasic' },
            ],
            tournaments: [],
        };
        const one = resolveLegacyEntity(route, later);
        expect(one.status).toBe('replace');
        expect(one.href).toBe('/p/wta/83795');
        expect(one.route.tour).toBe('WTA');

        const both = resolveLegacyEntity(route, {
            players: [
                { id: '83795', tour: 'ATP', name: 'Jaime Faria' },
                { id: '83795', tour: 'WTA', name: 'Alana Subasic' },
            ],
        });
        expect(both.status).toBe('choice');
        expect(both.heading).toBe('Which player?');
        expect(both.choices).toEqual([
            { name: 'Jaime Faria', tour: 'ATP', href: '/p/atp/83795' },
            { name: 'Alana Subasic', tour: 'WTA', href: '/p/wta/83795' },
        ]);

        const tournamentRoute = parseLocation('/t/21364', '');
        const tournamentBoth = resolveLegacyEntity(tournamentRoute, {
            tournaments: [
                { id: '21364', tour: 'ATP', name: 'ATP Open' },
                { id: '21364', tour: 'WTA', name: 'WTA Open' },
            ],
        });
        expect(tournamentBoth.status).toBe('choice');
        expect(tournamentBoth.heading).toBe('Which tournament?');
        expect(tournamentBoth.choices.map((row) => row.tour)).toEqual(['ATP', 'WTA']);

        const unresolved = buildView({
            data: {
                mode: 'live',
                now: NOW,
                fetchedAt: null,
                stale: false,
                error: null,
                neverHadData: false,
                tournaments: [],
                matches: [],
                players: [{ id: '83795', tour: 'ATP', name: 'Jaime Faria', country: '', rank: null, rankMove: 0, age: null, recentResults: [], surfaces: null, career: [] }],
                meetings: [],
                gates: [],
            },
            route,
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        expect(unresolved.player.missing).toBe(true);
        expect(unresolved.player.name).toBeUndefined();
    });

    it('uses the empty copy and a way back without repeating the typed id', () => {
        const app = read('./shell/sprint1.js');
        expect(app).toMatch(/Nothing to show for this player yet\./);
        expect(app).toMatch(/See rankings/);
        expect(app).toMatch(/Nothing to show for this tournament yet\./);
        expect(app).toMatch(/See schedule/);
        expect(read('./shell/router.js')).toMatch(/Which player\?/);
        expect(read('./shell/router.js')).toMatch(/Which tournament\?/);
        expect(app).not.toMatch(/No player for that link/);
        expect(app).not.toMatch(/No tournament for that link/);
        expect(app).not.toMatch(/innerHTML|insertAdjacentHTML/);
        const missing = buildView({
            data: {
                mode: 'live',
                now: NOW,
                fetchedAt: null,
                stale: false,
                error: null,
                neverHadData: false,
                tournaments: [],
                matches: [],
                players: [],
                meetings: [],
                gates: [],
            },
            route: parseLocation('/p/atp/83795', ''),
            now: NOW,
            timeZone: ZONE,
            viewer: { signedIn: false, displayName: '', follows: [], sampleSession: false },
        });
        expect(missing.player.missing).toBe(true);
        expect(JSON.stringify(missing.player)).not.toContain('83795');
    });
});

describe('preview server and cache boundaries', () => {
    it('adds sample=1 only on shell routes and blocks the API', () => {
        expect(classify('/today')).toBe('shell');
        expect(classify('/t/sample-hard')).toBe('shell');
        expect(classify('/p/p-casey')).toBe('shell');
        expect(classify('/t/atp/sample-hard')).toBe('shell');
        expect(classify('/p/wta/p-jordan')).toBe('shell');
        expect(classify('/p/atp/47275')).toBe('shell');
        expect(classify('/t/atp/21364')).toBe('shell');
        expect(classify('/styles.css')).toBe('file');
        expect(classify('/api/fixtures')).toBe('block-api');
        expect(ensureSample('/schedule')).toBe('/schedule?sample=1');
        expect(ensureSample('/t/sample-hard?match=m-hard-qf2')).toBe('/t/sample-hard?match=m-hard-qf2&sample=1');
        expect(ensureSample('/p/atp/47275')).toBe('/p/atp/47275?sample=1');
        expect(ensureSample('/today?sample=1')).toBeNull();
        expect(ensureSample('/styles.css')).toBeNull();
        expect(ensureSample('/api/hub')).toBeNull();
    });

    it('keeps the preview out of the service worker and does not register one', () => {
        const sw = read('./sw.js');
        const shared = read('./shared.js');
        const page = read('./sprint1.html');
        const app = read('./shell/sprint1.js');
        expect(sw).toMatch(/CACHE_VERSION\s*=\s*'tw-v68'/);
        expect(sw).toMatch(/pathname === '\/sprint1\.html'/);
        expect(sw).toMatch(/pathname\.startsWith\('\/shell\/'\)/);
        expect(sw).not.toMatch(/SHELL_ASSETS[\s\S]*fixtures\.js/);
        expect(shared).toMatch(/isSprint1PreviewDocument/);
        expect(shared).toMatch(/data-tw-preview'\) === 'sprint1'/);
        expect(page).toMatch(/noindex,nofollow/);
        expect(page).toMatch(/src="\/shared\.js"/);
        expect(page).toMatch(/src="\/shell\/sprint1\.js\?v=tw56"/);
        expect(page).not.toMatch(/src="shared\.js"/);
        expect(page).not.toMatch(/cloudflareinsights|innerHTML/);
        expect(app).not.toMatch(/innerHTML|apiFetch|insertAdjacentHTML/);
        expect(app).not.toMatch(/^import .*fixtures/m);
        expect(app).toMatch(/import\('\.\/fixtures\.js'\)/);
        expect(read('./shell/sprint1.css')).toMatch(/min-height:\s*44px/);
        expect(read('./shell/sprint1.css')).toMatch(/56px \+ env\(safe-area-inset-bottom\)/);
        expect(read('./shell/sprint1.css')).toMatch(/max-width:\s*767px/);
        expect(read('./shell/sprint1.css')).toMatch(/min-width:\s*1280px/);
        expect(read('./shell/sprint1.css')).toMatch(/90dvh/);
    });
});
