import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderPicks } from './shell/account.js';
import { applyNav, planClick } from './shell/navPlan.js';
import { hrefFor, parseLocation } from './shell/router.js';
import {
    PICKS_API_FIXTURES,
    PICKS_COPY,
    accuracyOf,
    actionFromSave,
    displayNameOf,
    emptyBoardState,
    lockLabel,
    matchSubline,
    meRecordLine,
    pointsLabel,
    presentPicks,
    rateLimitMessage,
    readLeaderboardPayload,
    readMinePayload,
    readOpenPayload,
    readSavePayload,
    reducePicks,
    rowOffScreen,
    voidReasonLabel,
} from './shell/picks.js';
import { loadMemberPicks, pickRequestBody, savePick } from './shell/picksClient.js';
import { shouldFetchPicks } from './shell/session.js';

const root = new URL('./', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const SCRIPT_NAME = '<script>alert(1)</script>';
const DAY_START = '2026-11-16T23:00:00.000Z';
const BEFORE_DAY = Date.parse('2026-11-15T12:00:00.000Z');

function createElement(tag) {
    const node = {
        tagName: String(tag).toUpperCase(),
        className: '',
        children: [],
        attrs: {},
        listeners: {},
        disabled: false,
        hidden: false,
        value: '',
        type: '',
        id: '',
        appendChild(child) {
            this.children.push(child);
            return child;
        },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; },
        addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
        set textContent(value) {
            this.children = [{ tagName: '#text', textContent: value == null ? '' : String(value), children: [] }];
        },
        get textContent() {
            return this.children.map((child) => child.textContent || '').join('');
        },
        set innerHTML(_value) { throw new Error('innerHTML'); },
    };
    return node;
}

function mount() {
    const host = createElement('div');
    globalThis.document = { createElement };
    return host;
}

function walk(node, acc = []) {
    acc.push(node);
    (node.children || []).forEach((child) => walk(child, acc));
    return acc;
}

function openMatch(extra = {}) {
    return {
        matchKey: 'm1',
        tournamentKey: 'nitto-2026',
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
        savedPick: null,
        locked: false,
        generation: 0,
        ...extra,
    };
}

function ready(open) {
    return { phase: 'ready', open, mine: [], board: [], errors: {} };
}

describe('picks contract matches the API payloads', () => {
    it('reads open, mine, save, and leaderboard fixtures', () => {
        const open = readOpenPayload(PICKS_API_FIXTURES.open);
        expect(open.map((match) => match.lockKind)).toEqual(['start', 'day_start']);
        expect(open[1].locksAtUtc).toBe(DAY_START);
        expect(open[1].pick).toBe('zverev');
        expect(open[0].savedPick).toBeNull();

        const mine = readMinePayload(PICKS_API_FIXTURES.mine);
        expect(mine.map((row) => row.result)).toEqual([
            'correct', 'wrong', 'pending', 'void', 'void', 'void', 'void',
        ]);
        expect(mine.map((row) => voidReasonLabel(row.result === 'void' ? row.voidReason : 'unused'))).toContain('Walkover');

        const board = readLeaderboardPayload(PICKS_API_FIXTURES.leaderboard);
        expect(board[1].displayName).toBe('Member');
        expect(board[0]).toEqual({ rank: 1, displayName: 'Ada', points: 4, graded: 5, isMe: true });
        expect(board[1].isMe).toBe(false);
        expect(board[2].isMe).toBe(false);
        expect(accuracyOf(board[0].points, board[0].graded)).toBeCloseTo(4 / 5);
        expect(accuracyOf(board[2].points, board[2].graded)).toBeCloseTo(1 / 3);
        expect(accuracyOf(1, 0)).toBeNull();

        const saved = readSavePayload(PICKS_API_FIXTURES.save);
        expect(saved).toEqual({
            matchKey: 'atp-finals-sf1',
            pickedPlayerKey: 'sinner',
            result: 'pending',
            voidReason: null,
            locksAtUtc: '2026-11-21T19:30:00.000Z',
            confidence: null,
        });
        const published = JSON.stringify({
            open: PICKS_API_FIXTURES.open,
            mine: PICKS_API_FIXTURES.mine,
            leaderboard: PICKS_API_FIXTURES.leaderboard,
            save: PICKS_API_FIXTURES.save,
        });
        expect(published).not.toMatch(/rank_gap|memberId|email|@/);
    });

    it('drops private and scoring fields from a response', () => {
        const [match] = readOpenPayload(PICKS_API_FIXTURES.polluted);
        const blob = JSON.stringify(match);
        expect(blob).not.toMatch(/email|memberId|rank_gap|odds|score|points/);
        expect(Object.keys(match).sort()).toEqual([
            'confidence', 'date', 'generation', 'lockKind', 'locked', 'locksAtUtc', 'matchKey',
            'pick', 'player1Key', 'player1Name', 'player2Key', 'player2Name', 'price',
            'round', 'savedConfidence', 'savedPick', 'startsAtUtc', 'status', 'tier', 'tour', 'tournamentKey', 'tournamentName',
        ].sort());
        expect(match.price).toBeNull();
        expect(match.confidence).toBeNull();
    });

    it('posts matchKey, playerKey, and tour', async () => {
        expect(pickRequestBody('atp-finals-sf1', 'sinner', 'ATP')).toEqual({
            matchKey: 'atp-finals-sf1',
            playerKey: 'sinner',
            tour: 'ATP',
        });
        const calls = [];
        await savePick('atp-finals-sf1', 'sinner', 'ATP', {
            fetch: async (url, opts) => {
                calls.push({ url, opts });
                return new Response(JSON.stringify({ ok: true, data: PICKS_API_FIXTURES.save }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                });
            },
        });
        expect(calls[0].url).toBe('/api/picks');
        expect(calls[0].opts.method).toBe('POST');
        expect(calls[0].opts.credentials).toBe('include');
        expect(calls[0].opts.headers['Content-Type']).toBe('application/json');
        expect(calls[0].opts.headers.Authorization).toBeUndefined();
        expect(JSON.parse(calls[0].opts.body)).toEqual({ matchKey: 'atp-finals-sf1', playerKey: 'sinner', tour: 'ATP' });
        expect(Object.keys(JSON.parse(calls[0].opts.body)).sort()).toEqual(['matchKey', 'playerKey', 'tour']);
    });

    it('loads the three member reads and stops on 401 and 403', async () => {
        const paths = [];
        const ok = await loadMemberPicks({
            fetch: async (url, opts) => {
                paths.push(url);
                expect(opts.credentials).toBe('include');
                expect(opts.method).toBe('GET');
                expect(opts.body).toBeUndefined();
                if (url === '/api/picks/open') {
                    return new Response(JSON.stringify({ ok: true, data: PICKS_API_FIXTURES.open }), { status: 200 });
                }
                if (url === '/api/picks/mine') {
                    return new Response(JSON.stringify({ ok: true, data: PICKS_API_FIXTURES.mine }), { status: 200 });
                }
                return new Response(JSON.stringify({ ok: true, data: PICKS_API_FIXTURES.leaderboard }), { status: 200 });
            },
        });
        expect(paths).toEqual(['/api/picks/open', '/api/picks/mine', '/api/leaderboard']);
        expect(ok.state.open).toHaveLength(2);
        expect(ok.state.mine).toHaveLength(7);
        expect(ok.state.board[1].displayName).toBe('Member');

        const denied = await loadMemberPicks({
            fetch: async (url) => new Response(JSON.stringify({ ok: false, error: 'Sign in' }), {
                status: url === '/api/leaderboard' ? 401 : 200,
            }),
        });
        expect(denied.auth).toBe('signed-out');

        const guest = await loadMemberPicks({
            fetch: async () => new Response(JSON.stringify({ ok: false, error: 'Forbidden' }), { status: 403 }),
        });
        expect(guest.auth).toBe('guest');
        expect(shouldFetchPicks()).toBe(false);
        expect(shouldFetchPicks({ status: 'member', sampleSession: true })).toBe(false);
        expect(shouldFetchPicks({ status: 'member', sampleSession: false })).toBe(true);
        expect(shouldFetchPicks({ status: 'guest' })).toBe(false);
    });
});

describe('lock copy and void reasons', () => {
    const locksAt = '2026-11-21T19:30:00.000Z';
    const at = Date.parse(locksAt);

    it('switches from a clock to a countdown at 60 minutes', () => {
        const match = { lockKind: 'start', locksAtUtc: locksAt };
        expect(lockLabel(match, at - 60 * 60 * 1000, 'America/Phoenix')).toMatch(/^Locks at /);
        expect(lockLabel(match, at - 60 * 60 * 1000 + 1, 'America/Phoenix')).toBe('Locks in 60 min');
        expect(lockLabel(match, at - 42 * 60 * 1000, 'UTC')).toBe('Locks in 42 min');
        expect(lockLabel(match, at - 1, 'UTC')).toBe('Locks in 1 min');
        expect(lockLabel(match, at, 'UTC')).toBe('Locked');
        expect(lockLabel({ ...match, locked: true }, at - 3 * 60 * 60 * 1000, 'UTC')).toBe('Locked');
        expect(lockLabel({ lockKind: 'slot', locksAtUtc: locksAt }, at - 90 * 60 * 1000, 'UTC')).toMatch(/^Locks at /);
    });

    it('formats a day_start lock in Phoenix and Rome', () => {
        const match = { lockKind: 'day_start', locksAtUtc: DAY_START };
        expect(lockLabel(match, BEFORE_DAY, 'America/Phoenix')).toBe('Locks Mon 4:00 PM');
        expect(lockLabel(match, BEFORE_DAY, 'Europe/Rome')).toBe('Locks Tue 12:00 AM');
        expect(lockLabel(match, Date.parse(DAY_START) - 30 * 60 * 1000, 'America/Phoenix')).toBe('Locks Mon 4:00 PM');
    });

    it('labels every void reason and a missing one', () => {
        expect(voidReasonLabel('walkover')).toBe('Walkover');
        expect(voidReasonLabel('cancelled')).toBe('Cancelled');
        expect(voidReasonLabel('player_changed')).toBe('Player changed');
        expect(voidReasonLabel(null)).toBe('Void');
        expect(voidReasonLabel(undefined)).toBe('Void');
        expect(voidReasonLabel('')).toBe('Void');
        expect(voidReasonLabel('other')).toBe('Void');
        expect(displayNameOf('')).toBe('Member');
        expect(displayNameOf(null)).toBe('Member');
        expect(displayNameOf('  ')).toBe('Member');
        expect(meRecordLine(readMinePayload(PICKS_API_FIXTURES.mine))).toBe('1\u20131 \u00b7 1 pt');
        expect(pointsLabel(0)).toBe('0 pts');
        expect(pointsLabel(1)).toBe('1 pt');
        expect(pointsLabel(2)).toBe('2 pts');
        expect(meRecordLine([{ result: 'wrong' }])).toBe('0\u20131 \u00b7 0 pts');
        expect(meRecordLine([])).toBe('');
        expect(rateLimitMessage(9)).toBe('Too many changes. Try again in 9s.');
        expect(rateLimitMessage(null)).toBe('Too many changes. Try again in 60s.');
    });

    it('never uses the retired midnight sentence', () => {
        const banned = `Locks by ${'midnight'}`;
        const skip = new Set(['node_modules', '.git']);
        const files = [];
        function walkDir(dir) {
            readdirSync(dir).forEach((name) => {
                if (skip.has(name)) return;
                const full = join(dir, name);
                const stat = statSync(full);
                if (stat.isDirectory()) walkDir(full);
                else if (/\.(js|html|css|mjs|json|md)$/.test(name)) files.push(full);
            });
        }
        walkDir(fileURLToPath(root));
        expect(files.length).toBeGreaterThan(10);
        files.forEach((file) => {
            expect(readFileSync(file, 'utf8'), file).not.toContain(banned);
        });
    });
});

describe('optimistic pick, revert, and 409', () => {
    it('fills the pick, ignores a second tap, and reverts on a save error', () => {
        const tapped = reducePicks(ready([openMatch()]), { type: 'tap', matchKey: 'm1', playerKey: 'sinner' });
        expect(tapped.request).toEqual({ matchKey: 'm1', playerKey: 'sinner', generation: 1, tour: 'ATP' });
        expect(tapped.state.open[0].pick).toBe('sinner');
        const again = reducePicks(tapped.state, { type: 'tap', matchKey: 'm1', playerKey: 'sinner' });
        expect(again.request).toBeNull();
        expect(again.state.open[0].pick).toBe('sinner');

        const failed = reducePicks(tapped.state, actionFromSave(tapped.request, { ok: false, status: 400, retryAfter: null }));
        expect(failed.state.open[0].pick).toBeNull();
        expect(failed.state.errors.m1).toBe(PICKS_COPY.saveError);

        const limited = reducePicks(tapped.state, actionFromSave(tapped.request, {
            ok: false,
            status: 429,
            retryAfter: '12',
        }));
        expect(limited.state.open[0].pick).toBeNull();
        expect(limited.state.errors.m1).toBe('Too many changes. Try again in 12s.');

        const signedOut = reducePicks(tapped.state, actionFromSave(tapped.request, { ok: false, status: 401 }));
        expect(signedOut.state.auth).toBe('signed-out');
        expect(signedOut.state.open).toEqual([]);
        expect(signedOut.state.mine).toEqual([]);
        expect(signedOut.state.board).toEqual([]);
        expect(signedOut.state.signedOutAfterSave).toBe(true);
        const guest = reducePicks(tapped.state, actionFromSave(tapped.request, { ok: false, status: 403 }));
        expect(guest.state.auth).toBe('guest');
    });

    it('flips a 409 into a locked card and goes back to the saved pick', () => {
        const tapped = reducePicks(ready([openMatch({ pick: 'alcaraz', savedPick: 'alcaraz' })]), {
            type: 'tap',
            matchKey: 'm1',
            playerKey: 'sinner',
        });
        const locked = reducePicks(tapped.state, actionFromSave(tapped.request, { ok: false, status: 409 }));
        expect(locked.state.open[0].locked).toBe(true);
        expect(locked.state.open[0].pick).toBe('alcaraz');
        expect(locked.state.open[0].savedPick).toBe('alcaraz');
        expect(locked.state.errors.m1).toBe('That match is locked.');
        expect(lockLabel(locked.state.open[0], Date.parse('2026-11-21T12:00:00.000Z'), 'UTC')).toBe('Locked');

        const view = presentPicks(locked.state, {
            segment: 'open',
            now: Date.parse('2026-11-21T12:00:00.000Z'),
            timeZone: 'UTC',
        });
        const host = mount();
        renderPicks(host, { status: 'member', ...view });
        expect(host.textContent).toContain('Locked');
        expect(host.textContent).toContain('That match is locked.');
        expect(host.textContent).toContain('Jannik Sinner');
        const picked = walk(host).find((node) => node.getAttribute && node.getAttribute('aria-pressed') === 'true');
        expect(picked.disabled).toBe(true);
        expect(picked.getAttribute('aria-label')).toBe('Locked, No, Carlos Alcaraz');
    });

    it('shows no pick when the first save is refused as locked', () => {
        const tapped = reducePicks(ready([openMatch()]), { type: 'tap', matchKey: 'm1', playerKey: 'sinner' });
        const locked = reducePicks(tapped.state, actionFromSave(tapped.request, { ok: false, status: 409, code: 'locked' }));
        expect(locked.state.open[0].locked).toBe(true);
        expect(locked.state.open[0].pick).toBeNull();
        expect(locked.state.mine).toEqual([]);
    });

    it('renders names with textContent and aria-label attributes', () => {
        const state = ready([openMatch({
            player1Name: SCRIPT_NAME,
            player2Name: '<img src=x onerror=alert(1)>',
        })]);
        const view = presentPicks({
            ...state,
            board: readLeaderboardPayload([
                { rank: 1, displayName: SCRIPT_NAME, points: 2, graded: 2, isMe: true },
            ]),
        }, { segment: 'leaders', displayName: SCRIPT_NAME, now: Date.now(), timeZone: 'UTC' });
        const host = mount();
        renderPicks(host, { status: 'member', ...view });
        expect(host.textContent).toContain(SCRIPT_NAME);
        expect(host.textContent).toContain('2 pts');
        expect(walk(host).some((node) => node.tagName === 'SCRIPT' || node.tagName === 'IMG')).toBe(false);
        const name = walk(host).find((node) => node.className === 's1-board-name');
        expect(name.textContent).toBe(SCRIPT_NAME);
        expect(name.children[0].tagName).toBe('#text');
        expect(name.getAttribute('aria-label')).toBeNull();
        const mineRow = walk(host).find((node) => node.getAttribute && node.getAttribute('data-mine-row') === '1');
        expect(mineRow.className).toContain('is-mine');
        const pin = walk(host).find((node) => node.getAttribute && node.getAttribute('data-pin') === '1');
        const pinName = walk(pin).find((node) => node.className === 's1-board-name');
        expect(pinName.textContent).toBe(SCRIPT_NAME);
        expect(pinName.children[0].tagName).toBe('#text');

        const openView = presentPicks(state, { segment: 'open', now: Date.parse('2026-11-20T00:00:00.000Z'), timeZone: 'UTC' });
        const openHost = mount();
        renderPicks(openHost, { status: 'member', ...openView });
        const button = walk(openHost).find((node) => node.getAttribute && node.getAttribute('data-player-key') === 'sinner');
        expect(button.getAttribute('aria-label')).toBe(`Yes, ${SCRIPT_NAME}`);
        expect(button.textContent).toBe('Yes');
        expect(openHost.textContent).toContain(SCRIPT_NAME);
        expect(walk(openHost).some((node) => node.tagName === 'SCRIPT' || node.tagName === 'IMG')).toBe(false);
        ['shell/account.js', 'shell/picks.js', 'shell/picksClient.js', 'shell/sprint1.js'].forEach((file) => {
            expect(read(file)).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write/);
        });
    });

    it('shows each mine row state from the fixture', () => {
        const view = presentPicks({
            phase: 'ready',
            open: [],
            mine: readMinePayload(PICKS_API_FIXTURES.mine),
            board: [],
            errors: {},
        }, { segment: 'mine', now: Date.now(), timeZone: 'UTC' });
        const host = mount();
        renderPicks(host, { status: 'member', ...view });
        expect(host.textContent).toContain('1\u20131');
        expect(view.mine.points).toBe('1 pt');
        expect(host.textContent).toContain('1 pt');
        expect(host.textContent).not.toContain('1 pts');
        expect(host.textContent).toContain('Correct +1');
        expect(host.textContent).toContain('Wrong');
        expect(host.textContent).toContain('This match is paused while we update the schedule.');
        expect(host.textContent).toContain('Void \u00b7 Walkover');
        expect(host.textContent).toContain('Void \u00b7 Cancelled');
        expect(host.textContent).toContain('Void \u00b7 Player changed');
        expect(host.textContent).toContain('Will Jannik Sinner beat Carlos Alcaraz?');
        const labels = view.mine.rows.map((row) => row.label);
        expect(labels).toEqual([
            'Correct +1', 'Wrong', 'This match is paused while we update the schedule.', 'Void \u00b7 Walkover', 'Void \u00b7 Cancelled', 'Void \u00b7 Player changed', 'Void',
        ]);
        expect(view.mine.rows[2].change).toBe(false);
        expect(view.mine.counts.open).toBe(1);
    });
});

describe('picks segment stays on back', () => {
    it('restores Leaderboard after leaving the tab', () => {
        const stack = [];
        let index = -1;
        const api = {
            getScroll: () => 0,
            setScroll() {},
            getState: () => (index >= 0 ? stack[index].state : null),
            commitScroll() {},
            pushState(state, href) {
                stack.splice(index + 1);
                stack.push({ state, href });
                index += 1;
            },
            replaceState(state, href) { stack[index] = { state, href }; },
            back() { if (index > 0) index -= 1; },
        };
        const picks = parseLocation('/picks', '');
        api.pushState({ tw: true, navDepth: 0 }, hrefFor(picks, '/picks'));
        const toBoard = planClick(picks, { kind: 'filter', patch: { board: 'leaders' } });
        expect(toBoard.method).toBe('replace');
        applyNav(api, { ...toBoard, href: hrefFor(toBoard.route, '/picks') });
        expect(stack[index].href).toBe('/picks?board=leaders');
        const toMe = planClick(parseLocation('/picks', '?board=leaders'), {
            kind: 'view',
            route: { view: 'me', fileMode: false },
        });
        applyNav(api, { ...toMe, href: hrefFor(toMe.route, '/picks') });
        expect(stack[index].href).toBe('/me');
        api.back();
        const restored = stack[index].href;
        expect(restored).toBe('/picks?board=leaders');
        expect(parseLocation('/picks', '?board=leaders').board).toBe('leaders');
        const empty = presentPicks(emptyBoardState(), { segment: 'leaders' });
        const host = mount();
        renderPicks(host, { status: 'member', ...empty });
        expect(host.textContent).toContain(PICKS_COPY.emptyBoard);
        const mine = presentPicks(emptyBoardState(), { segment: 'mine' });
        const mineHost = mount();
        renderPicks(mineHost, { status: 'member', ...mine });
        expect(mineHost.textContent).toContain(PICKS_COPY.emptyMine);
    });

    it('pins my row only when it is outside the frame', () => {
        expect(rowOffScreen(
            { top: 900, bottom: 960, height: 60 },
            { top: 80, bottom: 700, insetBottom: 56 },
        )).toBe(true);
        expect(rowOffScreen(
            { top: 120, bottom: 180, height: 60 },
            { top: 80, bottom: 700, insetBottom: 56 },
        )).toBe(false);
        const board = readLeaderboardPayload(PICKS_API_FIXTURES.leaderboard);
        const view = presentPicks({
            phase: 'ready',
            open: [],
            mine: [],
            board,
            errors: {},
        }, { segment: 'leaders', displayName: 'Nico', now: Date.now(), timeZone: 'UTC' });
        expect(view.board.rows[0].mine).toBe(true);
        expect(view.board.rows[0].pointsLabel).toBe('4 pts');
        expect(view.board.rows[0].accuracyLabel).toBe('80%');
        expect(view.board.rows[1].displayName).toBe('Member');
        expect(view.board.rows[1].mine).toBe(false);
        expect(view.board.rows[2].displayName).toBe('Nico');
        expect(view.board.rows[2].mine).toBe(false);
        expect(view.board.rows[2].pointsLabel).toBe('1 pt');
    });

    it('highlights only the server isMe row and pluralizes every points label', () => {
        const board = readLeaderboardPayload([
            { rank: 1, displayName: 'Ada', points: 0, graded: 2, isMe: 1 },
            { rank: 1, displayName: 'Ada', points: 1, graded: 1, isMe: true },
            { rank: 3, displayName: SCRIPT_NAME, points: 2, graded: 4, isMe: 'true' },
        ]);
        expect(board.map((row) => row.isMe)).toEqual([false, true, false]);
        const view = presentPicks({
            phase: 'ready',
            open: [],
            mine: [{ result: 'correct' }],
            board,
            errors: {},
        }, { segment: 'leaders', displayName: 'Ada', now: Date.now(), timeZone: 'UTC' });
        expect(view.meLine).toBe('1\u20130 \u00b7 1 pt');
        expect(view.mine.points).toBe('1 pt');
        expect(view.board.rows.map((row) => row.mine)).toEqual([false, true, false]);
        expect(view.board.rows.map((row) => row.pointsLabel)).toEqual(['0 pts', '1 pt', '2 pts']);
        const host = mount();
        renderPicks(host, { status: 'member', ...view });
        const rows = walk(host).filter((node) => node.className && String(node.className).split(' ').includes('s1-board-row'));
        expect(rows.map((node) => node.className.includes('is-mine'))).toEqual([false, true, false]);
        expect(rows[1].getAttribute('data-mine-row')).toBe('1');
        expect(rows[0].getAttribute('data-mine-row')).toBeNull();
        const name = walk(rows[1]).find((node) => node.className === 's1-board-name');
        expect(name.textContent).toBe('Ada');
        expect(name.children[0].tagName).toBe('#text');
        const labels = walk(host).filter((node) => node.className === 's1-board-points').map((node) => node.textContent);
        expect(labels).toEqual(['0 pts', '1 pt', '2 pts', '1 pt']);
        expect(walk(host).some((node) => node.tagName === 'SCRIPT')).toBe(false);
        expect(read('shell/picks.js')).not.toMatch(/displayName === myName|options\.displayName/);
        expect(read('shell/sprint1.js')).not.toMatch(/displayName: account\.displayName/);
    });
});

describe('picks card start times', () => {
    const phoenix = 'America/Phoenix';
    const now = Date.parse('2026-01-01T19:00:00.000Z'); // 12:00 PM Phoenix

    it('names today, tomorrow, a later day, and a start just after local midnight', () => {
        expect(matchSubline({ round: 'Final', startsAtUtc: '2026-01-01T21:30:00.000Z' }, phoenix, now))
            .toBe('Final · Today, 2:30 PM');
        expect(matchSubline({ round: 'Final', startsAtUtc: '2026-01-02T18:00:00.000Z' }, phoenix, now))
            .toBe('Final · Tomorrow, 11:00 AM');
        expect(matchSubline({ round: 'Final', startsAtUtc: '2026-01-04T16:00:00.000Z' }, phoenix, now))
            .toBe('Final · Sun, Jan 4, 9:00 AM');
        // 12:05 AM Phoenix on 2 Jan is 07:05 UTC. Checked at 12:30 AM Phoenix.
        expect(matchSubline({ startsAtUtc: '2026-01-02T07:05:00.000Z' }, phoenix, Date.parse('2026-01-02T07:30:00.000Z')))
            .toBe('Today, 12:05 AM');
        expect(matchSubline({ round: 'Final', startsAtUtc: '' }, phoenix, now)).toBe('Final · Time TBA');
        expect(matchSubline({ round: 'Final' }, phoenix, now)).toBe('Final · Time TBA');
        expect(lockLabel({ locksAtUtc: '2026-01-01T21:30:00.000Z', lockKind: 'start' }, now, phoenix))
            .toBe('Locks at 2:30 PM');
    });

    it('lets pick names wrap at spaces and hyphens before breaking a long part', () => {
        const css = read('shell/sprint1.css');
        const rule = css.match(/\.s1-pick-question\s*\{([^}]*)\}/);
        expect(rule[1]).toMatch(/overflow-wrap:\s*break-word/);
        expect(rule[1]).not.toMatch(/overflow-wrap:\s*anywhere/);
        expect(css).toMatch(/\.s1-pick-side\s*\{[^}]*min-height:\s*48px/);
        expect(css).toMatch(/\.s1-board-acc\s*\{[^}]*color:\s*var\(--text-secondary\)/);
    });
});

describe('service worker tw-v69', () => {
    it('never caches /api/picks or /api/leaderboard', () => {
        const sw = read('sw.js');
        expect(sw).toMatch(/CACHE_VERSION\s*=\s*'tw-v69'/);
        expect(sw).toMatch(/pathname === '\/api\/picks' \|\| pathname\.startsWith\('\/api\/picks\/'\)/);
        expect(sw).toMatch(/pathname === '\/api\/leaderboard' \|\| pathname\.startsWith\('\/api\/leaderboard\/'\)/);
        expect(sw).toMatch(/if \(isPrivateApi\(url\.pathname\)\)/);
        expect(read('sprint1.html')).toMatch(/shell\/sprint1\.js\?v=tw56/);
        expect(read('sprint1.html')).not.toMatch(/script src="https?:/);
    });
});

function fileURLToPath(url) {
    return decodeURIComponent(url.pathname);
}
