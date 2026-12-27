import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it } from 'vitest';

const scoresHtml = readFileSync('scores.html', 'utf8');
const scripts = ['shared.js', 'scoreAge.js', 'live.js', 'scores.js'];

function pageHtml() {
    const bare = scoresHtml.replace(/<script[\s\S]*?<\/script>/g, '');
    const tags = scripts.map((file) => `<script>${readFileSync(file, 'utf8')}</script>`).join('\n');
    return bare.replace('</body>', tags + '\n</body>');
}

function matchRow() {
    return {
        matchKey: 'a1',
        tournamentKey: 'ta',
        tournamentName: 'ATP Open',
        player1Key: 'p1',
        player2Key: 'p2',
        player1Name: 'Ada',
        player2Name: 'Bea',
        status: 'Live',
        isLive: true,
        setScores: ['6-4', '3-2'],
        eventType: 'ATP',
    };
}

function jsonResponse(data, fetchedAt) {
    return {
        ok: true,
        status: 200,
        headers: { get: (name) => (String(name).toLowerCase() === 'x-fetched-at' ? fetchedAt || null : null) },
        json: async () => ({ ok: true, data }),
    };
}

async function waitFor(window, predicate) {
    for (let i = 0; i < 40; i += 1) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('timed out: ' + window.document.getElementById('scoresList').textContent);
}

describe('scores first load', () => {
    let dom;

    afterEach(() => {
        if (dom) dom.window.close();
    });

    async function openScores(order) {
        const fetchedAt = new Date(Date.now() - 60 * 1000).toISOString();
        let releaseHub;
        let releaseLive;
        const hubGate = new Promise((resolve) => { releaseHub = resolve; });
        const liveGate = new Promise((resolve) => { releaseLive = resolve; });
        dom = new JSDOM(pageHtml(), {
            url: 'http://localhost/scores.html?tour=ATP',
            runScripts: 'dangerously',
            pretendToBeVisual: true,
            beforeParse(window) {
                window.IntersectionObserver = class {
                    observe() {}
                    unobserve() {}
                    disconnect() {}
                };
                window.fetch = async (href) => {
                    const path = String(href);
                    if (path.includes('/api/hub')) {
                        await hubGate;
                        return jsonResponse({
                            tournament: { key: 'ta', name: 'ATP Open' },
                            todaysMatches: [matchRow()],
                            featuredMatch: matchRow(),
                        });
                    }
                    if (path.includes('/api/livescore')) {
                        await liveGate;
                        return jsonResponse([matchRow()], fetchedAt);
                    }
                    return jsonResponse([]);
                };
            },
        });
        if (order === 'live-first') {
            releaseLive();
            await waitFor(dom.window, () => true);
            await new Promise((resolve) => setTimeout(resolve, 30));
            releaseHub();
        } else {
            releaseHub();
            await new Promise((resolve) => setTimeout(resolve, 30));
            releaseLive();
        }
        await waitFor(dom.window, () => {
            const text = dom.window.document.getElementById('scoresList').textContent;
            return text.includes('Ada') && text.includes('Live');
        });
        return dom.window;
    }

    it('shows Live on first paint when the live answer arrives before the match list', async () => {
        const window = await openScores('live-first');
        const list = window.document.getElementById('scoresList').textContent;
        expect(list).toContain('Ada');
        expect(list).toContain('Live');
        expect(list).toContain('6');
        expect(window.document.getElementById('scoresUpdatedNote').textContent).toMatch(/Scores updated/);
        expect(window.document.getElementById('liveStatusPill').textContent).toBe('Live');
    });

    it('shows a neutral Last score pill when the live update is older than 10 minutes', async () => {
        const fetchedAt = new Date(Date.now() - 11 * 60 * 1000).toISOString();
        dom = new JSDOM(pageHtml(), {
            url: 'http://localhost/scores.html?tour=ATP',
            runScripts: 'dangerously',
            pretendToBeVisual: true,
            beforeParse(window) {
                window.IntersectionObserver = class {
                    observe() {}
                    unobserve() {}
                    disconnect() {}
                };
                window.fetch = async (href) => {
                    const path = String(href);
                    if (path.includes('/api/hub')) {
                        return jsonResponse({
                            tournament: { key: 'ta', name: 'ATP Open' },
                            todaysMatches: [matchRow()],
                            featuredMatch: matchRow(),
                        });
                    }
                    if (path.includes('/api/livescore')) return jsonResponse([matchRow()], fetchedAt);
                    return jsonResponse([]);
                };
            },
        });
        await waitFor(dom.window, () => {
            const pill = dom.window.document.getElementById('liveStatusPill');
            return pill && pill.textContent === 'Last score';
        });
        const pill = dom.window.document.getElementById('liveStatusPill');
        expect(pill.textContent).toBe('Last score');
        expect(pill.className).toContain('live-status-last');
        expect(pill.className).not.toContain('live-status-connected');
    });

    it('shows Live on first paint when the hub arrives before the live answer', async () => {
        const window = await openScores('hub-first');
        const list = window.document.getElementById('scoresList').textContent;
        expect(list).toContain('Ada');
        expect(list).toContain('Live');
        expect(window.document.getElementById('scoresUpdatedNote').textContent).toMatch(/Scores updated/);
        expect(window.document.getElementById('liveStatusPill').textContent).toBe('Live');
    });
});
