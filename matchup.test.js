import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { renderPicks } from './shell/account.js';
import { loadMatchup } from './shell/matchupClient.js';
import { fixtureResult } from './shell/matchupFixtures.js';
import {
    MATCHUP_COPY,
    displayScore,
    faceOffRows,
    formatSetScores,
    footerCopy,
    matchupPath,
    matchupRequestUrl,
    parseMatchupPath,
    presentError,
    presentLimited,
    presentLoading,
    presentMatchup,
    presentMissing,
    sortPair,
} from './shell/matchup.js';
import { renderMatchup } from './shell/matchupView.js';
import { applyNav, planClick } from './shell/navPlan.js';
import { presentPicks } from './shell/picks.js';
import { hrefFor, parseLocation } from './shell/router.js';
import { buildMatchRow } from './shell/matchRow.js';
import { buildView } from './shell/viewModel.js';
import { classify, ensureSample } from './scripts/sprint1-preview.mjs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const full = JSON.parse(read('./shell/fixtures/matchup/sinner-alcaraz.json'));
const few = JSON.parse(read('./shell/fixtures/matchup/two-meetings.json'));
const never = JSON.parse(read('./shell/fixtures/matchup/never-met.json'));
const quiet = JSON.parse(read('./shell/fixtures/matchup/no-stats.json'));

function createElement(tag) {
    const node = {
        tagName: String(tag).toUpperCase(),
        className: '',
        children: [],
        attrs: {},
        style: {},
        parent: null,
        appendChild(child) {
            child.parent = this;
            this.children.push(child);
            return child;
        },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; },
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name); },
        removeAttribute(name) { delete this.attrs[name]; },
        set textContent(value) {
            this.children = [{ tagName: '#text', textContent: value == null ? '' : String(value), children: [], className: '' }];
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
    globalThis.document = {
        createElement,
        createTextNode(value) {
            return { tagName: '#text', textContent: value == null ? '' : String(value), children: [], className: '' };
        },
        title: '',
        querySelector: () => null,
    };
    return host;
}

function walk(node, acc = []) {
    acc.push(node);
    (node.children || []).forEach((child) => walk(child, acc));
    return acc;
}

function show(payload, options) {
    const host = mount();
    const model = presentMatchup(payload, options);
    renderMatchup(host, model, globalThis.document);
    return { host, model, text: host.textContent };
}

describe('matchup path', () => {
    it('sorts the pair and keeps both orders on one path', () => {
        expect(matchupPath('47275', '33648', 'ATP')).toBe('/matchup/atp/33648-47275');
        expect(matchupPath('33648', '47275', 'WTA')).toBe('/matchup/wta/33648-47275');
        expect(matchupRequestUrl('47275', '33648', 'ATP')).toBe('/api/matchup?a=33648&b=47275&tour=ATP');
        expect(sortPair('33648', '33648')).toBeNull();
        expect(matchupPath('p-blake', 'p-avery', 'atp')).toBe('/matchup/atp/p%2Davery-p%2Dblake');
        const reversed = parseMatchupPath('/matchup/47275-33648');
        expect(reversed).toMatchObject({ a: '33648', b: '47275', swapped: true, invalid: false });
        expect(parseMatchupPath('/matchup/wta/47275-33648')).toMatchObject({
            a: '33648', b: '47275', swapped: true, invalid: false, tour: 'WTA',
        });
        expect(parseMatchupPath('/matchup/33648-33648').invalid).toBe(true);
        expect(parseMatchupPath('/matchup/%3Cscript%3Ealert(1)%3C%2Fscript%3E-33648').invalid).toBe(true);
        expect(parseLocation('/matchup/atp/47275-33648', '').view).toBe('matchup');
        expect(parseLocation('/matchup/atp/47275-33648', '').tour).toBe('ATP');
        expect(parseLocation('/matchup/47275-33648', '?surface=grass&span=12m')).toMatchObject({
            surface: 'grass',
            span: '12m',
        });
        const route = parseLocation('/matchup/atp/33648-47275', '?sample=1');
        expect(hrefFor(route, '/matchup/atp/33648-47275')).toBe('/matchup/atp/33648-47275?sample=1');
    });

    it('does not echo a bad link', () => {
        const missing = presentMissing();
        expect(missing.title).toBe('TennisWorld');
        expect(missing.message).toBe("We couldn't find this matchup.");
        expect(missing.message).not.toMatch(/script|47275|%3C/);
        const host = mount();
        renderMatchup(host, missing, globalThis.document);
        expect(host.textContent).toContain('Back to Today');
        expect(host.textContent).not.toMatch(/script|47275/);
    });
});

describe('matchup states', () => {
    it('renders the Sinner–Alcaraz face-off from the fixture', () => {
        const { model, text, host } = show(full, {
            a: '33648',
            b: '47275',
            flag: (country) => (country === 'Spain' ? '🇪🇸' : country === 'Italy' ? '🇮🇹' : ''),
        });
        expect(model.mode).toBe('h2h');
        expect(model.title).toBe('Carlos Alcaraz vs Jannik Sinner — TennisWorld');
        expect(model.title).not.toMatch(/33648|47275/);
        expect(text).toContain('7\u201310');
        expect(text).toContain('Last met: ATP Finals 2026 \u00b7 SF \u00b7 Sinner won 6\u20134 7\u20136');
        expect(text).toContain('Record through ATP Finals 2026');
        expect(text).not.toContain('Record as of');
        expect(text).not.toMatch(/Nov 18, 2026|November 18, 2026/);
        expect(text).toContain('ATP Finals \u00b7 Final \u00b7 2:00 PM CET');
        expect(text).toContain(footerCopy(15, '2026-05-25'));
        expect(text).toContain('in 15 matches');
        const rows = faceOffRows(full.stats['all:career'].a, full.stats['all:career'].b);
        expect(rows.find((row) => row.label === 'Total points won %')).toEqual({
            label: 'Total points won %', aText: '49%', bText: '51%', aHi: false, bHi: true,
        });
        expect(rows.find((row) => row.label === '1st serve points won %').bText).toBe('80%');
        expect(rows.find((row) => row.label === 'Break points converted')).toMatchObject({
            aText: '22/96 \u00b7 23%',
            bText: '29/90 \u00b7 32%',
            bHi: true,
        });
        rows.forEach((row) => expect(text).toContain(row.label));
        const higher = walk(host).filter((node) => String(node.className).includes('mu-hi'));
        expect(higher.map((node) => node.textContent)).toContain('51%');
        expect(higher.map((node) => node.textContent)).toContain('80%');
        const leaders = walk(host).filter((node) => node.className === 'mu-leader');
        expect(leaders.map((node) => node.textContent)).toEqual(['Jannik Sinner']);
        expect(text).toContain('No stats');
        expect(text.indexOf('ATP Finals')).toBeLessThan(text.indexOf('US Open'));
        const flagged = walk(host).some((node) => node.className === 'mu-flag' && node.textContent === '🇪🇸');
        expect(flagged).toBe(true);
        const villena = model.meetings.find((meeting) => meeting.event === 'Villena 2019');
        expect(villena).toMatchObject({
            date: '',
            surface: 'Clay',
            challenger: true,
            winner: 'Carlos Alcaraz',
        });
        expect(text).not.toContain('May 4, 2019');
        expect(model.recordText).toBe('7\u201310');
        expect(model.splits.find((split) => split.id === 'clay').text).toBe('Clay 3\u20131');
        expect(model.rows.find((row) => row.label === 'Total points won %')).toMatchObject({
            aText: '49%',
            bText: '51%',
        });
        const tag = walk(host).find((node) => node.className === 'mu-challenger');
        expect(tag.textContent).toBe('Challenger');
        const chip = tag.parent.children[tag.parent.children.indexOf(tag) - 1];
        expect(chip.className).toContain('mu-chip');
        expect(text).toContain(footerCopy(15, '2026-05-25'));
    });

    it('uses tour averages when fewer than 3 meetings have stats', () => {
        const { model, text } = show(few, { a: '21001', b: '21002' });
        expect(model.mode).toBe('tour');
        expect(text).toContain("Not enough meetings for head-to-head stats. Showing each player's tour average on all surfaces.");
        expect(text).toContain('48%');
        expect(text).toContain('in 86 matches');
        expect(text).toContain('in 140 matches');
        expect(text).toContain('Tour and Challenger averages from 86 matches (Musetti) and 140 (Auger-Aliassime) \u00b7 data through May 25, 2026');
        expect(text).not.toContain('in 2 matches');
    });

    it('says they have not played, then shows tour averages', () => {
        const { model, text } = show(never, { a: '31001', b: '31002' });
        expect(model.mode).toBe('never');
        expect(text).toContain("They haven't played each other on tour yet.");
        expect(text).toContain("Showing each player's tour average on all surfaces.");
        expect(text).toContain('49%');
        const converted = model.rows.find((row) => row.label === 'Break points converted');
        expect(converted.bText).toBe('\u2013');
        expect(text).toContain('\u2013');
    });

    it('keeps a Challenger meeting out of the tour record and the stats sample', () => {
        const { model, text, host } = show({
            players: [
                { id: '1', name: 'Ada Sample', rank: 40 },
                { id: '2', name: 'Bea Sample', rank: 41 },
            ],
            record: { a: 0, b: 0, bySurface: { hard: { a: 0, b: 0 }, clay: { a: 0, b: 0 } } },
            meetings: [1, 2, 3].map((day) => ({
                date: `2019-05-0${day}`,
                event: 'Villena',
                surface: 'clay',
                round: 'R16',
                score: '6–3 6–2',
                winnerId: '1',
                hasStats: true,
                level: 'challenger',
            })),
            stats: {},
            tourAvg: {
                'all:career': {
                    a: { n: 10, pointsWonPct: 50 },
                    b: { n: 10, pointsWonPct: 50 },
                },
            },
            statsThrough: '2026-05-25',
            recordAsOf: '2019-05-03',
            linked: true,
        }, { a: '1', b: '2' });
        expect(model.mode).toBe('nostats');
        expect(model.recordText).toBe('0\u20130');
        expect(model.rows).toEqual([]);
        expect(model.meetings).toHaveLength(3);
        expect(model.meetings.every((meeting) => meeting.challenger)).toBe(true);
        expect(walk(host).filter((node) => node.className === 'mu-challenger')).toHaveLength(3);
        expect(text).toContain('No serve stats for these matches yet.');
        expect(text).toContain('Challenger');
    });

    it('keeps the record and meetings when the matches have no serve stats', () => {
        const { model, text } = show(quiet, { a: '41001', b: '41002' });
        expect(model.mode).toBe('nostats');
        expect(text).toContain('No serve stats for these matches yet.');
        expect(text).toContain('1\u20133');
        expect(text).toContain('Washington');
        expect(text).toContain('No stats');
        expect(model.rows).toEqual([]);
        const carpet = model.meetings.find((meeting) => meeting.event.startsWith('Exhibition'));
        expect(carpet.surface).toBe('Hard');
    });

    it('labels meetings by event and year, and formats retirement, walkover, and tie-breaks', () => {
        const payload = {
            players: [
                { id: '47275', name: 'Jannik Sinner', rank: 2 },
                { id: '68074', name: 'Carlos Alcaraz', rank: 3 },
            ],
            record: { a: 1, b: 2, bySurface: { grass: { a: 1, b: 0 }, hard: { a: 0, b: 2 } } },
            lastMeeting: { date: '2026-04-05', event: 'Monte Carlo Masters', round: 'F', score: '7-6(5) 6-3', winnerId: '47275', dateKind: 'eventStart' },
            meetings: [
                { date: '2022-06-27', event: 'Wimbledon', surface: 'grass', round: 'R16', score: '6-1 6-4 6-7(8) 6-3', winnerId: '47275', hasStats: false, dateKind: 'eventStart' },
                { date: '2025-08-07', event: 'Cincinnati Masters', surface: 'hard', round: 'F', score: '5-0 RET', winnerId: '68074', hasStats: false },
                { date: '2024-05-01', event: 'Us Open', surface: 'hard', round: 'QF', score: 'W/O', winnerId: '68074', hasStats: false },
                { date: '2025-11-09', event: 'Tour Finals', surface: 'hard', round: 'F', score: '7-6(4) 7-5', winnerId: '47275', hasStats: false },
            ],
            stats: { 'career-all': { n: 0, a: { pointsWonPct: 0 }, b: { pointsWonPct: 0 } } },
            tourAvg: {},
            history: { stored: true },
            source: { matchLog: true },
            recordAsOf: '2026-04-05',
        };
        const forward = show(payload, { a: '47275', b: '68074' });
        const swapped = show(payload, { a: '68074', b: '47275' });
        for (const view of [forward, swapped]) {
            expect(view.text).toContain('Wimbledon 2022');
            expect(view.text).toContain('6\u20131 6\u20134 6\u20137(8) 6\u20133');
            expect(view.text).not.toContain('6\u20137(7)');
            expect(view.text).toContain('5\u20130 Ret.');
            expect(view.text).not.toContain('RET');
            expect(view.text).toContain('Walkover');
            expect(view.text).not.toContain('W/O');
            expect(view.text).toContain('US Open 2024');
            expect(view.text).not.toContain('Us Open');
            expect(view.text).toContain('ATP Finals 2025');
            expect(view.text).not.toContain('Tour Finals');
            expect(view.text).toContain('Record through Monte Carlo Masters 2026');
            expect(view.text).not.toMatch(/Jun 27, 2022|Aug 7, 2025/);
            expect(view.text).toContain('No serve stats for these matches yet.');
            expect(view.model.rows).toEqual([]);
            expect(view.text).not.toContain('0%');
            expect(walk(view.host).some((node) => node.className === 'mu-table')).toBe(false);
            expect(view.text).toContain('Match history adapted from Jeff Sackmann / Tennis Abstract, CC BY-NC-SA 4.0.');
            const link = walk(view.host).find((node) => node.className === 'mu-credit-link');
            expect(link.getAttribute('href')).toBe('https://creativecommons.org/licenses/by-nc-sa/4.0/');
            expect(link.textContent).toBe('CC BY-NC-SA 4.0');
        }
        expect(formatSetScores([{ p1: 6, p2: 7, tiebreak: { p1: 7, p2: 8 } }])).toBe('6\u20137(8)');
        expect(formatSetScores([{ p1: 7, p2: 6, tiebreak: { p1: 7, p2: 8 } }])).toBe('7\u20136(8)');
        expect(displayScore('5-0 RET')).toBe('5\u20130 Ret.');
        expect(displayScore('W/O')).toBe('Walkover');
    });

    it('does not present missing stored history as a confirmed 0-0', () => {
        const { model, text } = show({
            players: [
                { id: '100', name: 'Listed One', rank: 5 },
                { id: '200', name: 'Listed Two', rank: 8 },
            ],
            record: { a: 0, b: 0, bySurface: {} },
            meetings: [],
            stats: {},
            history: { stored: false },
        }, { a: '100', b: '200' });
        expect(model.mode).toBe('nohistory');
        expect(text).toContain('No stored match history for this pair.');
        expect(text).not.toContain('0\u20130');
        expect(text).not.toContain("They haven't played each other on tour yet.");
        expect(model.recordText).toBe('');
    });

    it('still renders a live-API 0-0 that does not say history is missing', () => {
        const { model, text } = show({
            players: [
                { id: '47275', name: 'Jannik Sinner', rank: 2 },
                { id: '68074', name: 'Carlos Alcaraz', rank: 3 },
            ],
            record: { a: 0, b: 0, bySurface: {} },
            meetings: [],
            stats: { 'career-all': { n: 0, a: {}, b: {} } },
            tourAvg: { includesChallenger: true },
        }, { a: '47275', b: '68074' });
        expect(model.mode).toBe('never');
        expect(text).toContain('0\u20130');
    });

    it('reads live API stat keys and keeps an upstream event name as text', () => {
        const payload = {
            players: [
                { id: '1', name: 'Ada', rank: 1 },
                { id: '2', name: 'Bea', rank: 2 },
            ],
            record: { a: 3, b: 0, bySurface: { hard: { a: 3, b: 0 } } },
            lastMeeting: { date: '2026-01-02', event: '<img src=x onerror=alert(1)>', round: 'F', score: '6-4 6-4', winnerId: '1' },
            meetings: [1, 2, 3].map((n) => ({
                date: '2026-01-02',
                event: '<img src=x onerror=alert(1)>',
                surface: 'hard',
                round: 'F',
                score: '6-4 6-4',
                winnerId: '1',
                hasStats: true,
            })),
            stats: {
                'career-all': {
                    n: 3,
                    a: { pointsWonPct: 55 },
                    b: { pointsWonPct: 45 },
                },
            },
            statsThrough: '2026-01-02',
        };
        const { model, text, host } = show(payload, { a: '1', b: '2' });
        expect(model.mode).toBe('h2h');
        expect(text).toContain('55%');
        expect(text).toContain('<img src=x onerror=alert(1)> 2026');
        expect(walk(host).some((node) => node.tagName === 'IMG')).toBe(false);
    });

    it('treats an unlinked listed player as met with no stats', () => {
        const { model, text } = show({ ...full, linked: false, stats: {}, tourAvg: {} }, { a: '33648', b: '47275' });
        expect(model.mode).toBe('nostats');
        expect(text).toContain('No serve stats for these matches yet.');
        expect(text).toContain('7\u201310');
        expect(text).toContain('Rome');
        expect(model.title).not.toMatch(/33648/);
    });

    it('offers show all surfaces when the filter is empty', () => {
        const { model, text, host } = show(full, { a: '33648', b: '47275', surface: 'grass', span: '12m' });
        expect(model.mode).toBe('empty');
        expect(text).toContain('No meetings on grass in this period.');
        expect(text).toContain('Show all surfaces');
        expect(model.showAllSurfaces).toBe(true);
        const reset = walk(host).find((node) => node.getAttribute && node.getAttribute('data-action') === 'matchup-reset');
        expect(reset.textContent).toBe('Show all surfaces');
        expect(text).toContain('7\u201310');
    });

    it('uses the exact loading, error, and rate-limit copy', () => {
        const loading = mount();
        renderMatchup(loading, presentLoading(), globalThis.document);
        expect(walk(loading).filter((node) => String(node.className).includes('mu-skel-row'))).toHaveLength(6);
        expect(loading.textContent).not.toMatch(/spinner|Loading/i);
        expect(loading.getAttribute('aria-busy')).toBe('true');

        const error = mount();
        renderMatchup(error, presentError(), globalThis.document);
        expect(error.textContent).toContain("Couldn't load this matchup. Try again.");
        expect(walk(error).some((node) => node.textContent === 'Retry' && node.tagName === 'BUTTON')).toBe(true);

        const limited = mount();
        renderMatchup(limited, presentLimited(12), globalThis.document);
        expect(limited.textContent).toContain('Too many requests. Try again in 12s.');
        expect(presentLimited('').message).toBe('Too many requests. Try again in 60s.');
    });

    it('pluralizes the stats footer the same way as in N matches', () => {
        expect(footerCopy(1, '2026-05-25')).toBe('Serve stats from 1 match \u00b7 data through May 25, 2026');
        expect(footerCopy(15, '2026-05-25')).toBe('Serve stats from 15 matches \u00b7 data through May 25, 2026');
        expect(footerCopy(1, '')).toBe('Serve stats from 1 match');
        const { host, text } = show({
            players: [
                { id: '1', name: 'Ada Sample', rank: 40 },
                { id: '2', name: 'Bea Sample', rank: 41 },
            ],
            record: { a: 1, b: 0, bySurface: { hard: { a: 1, b: 0 } } },
            meetings: [{
                date: '2026-01-02', event: 'Auckland', surface: 'hard', round: 'R32',
                score: '6–4 6–3', winnerId: '1', hasStats: true,
            }],
            stats: { 'all:career': { n: 1, a: { n: 1 }, b: { n: 1 } } },
            tourAvg: {
                'all:career': {
                    a: { n: 1, pointsWonPct: 51 },
                    b: { n: 4, pointsWonPct: 49 },
                },
            },
            statsThrough: '2026-05-25',
            recordAsOf: '2026-01-02',
            linked: true,
        }, { a: '1', b: '2' });
        expect(text).toContain('in 1 match');
        expect(text).toContain('in 4 matches');
        const foot = walk(host).find((node) => node.className === 'mu-foot');
        expect(foot.textContent).toBe('Tour averages from 1 match (Sample) and 4 (Sample) \u00b7 data through May 25, 2026');
        const named = show({
            players: [
                { id: '21001', name: 'Lorenzo Musetti', rank: 18 },
                { id: '21002', name: 'Felix Auger-Aliassime', rank: 14 },
            ],
            record: { a: 1, b: 1, bySurface: { hard: { a: 0, b: 1 }, clay: { a: 1, b: 0 } } },
            meetings: [{
                date: '2026-04-02', event: 'Monte Carlo', surface: 'clay', round: 'R16',
                score: '6–4 3–6 6–3', winnerId: '21001', hasStats: true,
            }],
            stats: { 'all:career': { n: 1, a: { n: 1 }, b: { n: 1 } } },
            tourAvg: {
                'all:career': {
                    a: { n: 12, pointsWonPct: 48 },
                    b: { n: 9, pointsWonPct: 51 },
                },
            },
            statsThrough: '2026-05-25',
            recordAsOf: '2026-04-02',
            linked: true,
        }, { a: '21001', b: '21002' });
        const namedFoot = walk(named.host).find((node) => node.className === 'mu-foot');
        expect(namedFoot.textContent).toBe('Tour averages from 12 matches (Musetti) and 9 (Auger-Aliassime) \u00b7 data through May 25, 2026');
        const withChallenger = show({
            players: [
                { id: '21001', name: 'Lorenzo Musetti', rank: 18 },
                { id: '21002', name: 'Felix Auger-Aliassime', rank: 14 },
            ],
            record: { a: 1, b: 1, bySurface: { hard: { a: 0, b: 1 }, clay: { a: 1, b: 0 } } },
            meetings: [{
                date: '2026-04-02', event: 'Monte Carlo', surface: 'clay', round: 'R16',
                score: '6–4 3–6 6–3', winnerId: '21001', hasStats: true,
            }],
            stats: { 'all:career': { n: 1, a: { n: 1 }, b: { n: 1 } } },
            tourAvg: {
                includesChallenger: true,
                'all:career': {
                    a: { n: 12, pointsWonPct: 48 },
                    b: { n: 9, pointsWonPct: 51 },
                },
            },
            statsThrough: '2026-05-25',
            recordAsOf: '2026-04-02',
            linked: true,
        }, { a: '21001', b: '21002' });
        const challengerFoot = walk(withChallenger.host).find((node) => node.className === 'mu-foot');
        expect(challengerFoot.textContent).toBe('Tour and Challenger averages from 12 matches (Musetti) and 9 (Auger-Aliassime) \u00b7 data through May 25, 2026');
    });
});

function servicePointsWon(side) {
    return (side.firstServeInPct * side.firstServeWonPct
        + (100 - side.firstServeInPct) * side.secondServeWonPct) / 100;
}

function assertRivalryIdentities(block) {
    const { a, b } = block;
    expect(a.returnGamesWonPct).toBe(100 - b.serviceGamesHeldPct);
    expect(b.returnGamesWonPct).toBe(100 - a.serviceGamesHeldPct);
    expect(a.returnPointsWonPct).toBe(100 - servicePointsWon(b));
    expect(b.returnPointsWonPct).toBe(100 - servicePointsWon(a));
    expect(a.breakPointsWon).toBe(b.breakPointsSaveFaced - b.breakPointsSaved);
    expect(a.breakPointChances).toBe(b.breakPointsSaveFaced);
    expect(b.breakPointsWon).toBe(a.breakPointsSaveFaced - a.breakPointsSaved);
    expect(b.breakPointChances).toBe(a.breakPointsSaveFaced);
    expect(a.breakPointsFaced).toBeUndefined();
    expect(b.breakPointsFaced).toBeUndefined();
    const aWon = a.svpt * servicePointsWon(a) / 100 + b.svpt * a.returnPointsWonPct / 100;
    const share = (aWon / (a.svpt + b.svpt)) * 100;
    expect(a.pointsWonPct).toBe(Math.round(share));
    expect(b.pointsWonPct).toBe(100 - a.pointsWonPct);
    expect(a.pointsWonPct + b.pointsWonPct).toBe(100);
}

describe('fixture serve and return identities', () => {
    it('keeps head-to-head return stats as the complement of the other serve', () => {
        const files = readdirSync(new URL('./shell/fixtures/matchup/', import.meta.url))
            .filter((name) => name.endsWith('.json'));
        expect(files.length).toBeGreaterThan(0);
        let checked = 0;
        files.forEach((name) => {
            const payload = JSON.parse(read(`./shell/fixtures/matchup/${name}`));
            const raw = read(`./shell/fixtures/matchup/${name}`);
            expect(raw).not.toMatch(/breakPointsFaced/);
            Object.values(payload.stats || {}).forEach((block) => {
                if (!block || !block.a || !block.b || block.a.serviceGamesHeldPct == null) return;
                assertRivalryIdentities(block);
                checked += 1;
            });
        });
        expect(checked).toBeGreaterThan(0);
        assertRivalryIdentities(full.stats['all:career']);
        expect(full.stats['all:career'].a.pointsWonPct).toBe(49);
        expect(full.stats['all:career'].b.pointsWonPct).toBe(51);
    });
});

describe('matchup client never calls upstream', () => {
    function responder(status, body, headers) {
        return {
            ok: status >= 200 && status < 300,
            status,
            headers: { get: (name) => (headers && headers[name]) || null },
            json: async () => body,
        };
    }

    it('requests only /api/matchup on a hit and on a miss', async () => {
        const calls = [];
        const fetch = async (url) => {
            calls.push(String(url));
            if (/rapid|playerPast|api-tennis|tennis-api/i.test(String(url))) {
                throw new Error(`upstream ${url}`);
            }
            if (calls.length === 1) return responder(200, { ok: true, data: full });
            return responder(404, { ok: false, error: full.players[0].id });
        };
        const hit = await loadMatchup('47275', '33648', { fetch });
        expect(hit.ok).toBe(true);
        expect(hit.data.players[0].name).toBe('Carlos Alcaraz');
        const miss = await loadMatchup('33648', '47275', { fetch });
        expect(miss.missing).toBe(true);
        expect(miss.data).toBeUndefined();
        expect(calls).toEqual([
            '/api/matchup?a=33648&b=47275',
            '/api/matchup?a=33648&b=47275',
        ]);
        const limited = await loadMatchup('1', '2', {
            fetch: async () => responder(429, { error: '1' }, { 'Retry-After': '9' }),
        });
        expect(limited.retryAfter).toBe(9);
        expect(presentLimited(limited.retryAfter).message).toBe('Too many requests. Try again in 9s.');
    });

    it('keeps upstream hosts and innerHTML out of the matchup modules', () => {
        const files = [
            './shell/matchup.js',
            './shell/matchupView.js',
            './shell/matchupClient.js',
            './shell/matchupFixtures.js',
            './shell/sprint1.js',
        ];
        files.forEach((file) => {
            const src = read(file);
            expect(src).not.toMatch(/rapidapi|playerPastMatches|api-tennis|tennis-api/i);
            expect(src).not.toMatch(/\.innerHTML|insertAdjacentHTML|document\.write/);
        });
        expect(read('./shell/matchup.js')).toMatch(/Carpet counts as hard/);
        expect(read('./shell/matchupClient.js')).toMatch(/\/api\/matchup/);
        expect(read('./sw.js')).toMatch(/\/api\/matchup is public/);
        expect(read('./sw.js')).not.toMatch(/pathname === '\/api\/matchup'/);
        const shell = read('./shell/sprint1.js');
        expect(shell).not.toMatch(/^import .*matchupFixtures/m);
        expect(shell).toMatch(/gateOpen\(\)\s*\?\s*import\('\.\/matchupFixtures\.js'\)/);
        expect(shell).toMatch(/:\s*loadMatchup\(route\.pair\.a, route\.pair\.b, null, route\.pair\.tour \|\| route\.tour\)/);
        ['shell/matchup.js', 'shell/matchupView.js', 'shell/matchupClient.js', 'scores.js', 'sw.js'].forEach((file) => {
            const src = read(`./${file}`);
            expect(src).not.toMatch(/matchupFixtures|sinner-alcaraz|Wimbledon/);
        });
        expect(read('./sw.js')).not.toMatch(/fixtures\/matchup/);
        expect(read('./sw.js')).toMatch(/pathname\.startsWith\('\/shell\/'\)/);
        const css = read('./shell/sprint1.css');
        expect(css.match(/\.mu-stats\s*\{([^}]*)\}/)[1]).not.toMatch(/overflow|max-height/);
        expect(css).toMatch(/\.mu-foot/);
    });

    it('does not put fixture matchup JSON in the service worker cache', async () => {
        const listeners = {};
        const opened = [];
        const self = {
            location: { origin: 'https://tennisworld.dev' },
            addEventListener(type, fn) { listeners[type] = fn; },
            skipWaiting() { return Promise.resolve(); },
            clients: { claim() { return Promise.resolve(); } },
        };
        const caches = {
            open(name) {
                opened.push(name);
                return Promise.resolve({
                    put() { return Promise.resolve(); },
                    match() { return Promise.resolve(undefined); },
                });
            },
            keys() { return Promise.resolve([]); },
            delete() { return Promise.resolve(true); },
        };
        vm.runInContext(read('./sw.js'), vm.createContext({
            self,
            caches,
            fetch: () => Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })),
            URL,
            Response,
            console,
        }));
        let fixtureHandled;
        listeners.fetch({
            request: {
                url: 'https://tennisworld.dev/shell/fixtures/matchup/sinner-alcaraz.json',
                method: 'GET',
                mode: 'same-origin',
            },
            respondWith(promise) { fixtureHandled = promise; },
        });
        expect(fixtureHandled).toBeUndefined();
        expect(opened).toEqual([]);

        let apiHandled;
        listeners.fetch({
            request: {
                url: 'https://tennisworld.dev/api/matchup?a=33648&b=47275',
                method: 'GET',
                mode: 'same-origin',
            },
            respondWith(promise) { apiHandled = promise; },
        });
        await apiHandled;
        expect(opened).toEqual(['tw-v65-api']);
    });
});

describe('entry points', () => {
    it('opens a Today card, including the live score, on the matchup', () => {
        const data = {
            mode: 'ready',
            players: [
                { id: '33648', name: 'Carlos Alcaraz', rank: 2, country: 'Spain' },
                { id: '47275', name: 'Jannik Sinner', rank: 1, country: 'Italy' },
            ],
            tournaments: [{
                id: 't-finals', tour: 'ATP', name: 'ATP Finals', tier: 'ATP', tierClass: 'tour',
                surface: 'hard', startDate: '2026-11-14', endDate: '2026-11-22',
            }],
            matches: [{
                id: 'live', tournamentId: 't-finals', roundId: 11, roundName: 'Semifinal',
                player1Id: '47275', player2Id: '33648', startsAtUtc: '2026-11-15T17:00:00.000Z',
                isLive: true, setScores: ['6-4', '3-2'],
            }],
            meetings: [],
            now: Date.parse('2026-11-15T18:00:00.000Z'),
        };
        const view = buildView({
            data,
            route: parseLocation('/today', ''),
            now: data.now,
            timeZone: 'UTC',
            viewer: { signedIn: false, displayName: '', follows: [] },
        });
        const row = view.today.groups[0].rows[0];
        expect(row.href).toBe('/matchup/atp/33648-47275');
        expect(row.nav).toBe('view');
        const doc = {
            createElement,
            createTextNode(text) {
                return { tagName: '#text', textContent: String(text), children: [], className: '' };
            },
        };
        const node = buildMatchRow(doc, row);
        const link = walk(node).find((item) => String(item.className).includes('s1-match-open'));
        expect(link.attrs.href).toBe('/matchup/atp/33648-47275');
        expect(link.attrs['data-nav']).toBe('view');
        const score = walk(link).find((item) => String(item.className).includes('s1-match-detail') || String(item.className).includes('s1-chip'));
        expect(score).toBeTruthy();
        expect(link.textContent).toMatch(/6-4 3-2|Live/);
    });

    it('keeps Head-to-head outside the pick buttons', () => {
        const view = presentPicks({
            phase: 'ready',
            open: [{
                matchKey: 'm1',
                tournamentName: 'ATP Finals',
                round: 'SF',
                startsAtUtc: '2026-11-21T19:30:00.000Z',
                locksAtUtc: '2026-11-21T19:30:00.000Z',
                lockKind: 'start',
                player1Key: '47275',
                player1Name: 'Jannik Sinner',
                player2Key: '33648',
                player2Name: 'Carlos Alcaraz',
                tour: 'ATP',
                pick: '47275',
                savedPick: '47275',
                locked: false,
                generation: 1,
            }],
            mine: [],
            board: [],
            errors: {},
        }, { segment: 'open', now: Date.parse('2026-11-20T12:00:00.000Z'), timeZone: 'UTC' });
        const host = mount();
        renderPicks(host, { status: 'member', ...view });
        const link = walk(host).find((node) => node.textContent === MATCHUP_COPY.h2hLink);
        expect(link.tagName).toBe('A');
        expect(link.getAttribute('data-nav')).toBe('view');
        expect(link.getAttribute('data-action')).toBeNull();
        expect(link.attrs.href).toBe('/matchup/atp/33648-47275');
        const insideButton = walk(host).some((node) => node.tagName === 'BUTTON' && walk(node).includes(link));
        expect(insideButton).toBe(false);
        const picked = walk(host).find((node) => node.getAttribute && node.getAttribute('data-player-key') === '47275');
        expect(picked.getAttribute('aria-pressed')).toBe('true');
        expect(picked.tagName).toBe('BUTTON');
    });

    it('restores the list scroll when Back leaves the matchup', () => {
        let scroll = 0;
        const stack = [];
        let index = -1;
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
        const today = parseLocation('/today', '');
        api.pushState({ tw: true, scrollY: 640, navDepth: 0 }, '/today');
        scroll = 640;
        const plan = planClick(today, {
            kind: 'view',
            route: { ...today, view: 'matchup', pair: { a: '33648', b: '47275' } },
        });
        applyNav(api, { ...plan, href: '/matchup/33648-47275' });
        expect(scroll).toBe(0);
        expect(stack[index].href).toBe('/matchup/33648-47275');
        applyNav(api, planClick(plan.route, { kind: 'back' }));
        expect(scroll).toBe(640);
        expect(stack[index].href).toBe('/today');
    });

    it('serves the matchup preview from fixtures and still blocks /api', () => {
        expect(classify('/matchup/33648-47275')).toBe('shell');
        expect(classify('/matchup/atp/33648-47275')).toBe('shell');
        expect(ensureSample('/matchup/33648-47275')).toBe('/matchup/33648-47275?sample=1');
        expect(ensureSample('/matchup/wta/33648-47275')).toBe('/matchup/wta/33648-47275?sample=1');
        expect(classify('/api/matchup')).toBe('block-api');
        expect(fixtureResult({ pair: { a: '33648', b: '47275' }, mu: '' }).data.statsThrough).toBe('2026-05-25');
        expect(fixtureResult({ pair: { a: '33648', b: '47275' }, mu: 'error' }).ok).toBe(false);
        expect(fixtureResult({ pair: { a: '9', b: '8' } }).missing).toBe(true);
        const scores = read('./scores.js');
        expect(scores).toMatch(/function matchupCardPath/);
        expect(scores).toMatch(/closest\('\.smc\[data-p1\]\[data-p2\]'\)/);
        expect(scores).toMatch(/stopPropagation/);
        expect(scores).not.toMatch(/smc-sets[\s\S]{0,40}stopPropagation/);
        expect(read('./styles.css')).toMatch(/\.smc\[data-p1\]/);
        expect(read('./styles.css')).toMatch(/\.smc \{[^}]*min-height:\s*44px/);
    });
});
