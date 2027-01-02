import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it } from 'vitest';

const scriptSrc = readFileSync('script.js', 'utf8');

function pageHtml() {
    return `<!DOCTYPE html><html><body>
        <nav id="mainNav"></nav>
        <div id="rankingsTitle"></div>
        <div id="rankingsSubtitle"></div>
        <div id="th-col4"></div>
        <div id="th-col5"></div>
        <div id="th-col6"></div>
        <div id="th-col7"></div>
        <div id="th-col8"></div>
        <div id="th-col9"></div>
        <div id="th-col10"></div>
        <div id="calendarView">
            <div id="calWeekLabel"></div>
            <div id="calendarCards"></div>
            <button class="cal-tour-tab active" data-tour="ATP">ATP</button>
            <button class="cal-tour-tab" data-tour="WTA">WTA</button>
        </div>
        <div id="drawView" style="display:none">
            <div id="drawNavTitle"></div>
            <div id="drawNavMeta"></div>
            <div id="roundTabs"></div>
            <div id="roundMatchesWrap"></div>
            <div id="drawsSectionSubtitle"></div>
        </div>
        <script>${scriptSrc}</script>
    </body></html>`;
}

async function flush() {
    for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

describe('home calendar draw tour', () => {
    let dom;

    afterEach(() => {
        if (dom) dom.window.close();
    });

    async function openCalendar() {
        const calls = [];
        dom = new JSDOM(pageHtml(), {
            url: 'http://localhost/',
            runScripts: 'dangerously',
            pretendToBeVisual: true,
            beforeParse(window) {
                window.IntersectionObserver = class {
                    observe() {}
                    unobserve() {}
                    disconnect() {}
                };
                window.fetch = async (url) => {
                    calls.push(String(url));
                    const path = String(url);
                    if (path.includes('/api/calendar')) {
                        return {
                            ok: true,
                            json: async () => ({
                                ok: true,
                                data: [{
                                    tournamentKey: 'wta-1',
                                    name: 'Sample WTA',
                                    season: 2026,
                                    surface: 'Hard',
                                    startDate: '2026-11-16',
                                    endDate: '2026-11-22',
                                    status: 'upcoming',
                                    finished: 0,
                                    totalMatches: 0,
                                    upcoming: 0,
                                }],
                            }),
                        };
                    }
                    if (path.includes('/api/draws')) {
                        return {
                            ok: true,
                            json: async () => ({ ok: true, data: { rounds: [], totalMatches: 0 } }),
                        };
                    }
                    return { ok: true, json: async () => ({ ok: true, data: [] }) };
                };
            },
        });
        await new Promise((resolve) => {
            if (dom.window.document.readyState === 'complete') resolve();
            else dom.window.addEventListener('load', resolve);
        });
        await flush();
        return calls;
    }

    it('requests tour=WTA for a WTA card and falls back to ATP for an invalid tour', async () => {
        const calls = await openCalendar();
        const { window } = dom;
        window.document.querySelector('.cal-tour-tab[data-tour="WTA"]').click();
        await flush();
        const card = window.document.querySelector('.cal-card');
        expect(card).toBeTruthy();
        expect(card.dataset.tour).toBe('WTA');
        card.click();
        await flush();
        const wtaDraw = calls.find((url) => url.includes('/api/draws'));
        expect(wtaDraw).toContain('tour=WTA');

        card.dataset.tour = 'MIXED';
        calls.length = 0;
        card.click();
        await flush();
        const fallback = calls.find((url) => url.includes('/api/draws'));
        expect(fallback).toContain('tour=ATP');
        expect(fallback).not.toContain('tour=MIXED');
        expect(fallback).not.toContain('tour=WTA');
    });
});
