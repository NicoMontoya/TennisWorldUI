import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const drawsHtml = readFileSync('draws.html', 'utf8');
const scripts = [
    'shared.js',
    'scoreAge.js',
    'live.js',
    'components/DrawBracket.js',
    'drawOrder.js',
    'draws.js',
];

const START = Date.parse('2026-12-24T16:10:00.000Z');

function drawPayload() {
    return {
        tournamentKey: 'ta',
        name: 'ATP Open',
        rounds: [
            {
                round: 'Semifinals',
                matches: [{
                    matchKey: 'sf1',
                    round: 'Semifinals',
                    roundId: 10,
                    tournamentKey: 'ta',
                    player1Key: 'p1',
                    player2Key: 'p9',
                    player1Name: 'Ada',
                    player2Name: 'Cara',
                    status: 'Finished',
                    winner: 'player1',
                    isLive: false,
                    setScores: ['6-3', '6-2'],
                }, {
                    matchKey: 'sf2',
                    round: 'Semifinals',
                    roundId: 10,
                    tournamentKey: 'ta',
                    player1Key: 'p2',
                    player2Key: 'p8',
                    player1Name: 'Bea',
                    player2Name: 'Dee',
                    status: 'Finished',
                    winner: 'player1',
                    isLive: false,
                    setScores: ['6-1', '6-4'],
                }],
            },
            {
                round: 'Final',
                matches: [{
                    matchKey: 'f1',
                    round: 'Final',
                    roundId: 12,
                    tournamentKey: 'ta',
                    player1Key: 'p1',
                    player2Key: 'p2',
                    player1Name: 'Ada',
                    player2Name: 'Bea',
                    status: 'Not Started',
                    winner: null,
                    isLive: false,
                    setScores: [],
                }],
            },
        ],
    };
}

function jsonResponse(data, fetchedAt, extra) {
    const body = Object.assign({ ok: true, data }, extra || {});
    return {
        ok: true,
        status: 200,
        headers: { get: (name) => (String(name).toLowerCase() === 'x-fetched-at' ? fetchedAt || null : null) },
        json: async () => body,
    };
}

async function flush() {
    for (let i = 0; i < 40; i += 1) await Promise.resolve();
}

function pageHtml() {
    const withScripts = drawsHtml.replace(/<script[\s\S]*?<\/script>/g, '');
    const tags = scripts.map((file) => `<script>${readFileSync(file, 'utf8')}</script>`).join('\n');
    return withScripts.replace('</body>', tags + '\n</body>');
}

describe('draws live scores', () => {
    let dom;
    let calls;
    let liveRows;
    let liveFetchedAt;

    afterEach(() => {
        if (dom) dom.window.close();
    });

    async function openPage(url) {
        calls = [];
        liveFetchedAt = liveFetchedAt || new Date(Date.now() - 60 * 1000).toISOString();
        liveRows = liveRows || [{
            matchKey: 'f1',
            round: 'Final',
            roundId: 12,
            tournamentKey: 'ta',
            player1Key: 'p1',
            player2Key: 'p2',
            player1Name: 'Ada',
            player2Name: 'Bea',
            status: 'Live',
            isLive: true,
            setScores: ['6-4', '3-2'],
        }];
        dom = new JSDOM(pageHtml(), {
            url,
            runScripts: 'dangerously',
            pretendToBeVisual: true,
            beforeParse(window) {
                window.IntersectionObserver = class {
                    observe() {}
                    unobserve() {}
                    disconnect() {}
                };
                window.HTMLElement.prototype.scrollIntoView = function () {};
                window.fetch = async (href) => {
                    const path = String(href);
                    calls.push(path);
                    if (path.includes('/api/calendar')) return jsonResponse([]);
                    if (path.includes('/api/draws')) {
                        return jsonResponse(drawPayload(), null, { asOf: '2026-12-24T04:00:00.000Z' });
                    }
                    if (path.includes('/api/livescore')) {
                        const tour = path.includes('tour=WTA') ? 'WTA' : 'ATP';
                        return jsonResponse(tour === 'ATP' ? liveRows : [], liveFetchedAt);
                    }
                    return jsonResponse([]);
                };
            },
        });
        for (let i = 0; i < 25; i += 1) {
            await flush();
            const wrap = dom.window.document.getElementById('roundMatchesWrap');
            const text = wrap ? wrap.textContent : '';
            if (text.includes('Live') || text.includes('Last score') || !url.includes('tournamentKey')) break;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        return dom.window;
    }

    function defaultLive() {
        liveFetchedAt = new Date(Date.now() - 60 * 1000).toISOString();
        liveRows = [{
            matchKey: 'f1',
            round: 'Final',
            roundId: 12,
            tournamentKey: 'ta',
            player1Key: 'p1',
            player2Key: 'p2',
            player1Name: 'Ada',
            player2Name: 'Bea',
            status: 'Live',
            isLive: true,
            setScores: ['6-4', '3-2'],
        }];
    }

    function clickList(window) {
        const btn = [...window.document.querySelectorAll('.view-toggle-btn')].find((node) => node.textContent === 'List');
        expect(btn).toBeTruthy();
        btn.click();
    }

    it('loads live.js on the draws page', () => {
        expect(drawsHtml).toMatch(/<script src="live\.js"><\/script>/);
        expect(drawsHtml.indexOf('src="live.js"')).toBeLessThan(drawsHtml.indexOf('src="draws.js"'));
    });

    it('polls livescore only while a draw is open and uses the draw tour', async () => {
        defaultLive();
        const window = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        expect(calls.some((path) => path.includes('/api/livescore?tour=ATP'))).toBe(true);
        window.document.getElementById('drawBackBtn').click();
        const afterClose = calls.filter((path) => path.includes('/api/livescore')).length;
        await new Promise((resolve) => setTimeout(resolve, 40));
        await flush();
        expect(calls.filter((path) => path.includes('/api/livescore')).length).toBe(afterClose);
    });

    it('shows Live and set scores on the list and the bracket for a 1-minute-old update', async () => {
        defaultLive();
        const window = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        const bracket = window.document.getElementById('roundMatchesWrap').textContent;
        expect(window.document.querySelector('.db-card')).toBeTruthy();
        expect(bracket).toMatch(/Live/);
        expect(bracket).toContain('Bea');
        expect(bracket).toContain('6');
        expect(bracket).toContain('4');
        clickList(window);
        const list = window.document.getElementById('roundMatchesWrap').textContent;
        expect(list).toMatch(/Live/);
        expect(list).toContain('6-4');
        expect(list).toContain('3-2');
        expect(window.document.getElementById('drawViewSub').textContent).toMatch(/Scores updated/);
    });

    it('drops the live row accent when the in-progress update is 25 minutes old', async () => {
        defaultLive();
        liveFetchedAt = new Date(Date.now() - 25 * 60 * 1000).toISOString();
        const stale = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        clickList(stale);
        const staleRow = [...stale.document.querySelectorAll('.draw-row-flat')].find((row) => row.textContent.includes('Ada') && row.textContent.includes('Bea'));
        expect(staleRow.className).not.toMatch(/draw-row-live/);
        stale.close();

        defaultLive();
        liveFetchedAt = new Date(Date.now() - 5 * 60 * 1000).toISOString();
        const fresh = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        clickList(fresh);
        const freshRow = [...fresh.document.querySelectorAll('.draw-row-flat')].find((row) => row.textContent.includes('Ada') && row.textContent.includes('Bea'));
        expect(freshRow.className).toMatch(/draw-row-live/);
    });

    it('shows Last score when the live update is 11 minutes old', async () => {
        defaultLive();
        liveFetchedAt = new Date(Date.now() - 11 * 60 * 1000).toISOString();
        const window = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        clickList(window);
        const list = window.document.getElementById('roundMatchesWrap').textContent;
        expect(list).toContain('Last score');
        expect(list).toContain('6-4');
        expect(list).not.toMatch(/\bLive\b/);
    });

    it('does not let the draw saved time decide Live or replace the live score time', async () => {
        defaultLive();
        const window = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        const note = window.document.querySelector('.draw-scores-updated');
        expect(note.textContent).toMatch(/Scores updated/);
        const liveClock = new Date(liveFetchedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        expect(note.textContent).toContain(liveClock);
        clickList(window);
        expect(window.document.getElementById('roundMatchesWrap').textContent).toMatch(/Live/);
    });

    it('reads the live time from tw:live-status when the list did not change', async () => {
        defaultLive();
        const window = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        const later = new Date(Date.now() - 30 * 1000).toISOString();
        window.dispatchEvent(new window.CustomEvent('tw:live-status', {
            detail: { status: 'connected', fetchedAt: later, matchCount: 1, tour: 'ATP' },
        }));
        const liveClock = new Date(later).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        expect(window.document.querySelector('.draw-scores-updated').textContent).toContain(liveClock);
    });

    it('applies the last live list when a draw opens after the update arrived', async () => {
        defaultLive();
        const window = await openPage('http://localhost/draws.html');
        expect(calls.some((path) => path.includes('/api/livescore'))).toBe(false);
        window.dispatchEvent(new window.CustomEvent('tw:live-update', {
            detail: { matches: liveRows, fetchedAt: liveFetchedAt, tour: 'ATP' },
        }));
        window.history.replaceState({}, '', '/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        // Re-enter through the page loader used by a fresh open.
        dom.window.close();
        const reopened = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        clickList(reopened);
        expect(reopened.document.getElementById('roundMatchesWrap').textContent).toMatch(/Live/);
        expect(reopened.document.getElementById('roundMatchesWrap').textContent).toContain('6-4');
    });

    it('leaves a finished earlier round alone when the same player is live later', async () => {
        defaultLive();
        const window = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        clickList(window);
        const list = window.document.getElementById('roundMatchesWrap').textContent;
        expect(list).toContain('6-3');
        expect(list).toContain('6-2');
        expect(window.document.querySelectorAll('.draw-badge-live').length).toBe(1);
    });

    it('matches reversed players and flips the set scores', async () => {
        defaultLive();
        liveRows = [{
            matchKey: '',
            round: 'Final',
            roundId: 12,
            tournamentKey: 'ta',
            player1Key: 'p2',
            player2Key: 'p1',
            status: 'Live',
            isLive: true,
            setScores: ['4-6', '2-3'],
        }];
        const window = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        clickList(window);
        const list = window.document.getElementById('roundMatchesWrap').textContent;
        expect(list).toContain('6-4');
        expect(list).toContain('3-2');
    });

    it('does not change a match that already has a winner', async () => {
        defaultLive();
        liveRows = [{
            matchKey: 'sf1',
            round: 'Semifinals',
            roundId: 10,
            tournamentKey: 'ta',
            player1Key: 'p1',
            player2Key: 'p9',
            status: 'Live',
            isLive: true,
            setScores: ['1-0'],
        }];
        const window = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        clickList(window);
        const list = window.document.getElementById('roundMatchesWrap').textContent;
        expect(list).toContain('6-3');
        expect(list).not.toContain('1-0');
    });

    it('shows the new-results toast only when a match finishes', async () => {
        defaultLive();
        const window = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        expect(window.document.getElementById('drawToast')).toBeFalsy();
        window.dispatchEvent(new window.CustomEvent('tw:live-update', {
            detail: {
                fetchedAt: liveFetchedAt,
                matches: [Object.assign({}, liveRows[0], { setScores: ['6-4', '4-2'] })],
            },
        }));
        expect(window.document.getElementById('drawToast')).toBeFalsy();
        window.dispatchEvent(new window.CustomEvent('tw:live-update', {
            detail: {
                fetchedAt: liveFetchedAt,
                matches: [Object.assign({}, liveRows[0], {
                    isLive: false,
                    status: 'Finished',
                    winner: 'player1',
                    setScores: ['6-4', '6-2'],
                })],
            },
        }));
        expect(window.document.getElementById('drawToast').textContent).toMatch(/new results/);
    });

    it('clears Live when a match leaves the live list and does not invent a winner', async () => {
        defaultLive();
        const window = await openPage('http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP');
        clickList(window);
        expect(window.document.getElementById('roundMatchesWrap').textContent).toMatch(/Live/);
        window.dispatchEvent(new window.CustomEvent('tw:live-update', {
            detail: { matches: [], fetchedAt: liveFetchedAt },
        }));
        clickList(window);
        const list = window.document.getElementById('roundMatchesWrap').textContent;
        expect(list).not.toMatch(/\bLive\b/);
        expect(list).toContain('6-4');
        const finalRow = [...window.document.querySelectorAll('.draw-row-flat')].find((row) => row.textContent.includes('Ada') && row.textContent.includes('Bea'));
        expect(finalRow.className).not.toMatch(/draw-row-done/);
        expect(finalRow.querySelector('.draw-won')).toBeFalsy();
    });
});
