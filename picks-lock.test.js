import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderPicks } from './shell/account.js';
import {
    PICKS_API_FIXTURES,
    PICKS_COPY,
    actionFromSave,
    lockLabel,
    presentPicks,
    readLeaderboardPayload,
    readMinePayload,
    readOpenPayload,
    readPausedTours,
    reducePicks,
    saveFailureCopy,
} from './shell/picks.js';
import { loadLeaderboard, loadMemberPicks, loadMine, loadOpen, savePick } from './shell/picksClient.js';

const NOW = Date.parse('2026-11-20T12:00:00.000Z');
const LOCKS_AT = '2026-11-21T16:15:00.000Z';
const STARTS_AT = '2026-11-21T19:30:00.000Z';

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

function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

function atpMatch(extra = {}) {
    return {
        matchKey: 'atp-1',
        tournamentKey: 'nitto-2026',
        tournamentName: 'Nitto ATP Finals',
        tour: 'ATP',
        round: 'Semifinal',
        startsAtUtc: STARTS_AT,
        locksAtUtc: LOCKS_AT,
        lockKind: 'start',
        player1Key: 'sinner',
        player1Name: 'Jannik Sinner',
        player2Key: 'alcaraz',
        player2Name: 'Carlos Alcaraz',
        pick: 'alcaraz',
        savedPick: 'alcaraz',
        locked: false,
        generation: 0,
        ...extra,
    };
}

function wtaMatch(extra = {}) {
    return {
        matchKey: 'wta-1',
        tournamentKey: 'wta-finals',
        tournamentName: 'WTA Finals',
        tour: 'WTA',
        round: 'Semifinal',
        startsAtUtc: STARTS_AT,
        locksAtUtc: LOCKS_AT,
        lockKind: 'start',
        player1Key: 'swiatek',
        player1Name: 'Iga Swiatek',
        player2Key: 'sabalenka',
        player2Name: 'Aryna Sabalenka',
        pick: null,
        savedPick: null,
        locked: false,
        generation: 0,
        ...extra,
    };
}

function ready(extra = {}) {
    return {
        phase: 'ready',
        open: [atpMatch(), wtaMatch()],
        mine: [],
        board: [],
        errors: {},
        pausedTours: [],
        countingPaused: false,
        ...extra,
    };
}

function render(state, segment) {
    const view = presentPicks(state, { segment, now: NOW, timeZone: 'UTC' });
    const host = mount();
    renderPicks(host, { status: 'member', ...view });
    return { view, host };
}

function failSave(state, result) {
    const tapped = reducePicks(state, { type: 'tap', matchKey: 'atp-1', playerKey: 'sinner' });
    return reducePicks(tapped.state, actionFromSave(tapped.request, result));
}

describe('old API payloads keep today\'s picks screens', () => {
    it('loads open, mine, and leaderboard responses that omit the new fields', async () => {
        const loaded = await loadMemberPicks({
            fetch: async (url) => {
                if (url === '/api/picks/open') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.open });
                }
                if (url === '/api/picks/mine') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.mine });
                }
                return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.leaderboard });
            },
        });
        expect(loaded.state.pausedTours).toEqual([]);
        expect(loaded.state.someHidden).toBe(false);
        expect(loaded.state.countingPaused).toBe(false);
        expect(loaded.state.open).toHaveLength(2);
        expect(loaded.state.mine.every((row) => row.counts == null)).toBe(true);

        const open = render(loaded.state, 'open');
        expect(open.host.textContent).toContain('Nitto ATP Finals');
        expect(open.host.textContent).not.toContain(PICKS_COPY.pausedAll);
        expect(open.host.textContent).not.toContain(PICKS_COPY.pausedWta);
        expect(open.host.textContent).not.toContain(PICKS_COPY.emptyOpen);
        expect(open.host.textContent).not.toContain(PICKS_COPY.someHidden);
        expect(open.host.textContent).not.toContain(PICKS_COPY.boardPaused);

        const mine = render(loaded.state, 'mine');
        expect(mine.host.textContent).toContain('Correct');
        expect(mine.host.textContent).toContain('+1');
        expect(mine.host.textContent).not.toContain('Not counted');

        const board = render(loaded.state, 'leaders');
        expect(board.host.textContent).toContain('Ada');
        expect(board.host.textContent).toContain('Leaderboard');
        expect(board.host.textContent).not.toContain(PICKS_COPY.boardPaused);
    });

    it('treats a missing countingPaused flag as not paused', async () => {
        const board = await loadLeaderboard({
            fetch: async () => jsonResponse({ ok: true, data: PICKS_API_FIXTURES.leaderboard }),
        });
        expect(board.countingPaused).toBe(false);
        expect(Array.isArray(board.data)).toBe(true);
        expect(board.data).toHaveLength(3);
    });

    it('treats a missing pausedTours list as none paused', async () => {
        const open = await loadOpen({
            fetch: async () => jsonResponse({ ok: true, data: PICKS_API_FIXTURES.open }),
        });
        expect(readPausedTours(open.data)).toEqual([]);
        expect(readOpenPayload(open.data)[0].tour).toBe('ATP');
        expect(readOpenPayload(open.data)[0].locksAtUtc).toBe('2026-11-21T19:30:00.000Z');
    });

    it('keeps today\'s graded labels when counts is missing', async () => {
        const mine = await loadMine({
            fetch: async () => jsonResponse({ ok: true, data: PICKS_API_FIXTURES.mine }),
        });
        const rows = readMinePayload(mine.data);
        expect(rows[0].counts).toBeNull();
        const view = presentPicks({
            phase: 'ready',
            open: [],
            mine: rows,
            board: [],
            errors: {},
        }, { segment: 'mine', now: NOW, timeZone: 'UTC' });
        expect(view.mine.rows[0].label).toBe('Correct');
        expect(view.mine.rows[0].extra).toBe('+1');
        expect(view.mine.rows[1].label).toBe('Wrong');
    });
});

describe('new API pause, counts, and save codes', () => {
    it('keeps countingPaused beside data when the leaderboard is unwrapped', async () => {
        const board = await loadLeaderboard({
            fetch: async () => jsonResponse({
                ok: true,
                data: [{ rank: 1, displayName: 'Ada', points: 0, graded: 0, isMe: true }],
                countingPaused: true,
            }),
        });
        expect(board.countingPaused).toBe(true);
        expect(board.data[0].displayName).toBe('Ada');
        expect(board.data.countingPaused).toBeUndefined();

        const nested = await loadLeaderboard({
            fetch: async () => jsonResponse({
                ok: true,
                data: [{ rank: 1, displayName: 'Ada', points: 4, graded: 5, countingPaused: true }],
            }),
        });
        expect(nested.countingPaused).toBe(false);
        expect(nested.data[0].displayName).toBe('Ada');
    });

    it('never shows No results yet on a paused leaderboard, including an empty board', async () => {
        const loaded = await loadMemberPicks({
            fetch: async (url) => {
                if (url === '/api/picks/open') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.open });
                }
                if (url === '/api/picks/mine') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.mine });
                }
                return jsonResponse({ ok: true, data: [], countingPaused: true });
            },
        });
        const { view, host } = render(loaded.state, 'leaders');
        expect(view.board.notice).toBe(PICKS_COPY.boardPaused);
        expect(view.board.empty).toBe('');
        expect(host.textContent).toContain(PICKS_COPY.boardPaused);
        expect(host.textContent).not.toContain('No results yet');
        expect(host.textContent).not.toContain(PICKS_COPY.emptyBoard);
    });

    it('shows uncounted pick labels from counts even after countingPaused is false', () => {
        const mine = readMinePayload({
            picks: [
                { ...PICKS_API_FIXTURES.mine.picks[0], counts: false },
                { ...PICKS_API_FIXTURES.mine.picks[1], counts: false },
            ],
        });
        const { view, host } = render({
            phase: 'ready',
            open: [],
            mine,
            board: readLeaderboardPayload(PICKS_API_FIXTURES.leaderboard),
            errors: {},
            countingPaused: false,
        }, 'mine');
        expect(view.mine.rows[0].label).toBe('Correct \u00b7 Not counted');
        expect(view.mine.rows[0].extra).toBe('');
        expect(view.mine.rows[1].label).toBe('Wrong \u00b7 Not counted');
        expect(host.textContent).toContain('Correct \u00b7 Not counted');
        expect(host.textContent).toContain('Wrong \u00b7 Not counted');
        expect(host.textContent).not.toContain('+1');
        expect(readFileSync(new URL('./shell/picks.js', import.meta.url), 'utf8'))
            .toMatch(/row\.counts === false/);
        expect(readFileSync(new URL('./shell/picks.js', import.meta.url), 'utf8'))
            .not.toMatch(/countingPaused[\s\S]{0,80}Not counted|Not counted[\s\S]{0,80}countingPaused/);
    });

    it('shows the paused leaderboard notice and keeps the Leaderboard tab', async () => {
        const loaded = await loadMemberPicks({
            fetch: async (url) => {
                if (url === '/api/picks/open') {
                    return jsonResponse({ ok: true, data: { ...PICKS_API_FIXTURES.open, pausedTours: [] } });
                }
                if (url === '/api/picks/mine') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.mine });
                }
                return jsonResponse({
                    ok: true,
                    data: [
                        { rank: 1, displayName: 'Ada', points: 0, graded: 0, isMe: true },
                        { rank: 2, displayName: 'Nico', points: 0, graded: 0 },
                    ],
                    countingPaused: true,
                });
            },
        });
        expect(loaded.state.countingPaused).toBe(true);
        const { view, host } = render(loaded.state, 'leaders');
        expect(view.board.notice).toBe("The leaderboard is paused. Picks on matches that finish during the pause won't count.");
        expect(host.textContent).toContain("The leaderboard is paused. Picks on matches that finish during the pause won't count.");
        expect(host.textContent).toContain('Leaderboard');
        expect(host.textContent).not.toContain('Ada');
        expect(host.textContent).not.toContain('Nico');
        expect(host.textContent).not.toContain('0 pts');
        expect(host.textContent).not.toContain('No results yet');
        const notice = walk(host).find((node) => node.getAttribute && node.getAttribute('role') === 'status');
        expect(notice.className).toBe('s1-note');
        expect(notice.textContent).toBe("The leaderboard is paused. Picks on matches that finish during the pause won't count.");
        const tab = walk(host).find((node) => node.textContent === 'Leaderboard');
        expect(tab.getAttribute('data-board')).toBe('leaders');
        expect(tab.disabled).toBe(false);
    });

    it('marks uncounted correct and wrong picks and hides +1', () => {
        const mine = readMinePayload({
            picks: [
                { ...PICKS_API_FIXTURES.mine.picks[0], counts: false },
                { ...PICKS_API_FIXTURES.mine.picks[1], counts: false },
                { ...PICKS_API_FIXTURES.mine.picks[0], matchKey: 'counted', counts: true },
            ],
        });
        const { view, host } = render({
            phase: 'ready',
            open: [],
            mine,
            board: [],
            errors: {},
        }, 'mine');
        expect(view.mine.rows[0].label).toBe('Correct \u00b7 Not counted');
        expect(view.mine.rows[0].extra).toBe('');
        expect(view.mine.rows[1].label).toBe('Wrong \u00b7 Not counted');
        expect(view.mine.rows[2].label).toBe('Correct');
        expect(view.mine.rows[2].extra).toBe('+1');
        expect(host.textContent).toContain('Correct \u00b7 Not counted');
        expect(host.textContent).toContain('Wrong \u00b7 Not counted');
        const extras = walk(host).filter((node) => node.className === 's1-mine-extra').map((node) => node.textContent);
        expect(extras).toEqual([' +1']);
        expect(view.mine.record).toBe('2\u20131');
        expect(view.mine.points).toBe('1 pt');
        expect(view.meLine).toBe('2\u20131 \u00b7 1 pt');
    });

    it('keeps the record and adds a point only when a correct pick counts', () => {
        const mine = readMinePayload({
            picks: [
                { ...PICKS_API_FIXTURES.mine.picks[0], matchKey: 'c1', counts: false },
                { ...PICKS_API_FIXTURES.mine.picks[0], matchKey: 'c2', counts: false },
                { ...PICKS_API_FIXTURES.mine.picks[0], matchKey: 'c3', counts: true },
                { ...PICKS_API_FIXTURES.mine.picks[1], matchKey: 'w1', counts: true },
            ],
        });
        const { view, host } = render({
            phase: 'ready',
            open: [],
            mine,
            board: [],
            errors: {},
        }, 'mine');
        expect(view.mine.record).toBe('3\u20131');
        expect(view.mine.points).toBe('1 pt');
        expect(view.meLine).toBe('3\u20131 \u00b7 1 pt');
        expect(host.textContent).toContain('3\u20131');
        expect(host.textContent).toContain('1 pt');
        expect(host.textContent).not.toContain('3 pts');
        const missing = readMinePayload({
            picks: [
                { ...PICKS_API_FIXTURES.mine.picks[0], matchKey: 'old-correct' },
                { ...PICKS_API_FIXTURES.mine.picks[1], matchKey: 'old-wrong' },
            ],
        });
        const oldView = presentPicks({
            phase: 'ready',
            open: [],
            mine: missing,
            board: [],
            errors: {},
        }, { segment: 'mine', now: NOW, timeZone: 'UTC' });
        expect(oldView.mine.record).toBe('1\u20131');
        expect(oldView.mine.points).toBe('1 pt');
        expect(oldView.meLine).toBe('1\u20131 \u00b7 1 pt');
    });

    it('shows the WTA pause notice above ATP cards and keeps those cards open', () => {
        const state = ready({
            open: readOpenPayload({
                matches: [
                    { ...PICKS_API_FIXTURES.open.matches[0], pick: null },
                    {
                        ...PICKS_API_FIXTURES.open.matches[0],
                        matchKey: 'wta-hidden',
                        tournamentKey: 'wta-finals',
                        tournamentName: 'WTA Finals',
                        tour: 'WTA',
                        player1Key: 'swiatek',
                        player1Name: 'Iga Swiatek',
                        player2Key: 'sabalenka',
                        player2Name: 'Aryna Sabalenka',
                    },
                ],
                pausedTours: ['WTA'],
            }),
            pausedTours: ['WTA'],
        });
        const { view, host } = render(state, 'open');
        expect(view.openNotice).toBe('WTA picks are paused while we update the schedule.');
        expect(view.emptyOpen).toBe('');
        expect(host.textContent).toContain('WTA picks are paused while we update the schedule.');
        expect(host.textContent).toContain('Jannik Sinner');
        expect(host.textContent).not.toContain('Iga Swiatek');
        expect(host.textContent).not.toContain('No matches to pick right now');
        const notice = walk(host).find((node) => node.getAttribute && node.getAttribute('role') === 'status');
        expect(notice.className).toBe('s1-note');
        const card = walk(host).find((node) => node.getAttribute && node.getAttribute('data-match-key') === 'atp-finals-sf1');
        expect(card.className).toBe('s1-pick-card');
        const button = walk(card).find((node) => node.getAttribute && node.getAttribute('data-player-key') === 'sinner');
        expect(button.disabled).toBe(false);
        const noticeIndex = host.children.findIndex((node) => node === notice);
        const titleIndex = host.children.findIndex((node) => node.className === 's1-group-title');
        expect(noticeIndex).toBeGreaterThan(-1);
        expect(titleIndex).toBeGreaterThan(noticeIndex);
    });

    it('shows the ATP pause notice and leaves WTA cards open', () => {
        const { host } = render(ready({ pausedTours: ['ATP'] }), 'open');
        expect(host.textContent).toContain('ATP picks are paused while we update the schedule.');
        expect(host.textContent).toContain('Iga Swiatek');
        expect(host.textContent).not.toContain('Jannik Sinner');
        expect(host.textContent).not.toContain('No matches to pick right now');
    });

    it('replaces the empty open text when both tours are paused', () => {
        const { view, host } = render(ready({
            open: [],
            pausedTours: ['ATP', 'WTA'],
        }), 'open');
        expect(view.openNotice).toBe('Picks are paused while we update the schedule.');
        expect(view.emptyOpen).toBe('');
        expect(host.textContent).toContain('Picks are paused while we update the schedule.');
        expect(host.textContent).not.toContain('No matches to pick right now');
        const notice = walk(host).find((node) => node.getAttribute && node.getAttribute('role') === 'status');
        expect(notice.className).toBe('s1-note');
    });

    it('shows the someHidden line once under the open list', async () => {
        const loaded = await loadMemberPicks({
            fetch: async (url) => {
                if (url === '/api/picks/open') {
                    return jsonResponse({
                        ok: true,
                        data: { ...PICKS_API_FIXTURES.open, pausedTours: [], someHidden: true },
                    });
                }
                if (url === '/api/picks/mine') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.mine });
                }
                return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.leaderboard });
            },
        });
        expect(loaded.state.someHidden).toBe(true);
        const { view, host } = render(loaded.state, 'open');
        expect(view.someHiddenNotice).toBe('Some matches are missing while we update the schedule.');
        expect(host.textContent).toContain('Some matches are missing while we update the schedule.');
        expect(host.textContent).toContain('Jannik Sinner');
        const notices = walk(host).filter((node) => node.getAttribute && node.getAttribute('role') === 'status');
        expect(notices).toHaveLength(1);
        expect(notices[0].className).toBe('s1-note');
        expect(notices[0].textContent).toBe('Some matches are missing while we update the schedule.');
        const last = host.children[host.children.length - 1];
        expect(last).toBe(notices[0]);
    });

    it('puts the someHidden line in place of the empty open text', () => {
        const { view, host } = render(ready({ open: [], someHidden: true }), 'open');
        expect(view.emptyOpen).toBe('');
        expect(host.textContent).toContain('Some matches are missing while we update the schedule.');
        expect(host.textContent).not.toContain('No matches to pick right now');
    });

    it('hides the someHidden line when both tours are paused or the field is missing', async () => {
        const both = render(ready({
            open: [],
            pausedTours: ['ATP', 'WTA'],
            someHidden: true,
        }), 'open');
        expect(both.host.textContent).toContain('Picks are paused while we update the schedule.');
        expect(both.host.textContent).not.toContain('Some matches are missing while we update the schedule.');

        const missing = await loadOpen({
            fetch: async () => jsonResponse({ ok: true, data: PICKS_API_FIXTURES.open }),
        });
        expect(missing.data.someHidden).toBeUndefined();
        const loaded = await loadMemberPicks({
            fetch: async (url) => {
                if (url === '/api/picks/open') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.open });
                }
                if (url === '/api/picks/mine') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.mine });
                }
                return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.leaderboard });
            },
        });
        expect(loaded.state.someHidden).toBe(false);
        const { host } = render(loaded.state, 'open');
        expect(host.textContent).not.toContain('Some matches are missing while we update the schedule.');
    });

    it('shows the counting pause line on the open list above a tour notice', async () => {
        const loaded = await loadMemberPicks({
            fetch: async (url) => {
                if (url === '/api/picks/open') {
                    return jsonResponse({
                        ok: true,
                        data: { matches: PICKS_API_FIXTURES.open.matches, pausedTours: ['WTA'] },
                    });
                }
                if (url === '/api/picks/mine') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.mine });
                }
                return jsonResponse({
                    ok: true,
                    data: PICKS_API_FIXTURES.leaderboard,
                    countingPaused: true,
                });
            },
        });
        const { view, host } = render(loaded.state, 'open');
        expect(view.countingPauseNotice).toBe(PICKS_COPY.boardPaused);
        expect(host.textContent).toContain(PICKS_COPY.boardPaused);
        expect(host.textContent).toContain('WTA picks are paused while we update the schedule.');
        const notices = walk(host).filter((node) => node.getAttribute && node.getAttribute('role') === 'status');
        expect(notices.map((node) => node.textContent)).toEqual([
            PICKS_COPY.boardPaused,
            'WTA picks are paused while we update the schedule.',
        ]);
        const pauseIndex = host.children.findIndex((node) => node === notices[0]);
        const tourIndex = host.children.findIndex((node) => node === notices[1]);
        expect(tourIndex).toBeGreaterThan(pauseIndex);
    });

    it('leaves the counting pause line off the open list when nothing can be picked or the flag is missing', async () => {
        const empty = render({
            phase: 'ready',
            open: [],
            mine: [],
            board: [],
            errors: {},
            countingPaused: true,
        }, 'open');
        expect(empty.host.textContent).not.toContain(PICKS_COPY.boardPaused);
        expect(empty.host.textContent).toContain(PICKS_COPY.emptyOpen);

        const both = render(ready({
            open: [],
            pausedTours: ['ATP', 'WTA'],
            countingPaused: true,
        }), 'open');
        expect(both.host.textContent).toContain(PICKS_COPY.pausedAll);
        expect(both.host.textContent).not.toContain(PICKS_COPY.boardPaused);

        const missing = await loadMemberPicks({
            fetch: async (url) => {
                if (url === '/api/picks/open') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.open });
                }
                if (url === '/api/picks/mine') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.mine });
                }
                return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.leaderboard });
            },
        });
        expect(missing.state.countingPaused).toBe(false);
        const open = render(missing.state, 'open');
        expect(open.host.textContent).not.toContain(PICKS_COPY.boardPaused);

        const resumed = await loadMemberPicks({
            fetch: async (url) => {
                if (url === '/api/picks/open') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.open });
                }
                if (url === '/api/picks/mine') {
                    return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.mine });
                }
                return jsonResponse({
                    ok: true,
                    data: PICKS_API_FIXTURES.leaderboard,
                    countingPaused: false,
                });
            },
        });
        expect(resumed.state.countingPaused).toBe(false);
        expect(render(resumed.state, 'open').host.textContent).not.toContain(PICKS_COPY.boardPaused);
        expect(render(resumed.state, 'leaders').host.textContent).not.toContain(PICKS_COPY.boardPaused);
    });

    it('reads locksAtUtc for the card clock and ignores the start time', () => {
        const match = atpMatch({ startsAtUtc: STARTS_AT, locksAtUtc: LOCKS_AT, lockKind: 'start' });
        expect(lockLabel(match, NOW, 'UTC')).toBe('Locks at 4:15 PM');
        const { host } = render(ready({ open: [match] }), 'open');
        expect(host.textContent).toContain('Locks at 4:15 PM');
        expect(host.textContent).not.toContain('Locks at 7:30 PM');
    });

    it('sends tour from the card on save', async () => {
        const tapped = reducePicks(ready(), { type: 'tap', matchKey: 'wta-1', playerKey: 'swiatek' });
        expect(tapped.request.tour).toBe('WTA');
        const calls = [];
        await savePick(tapped.request.matchKey, tapped.request.playerKey, tapped.request.tour, {
            fetch: async (url, opts) => {
                calls.push({ url, body: JSON.parse(opts.body) });
                return jsonResponse({ ok: true, data: PICKS_API_FIXTURES.save });
            },
        });
        expect(calls[0].body).toEqual({ matchKey: 'wta-1', playerKey: 'swiatek', tour: 'WTA' });
        expect(readFileSync(new URL('./shell/sprint1.js', import.meta.url), 'utf8'))
            .toContain('savePick(pending.matchKey, pending.playerKey, pending.tour)');
    });
});

describe('save errors choose copy by code', () => {
    const serverError = 'server said the court is closed';

    it('freezes the card only for locked, including a 409 with no code', () => {
        const locked = failSave(ready({ open: [atpMatch()] }), {
            ok: false,
            status: 409,
            code: 'locked',
            error: serverError,
        });
        expect(locked.state.open[0].locked).toBe(true);
        expect(locked.state.open[0].pick).toBe('alcaraz');
        expect(locked.state.errors['atp-1']).toBe('That match is locked.');
        expect(locked.state.errors['atp-1']).not.toContain(serverError);

        const legacy = failSave(ready({ open: [atpMatch()] }), { ok: false, status: 409 });
        expect(legacy.state.open[0].locked).toBe(true);
        expect(legacy.state.errors['atp-1']).toBe('That match is locked.');

        const { host } = render(locked.state, 'open');
        expect(host.textContent).toContain('That match is locked.');
        expect(host.textContent).toContain('Locked');
        expect(host.textContent).not.toContain(serverError);
        const button = walk(host).find((node) => node.getAttribute && node.getAttribute('data-player-key') === 'sinner');
        expect(button.disabled).toBe(true);
    });

    it('never marks a card locked for schedule_old or other_tour', () => {
        const paused = failSave(ready({ open: [atpMatch()] }), {
            ok: false,
            status: 503,
            code: 'schedule_old',
            error: serverError,
        });
        expect(paused.state.open[0].locked).toBe(false);
        expect(paused.state.open[0].pick).toBe('alcaraz');
        expect(paused.state.errors['atp-1']).toBe('This match is paused while we update the schedule.');
        expect(paused.state.errors['atp-1']).not.toBe(PICKS_COPY.saveError);
        expect(paused.state.errors['atp-1']).not.toContain(serverError);

        const held = failSave(ready({ open: [atpMatch()] }), {
            ok: false,
            status: 409,
            code: 'other_tour',
            error: serverError,
        });
        expect(held.state.open[0].locked).toBe(false);
        expect(held.state.open[0].pick).toBe('alcaraz');
        expect(held.state.errors['atp-1']).toBe("Couldn't save this pick.");
        expect(held.state.errors['atp-1']).not.toContain(serverError);

        const pausedView = render(paused.state, 'open');
        expect(pausedView.host.textContent).toContain('This match is paused while we update the schedule.');
        expect(pausedView.host.textContent).not.toContain('That match is locked.');
        const pausedButton = walk(pausedView.host).find((node) => (
            node.getAttribute && node.getAttribute('data-player-key') === 'sinner'
        ));
        expect(pausedButton.disabled).toBe(false);

        const heldView = render(held.state, 'open');
        expect(heldView.host.textContent).toContain("Couldn't save this pick.");
        const heldButton = walk(heldView.host).find((node) => (
            node.getAttribute && node.getAttribute('data-player-key') === 'sinner'
        ));
        expect(heldButton.disabled).toBe(false);
        expect(heldView.host.textContent).not.toContain(serverError);
    });

    it('uses the other_tour text for tour_required and leaves the card open', () => {
        expect(saveFailureCopy(400, 'tour_required')).toBe(saveFailureCopy(409, 'other_tour'));
        const failed = failSave(ready({ open: [atpMatch()] }), {
            ok: false,
            status: 400,
            code: 'tour_required',
            error: serverError,
        });
        expect(failed.state.open[0].locked).toBe(false);
        expect(failed.state.open[0].pick).toBe('alcaraz');
        expect(failed.state.errors['atp-1']).toBe("Couldn't save this pick.");
        const { host } = render(failed.state, 'open');
        expect(host.textContent).toContain("Couldn't save this pick.");
        expect(host.textContent).not.toContain(serverError);
        const button = walk(host).find((node) => node.getAttribute && node.getAttribute('data-player-key') === 'sinner');
        expect(button.disabled).toBe(false);
    });

    it('reads each save error code from the response and ignores the error string', async () => {
        const cases = [
            { status: 409, code: 'locked', copy: 'That match is locked.' },
            { status: 409, code: 'other_tour', copy: "Couldn't save this pick." },
            { status: 503, code: 'schedule_old', copy: 'This match is paused while we update the schedule.' },
            { status: 400, code: 'tour_required', copy: "Couldn't save this pick." },
        ];
        for (const item of cases) {
            const result = await savePick('atp-1', 'sinner', 'ATP', {
                fetch: async () => jsonResponse({ ok: false, error: serverError, code: item.code }, item.status),
            });
            expect(result.ok).toBe(false);
            expect(result.status).toBe(item.status);
            expect(result.code).toBe(item.code);
            const failed = failSave(ready({ open: [atpMatch()] }), result);
            expect(failed.state.errors['atp-1']).toBe(item.copy);
            expect(failed.state.errors['atp-1']).not.toContain(serverError);
            if (item.code === 'locked') expect(failed.state.open[0].locked).toBe(true);
            else {
                expect(failed.state.open[0].locked).toBe(false);
                expect(failed.state.open[0].pick).toBe('alcaraz');
            }
        }
    });

    it('clears picks after a save returns 401 and shows the signed-out Picks line', async () => {
        const saved = await savePick('atp-1', 'sinner', 'ATP', {
            fetch: async () => jsonResponse({ ok: false, error: 'Sign in' }, 401),
        });
        expect(saved.status).toBe(401);
        const loaded = ready({
            open: [atpMatch({ player1Name: 'Jannik Sinner', pick: 'sinner', savedPick: 'sinner' })],
            mine: readMinePayload(PICKS_API_FIXTURES.mine),
            board: readLeaderboardPayload([
                { rank: 1, displayName: 'Ada Lovelace', points: 4, graded: 5, isMe: true },
            ]),
        });
        const tapped = reducePicks(loaded, { type: 'tap', matchKey: 'atp-1', playerKey: 'alcaraz' });
        const failed = reducePicks(tapped.state, actionFromSave(tapped.request, saved));
        expect(failed.state.auth).toBe('signed-out');
        expect(failed.state.signedOutAfterSave).toBe(true);
        expect(failed.state.open).toEqual([]);
        expect(failed.state.mine).toEqual([]);
        expect(failed.state.board).toEqual([]);

        ['open', 'mine', 'leaders'].forEach((segment) => {
            const host = mount();
            renderPicks(host, {
                status: 'signed-out',
                signedOutAfterSave: true,
                segment,
                ...presentPicks(failed.state, { segment, now: NOW, timeZone: 'UTC' }),
            });
            expect(host.textContent).toContain("You're signed out. Sign in to save your pick.");
            expect(host.textContent).toContain('Sign in');
            expect(host.textContent).not.toContain('Jannik Sinner');
            expect(host.textContent).not.toContain('Carlos Alcaraz');
            expect(host.textContent).not.toContain('Ada Lovelace');
            const link = walk(host).find((node) => node.tagName === 'A' && node.textContent === 'Sign in');
            expect(link.getAttribute('href') || link.href).toBe('/me');
        });

        const pageLoad = await loadMemberPicks({
            fetch: async (url) => new Response(JSON.stringify({ ok: false, error: 'Sign in' }), {
                status: url === '/api/picks/open' ? 401 : 200,
            }),
        });
        expect(pageLoad.auth).toBe('signed-out');
        expect(pageLoad.state).toBeNull();
        const closed = mount();
        renderPicks(closed, { status: 'signed-out' });
        expect(closed.textContent).toContain('Have an invite?');
        expect(closed.textContent).not.toContain("You're signed out. Sign in to save your pick.");
        expect(readFileSync(new URL('./shell/sprint1.js', import.meta.url), 'utf8'))
            .toContain('picksSignedOutAfterSave');
        expect(readFileSync(new URL('./shell/sprint1.js', import.meta.url), 'utf8'))
            .toMatch(/liveAccount\.status !== 'member' \|\| picksSignedOutAfterSave/);
    });

    it('keeps the normal save-failed text for a 503 with no schedule_old code', async () => {
        const result = await savePick('atp-1', 'sinner', 'ATP', {
            fetch: async () => jsonResponse({ ok: false, error: serverError }, 503),
        });
        expect(result.code).toBe('');
        const failed = failSave(ready({ open: [atpMatch()] }), result);
        expect(failed.state.open[0].locked).toBe(false);
        expect(failed.state.open[0].pick).toBe('alcaraz');
        expect(failed.state.errors['atp-1']).toBe(PICKS_COPY.saveError);
        expect(failed.state.errors['atp-1']).not.toContain(serverError);
        expect(failed.state.errors['atp-1']).not.toBe(PICKS_COPY.matchPaused);
        const { host } = render(failed.state, 'open');
        expect(host.textContent).toContain("Couldn't save your pick. Try again.");
        expect(host.textContent).not.toContain('This match is paused while we update the schedule.');
        const button = walk(host).find((node) => node.getAttribute && node.getAttribute('data-player-key') === 'sinner');
        expect(button.disabled).toBe(false);
    });
});
