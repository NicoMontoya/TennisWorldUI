import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it } from 'vitest';

const drawsHtml = readFileSync('draws.html', 'utf8');
const scripts = ['shared.js', 'scoreAge.js', 'live.js', 'components/DrawBracket.js', 'drawOrder.js', 'draws.js'];

function pageHtml() {
    const bare = drawsHtml.replace(/<script[\s\S]*?<\/script>/g, '');
    const tags = scripts.map((file) => `<script>${readFileSync(file, 'utf8')}</script>`).join('\n');
    return bare.replace('</body>', tags + '\n</body>');
}

describe('draws row HTML', () => {
    let dom;

    afterEach(() => {
        if (dom) dom.window.close();
    });

    it('shows feed tags and quotes as plain text and creates no extra elements', async () => {
        const draw = {
            tournamentKey: 'ta',
            name: 'ATP Open',
            rounds: [{
                round: 'Round Robin',
                matches: [{
                    matchKey: 'rr1',
                    round: 'Round Robin',
                    roundId: 1,
                    player1Key: 'p1"><img src=x>',
                    player2Key: 'p2',
                    player1Name: 'Ada <b>Ace</b>',
                    player2Name: 'Bea "Bee"',
                    player1Seed: '<i>1</i>',
                    player2Seed: 2,
                    status: 'Finished',
                    winner: 'player1',
                    setScores: ['6-4 <img src=x>', '3-2'],
                }],
            }],
        };
        dom = new JSDOM(pageHtml(), {
            url: 'http://localhost/draws.html?tournamentKey=ta&season=2026&name=ATP%20Open&tour=ATP',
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
                    const data = path.includes('/api/draws') ? draw : [];
                    return {
                        ok: true,
                        status: 200,
                        headers: { get: () => null },
                        json: async () => ({ ok: true, data }),
                    };
                };
            },
        });
        const window = dom.window;
        for (let i = 0; i < 30; i += 1) {
            if (window.document.querySelector('.draw-row-flat')) break;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        const wrap = window.document.getElementById('roundMatchesWrap');
        const text = wrap.textContent;
        expect(text).toContain('Ada <b>Ace</b>');
        expect(text).toContain('Bea "Bee"');
        expect(text).toContain('<i>1</i>');
        expect(text).toContain('6-4 <img src=x>');
        expect(wrap.querySelector('b')).toBeNull();
        expect(wrap.querySelector('i')).toBeNull();
        expect(wrap.querySelector('img')).toBeNull();
        const named = wrap.querySelector('[data-name]');
        expect(named.getAttribute('data-name')).toContain('Ada <b>Ace</b>');
        const quoted = [...wrap.querySelectorAll('[data-name]')].find((node) => node.getAttribute('data-name').includes('Bee'));
        expect(quoted.getAttribute('data-name')).toBe('Bea "Bee"');
    });
});
