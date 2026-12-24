// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const html = readFileSync('sprint1.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'))
    .replace(/<script[\s\S]*?<\/script>/g, '');

const START = Date.parse('2026-12-24T16:10:00.000Z');

function fixtureRow(score) {
    return {
        matchKey: 'a1',
        tournamentKey: 'ta',
        tournamentName: 'ATP Open',
        tour: 'ATP',
        tier: 'tour',
        date: '2026-12-24',
        startsAtUtc: '2026-12-24T14:00:00.000Z',
        round: 'Final',
        roundId: 12,
        player1Key: 'p1',
        player2Key: 'p2',
        player1Name: 'Ada',
        player2Name: 'Bea',
        status: 'Live',
        isLive: true,
        setScores: score,
    };
}

function jsonResponse(body, fetchedAt) {
    return {
        ok: true,
        headers: { get: (name) => (String(name).toLowerCase() === 'x-fetched-at' ? fetchedAt : null) },
        json: async () => body,
    };
}

async function flush() {
    for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

describe('open Today page live refresh', () => {
    let calls;
    let score;
    let fetchedAt;
    let failNext;
    let hidden;

    beforeEach(() => {
        vi.resetModules();
        vi.useFakeTimers();
        vi.setSystemTime(START);
        calls = [];
        score = ['6-4', '3-2'];
        fetchedAt = new Date(START - 60 * 1000).toISOString();
        failNext = false;
        hidden = false;
        document.documentElement.setAttribute('data-tw-preview', 'sprint1');
        document.body.innerHTML = body;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        window.history.replaceState({}, '', '/today');
        globalThis.fetch = async (url) => {
            const path = String(url);
            calls.push(path);
            if (path.startsWith('/api/auth/')) {
                return { ok: false, status: 401, headers: { get: () => null }, json: async () => ({ ok: false }) };
            }
            if (failNext && path.startsWith('/api/')) {
                throw new Error('offline');
            }
            const row = fixtureRow(score);
            if (path.startsWith('/api/fixtures')) {
                return jsonResponse({ ok: true, data: [row] }, fetchedAt);
            }
            if (path.startsWith('/api/livescore')) {
                const tour = path.includes('WTA') ? 'WTA' : 'ATP';
                return jsonResponse({ ok: true, data: tour === 'ATP' ? [row] : [] }, fetchedAt);
            }
            return { ok: false, headers: { get: () => null }, json: async () => ({ ok: false }) };
        };
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    async function bootToday() {
        await import('./scoreAge.js');
        await import('./shell/sprint1.js');
        await flush();
        await vi.advanceTimersByTimeAsync(0);
        await flush();
    }

    function pageText() {
        return document.getElementById('shellMain').textContent;
    }

    function scheduleCalls() {
        return calls.filter((path) => path.startsWith('/api/fixtures') || path.startsWith('/api/livescore'));
    }

    it('shows a second update after 30 seconds without a reload', async () => {
        await bootToday();
        expect(pageText()).toContain('Ada');
        expect(pageText()).toContain('3-2');
        expect(pageText()).toMatch(/Live/);
        const first = scheduleCalls().length;
        expect(first).toBeGreaterThan(0);

        score = ['6-4', '4-2'];
        fetchedAt = new Date(START + 30 * 1000 - 20 * 1000).toISOString();
        await vi.advanceTimersByTimeAsync(30 * 1000);
        await flush();

        expect(scheduleCalls().length).toBeGreaterThan(first);
        expect(pageText()).toContain('4-2');
        expect(pageText()).not.toContain('3-2');
        expect(pageText()).toMatch(/Live/);
    });

    it('keeps the rows after a failed refetch and drops Live once the update is over 10 minutes old', async () => {
        await bootToday();
        expect(pageText()).toContain('Ada');
        expect(pageText()).toMatch(/Live/);

        failNext = true;
        await vi.advanceTimersByTimeAsync(30 * 1000);
        await flush();
        expect(pageText()).toContain('Ada');
        expect(pageText()).toContain('Bea');
        expect(pageText()).toContain('6-4');

        await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
        await flush();
        expect(pageText()).toContain('Ada');
        expect(pageText()).toContain('6-4');
        expect(pageText()).toContain('Last score');
        expect(pageText()).not.toMatch(/\bLive\b/);
    });

    it('makes no requests while the tab is hidden', async () => {
        await bootToday();
        const before = scheduleCalls().length;
        hidden = true;
        await vi.advanceTimersByTimeAsync(30 * 1000);
        await flush();
        expect(scheduleCalls().length).toBe(before);
    });
});
