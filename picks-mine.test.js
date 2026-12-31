import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderPicks, restoreMineChipFocus } from './shell/account.js';
import {
    deriveMineState,
    mineBucketCounts,
    presentPicks,
    readMinePayload,
    readMineSummary,
} from './shell/picks.js';
import { hrefFor, parseLocation } from './shell/router.js';

const NOW = Date.parse('2026-11-20T12:00:00.000Z');

function createElement(tag) {
    const node = {
        tagName: String(tag).toUpperCase(),
        className: '',
        children: [],
        attrs: {},
        dataset: {},
        disabled: false,
        type: '',
        appendChild(child) {
            this.children.push(child);
            return child;
        },
        setAttribute(name, value) {
            this.attrs[name] = String(value);
            if (name.startsWith('data-')) {
                const key = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
                this.dataset[key] = String(value);
            }
        },
        getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; },
        addEventListener() {},
        set textContent(value) {
            this.children = [{ tagName: '#text', textContent: value == null ? '' : String(value), children: [] }];
        },
        get textContent() {
            return this.children.map((child) => child.textContent || '').join('');
        },
        set innerHTML(_value) { throw new Error('innerHTML'); },
        focus() { this.focused = true; },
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

function mineRow(extra = {}) {
    return {
        matchKey: extra.matchKey || 'm1',
        tournamentName: extra.tournamentName || 'Brisbane',
        round: extra.round || 'R32',
        status: extra.status || 'Not Started',
        result: extra.result || 'pending',
        voidReason: extra.voidReason || null,
        pickedPlayerKey: extra.pickedPlayerKey || 'alcaraz',
        pickedPlayerName: extra.pickedPlayerName || 'Carlos Alcaraz',
        player1Key: 'alcaraz',
        player1Name: 'Carlos Alcaraz',
        player2Key: 'sinner',
        player2Name: 'Jannik Sinner',
        counts: extra.counts,
        lockedAt: extra.lockedAt == null ? null : extra.lockedAt,
        state: extra.state || '',
        ...extra,
    };
}

function openMatch(matchKey) {
    return {
        matchKey,
        tournamentName: 'Brisbane',
        tour: 'ATP',
        round: 'R32',
        startsAtUtc: '2026-11-21T19:30:00.000Z',
        locksAtUtc: '2026-11-21T19:30:00.000Z',
        lockKind: 'start',
        player1Key: 'alcaraz',
        player1Name: 'Carlos Alcaraz',
        player2Key: 'sinner',
        player2Name: 'Jannik Sinner',
        pick: 'alcaraz',
        savedPick: 'alcaraz',
        locked: false,
        generation: 0,
    };
}

function present(mine, extra = {}) {
    return presentPicks({
        phase: 'ready',
        open: extra.open || [],
        mine,
        board: [],
        errors: {},
        mineSummary: extra.mineSummary || null,
        countingPaused: extra.countingPaused === true,
    }, { segment: 'mine', mineFilter: extra.mineFilter || '', now: NOW, timeZone: 'UTC' });
}

function sumCounts(counts) {
    return counts.open + counts.locked + counts.settled + counts.void;
}

describe('My picks positions strip', () => {
    it('adds chip counts up for 0 picks, one pick in each state, and 40 picks', () => {
        const empty = present([]);
        expect(empty.mine.counts).toEqual({ open: 0, locked: 0, settled: 0, void: 0 });
        expect(sumCounts(empty.mine.counts)).toBe(0);
        expect(empty.mine.chips.map((chip) => chip.label)).toEqual(['0 open', '0 locked', '0 settled']);

        const oneEach = [
            mineRow({ matchKey: 'open-1', result: 'pending' }),
            mineRow({ matchKey: 'locked-1', result: 'pending', lockedAt: 1 }),
            mineRow({ matchKey: 'won-1', result: 'correct', counts: true }),
            mineRow({ matchKey: 'void-1', result: 'void', voidReason: 'walkover' }),
        ];
        const one = present(oneEach, { open: [openMatch('open-1')] });
        expect(one.mine.counts).toEqual({ open: 1, locked: 1, settled: 1, void: 1 });
        expect(sumCounts(one.mine.counts)).toBe(oneEach.length);
        expect(one.mine.chips.map((chip) => chip.id)).toEqual(['open', 'locked', 'settled', 'void']);

        const forty = [];
        for (let i = 0; i < 40; i += 1) {
            const kind = i % 4;
            forty.push(mineRow({
                matchKey: `p-${i}`,
                result: kind === 0 ? 'pending' : kind === 1 ? 'pending' : kind === 2 ? 'correct' : 'void',
                lockedAt: kind === 1 ? 9 : null,
                voidReason: kind === 3 ? 'cancelled' : null,
                counts: kind === 2 ? true : undefined,
            }));
        }
        const many = present(forty, { open: forty.filter((_, i) => i % 4 === 0).map((row) => openMatch(row.matchKey)) });
        expect(sumCounts(many.mine.counts)).toBe(40);
        expect(many.mine.counts).toEqual({ open: 10, locked: 10, settled: 10, void: 10 });
        expect(many.mine.chips.some((chip) => /%|price|point/i.test(chip.label))).toBe(false);
    });

    it('prefers a server summary and row state when those fields are present', () => {
        const rows = readMinePayload({
            picks: [mineRow({ matchKey: 's1', result: 'pending', state: 'paused' })],
            summary: { open: 4, locked: 2, settled: 11, void: 0 },
        });
        expect(rows[0].state).toBe('paused');
        expect(readMineSummary({ summary: { open: 4, locked: 2, settled: 11, void: 0 } })).toEqual({
            open: 4, locked: 2, settled: 11, void: 0,
        });
        const view = present(rows, {
            open: [openMatch('s1')],
            mineSummary: { open: 4, locked: 2, settled: 11, void: 0 },
        });
        expect(view.mine.counts).toEqual({ open: 4, locked: 2, settled: 11, void: 0 });
        expect(view.mine.rows[0].state).toBe('paused');
        expect(view.mine.rows[0].bucket).toBe('open');
        expect(deriveMineState(rows[0], new Set())).toBe('paused');
        expect(mineBucketCounts(rows, { open: 4, locked: 2, settled: 11, void: 0 }, new Set()).open).toBe(4);
    });

    it('keeps the mine filter in the URL and clears it when the selected chip is tapped again', () => {
        const filtered = parseLocation('/picks', '?tab=mine&f=open');
        expect(filtered.board).toBe('mine');
        expect(filtered.mineFilter).toBe('open');
        expect(hrefFor(filtered, '/picks')).toBe('/picks?tab=mine&f=open');
        const cleared = { ...filtered, mineFilter: '' };
        expect(hrefFor(cleared, '/picks')).toBe('/picks?tab=mine');
        const reloaded = parseLocation('/picks', '?tab=mine&f=open');
        expect(reloaded.mineFilter).toBe('open');
        const view = present([
            mineRow({ matchKey: 'open-1' }),
            mineRow({ matchKey: 'locked-1', lockedAt: 1 }),
        ], { open: [openMatch('open-1')], mineFilter: 'open' });
        expect(view.mine.rows.map((row) => row.matchKey)).toEqual(['open-1']);
        expect(view.mine.chips.find((chip) => chip.id === 'open').pressed).toBe(true);
        const host = mount();
        renderPicks(host, { status: 'member', ...view });
        const openChip = walk(host).find((node) => node.dataset && node.dataset.mineFilter === 'open');
        expect(openChip.getAttribute('aria-pressed')).toBe('true');
        expect(host.textContent).toContain('Will Carlos Alcaraz beat Jannik Sinner?');
        expect(host.textContent).toContain('You picked Carlos Alcaraz · Brisbane · R32');
        expect(host.textContent).toContain('Change');
        expect(host.textContent).not.toMatch(/\d+%/);
    });

    it('shows the void chip only when the void count is above 0', () => {
        const none = present([mineRow({ matchKey: 'won-1', result: 'correct', counts: true })]);
        expect(none.mine.chips.map((chip) => chip.id)).toEqual(['open', 'locked', 'settled']);
        const host = mount();
        renderPicks(host, { status: 'member', ...none });
        expect(host.textContent).not.toContain(' void');
        const some = present([mineRow({ matchKey: 'void-1', result: 'void', voidReason: null })]);
        expect(some.mine.chips.map((chip) => chip.id)).toContain('void');
        const voidHost = mount();
        renderPicks(voidHost, { status: 'member', ...some });
        expect(voidHost.textContent).toContain('1 void');
    });

    it('restores chip focus after a re-render and uses border-control on unselected chips', () => {
        const view = present([mineRow({ matchKey: 'open-1' })], {
            open: [openMatch('open-1')],
            mineFilter: 'open',
        });
        const host = mount();
        renderPicks(host, { status: 'member', ...view });
        const buttons = walk(host).filter((node) => node.tagName === 'BUTTON');
        host.querySelectorAll = (selector) => (selector === 'button' ? buttons : []);
        const restored = restoreMineChipFocus(host, 'open');
        expect(restored.dataset.mineFilter).toBe('open');
        expect(restored.focused).toBe(true);
        const css = readFileSync(new URL('./shell/sprint1.css', import.meta.url), 'utf8');
        const tokens = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
        expect(tokens).toMatch(/--border-control:\s*#8a8a84/);
        expect(tokens).toMatch(/--border-control:\s*#6e7681/);
        expect(tokens).toMatch(/--border-strong:\s*#c4c4be/);
        expect(css).toMatch(/\.s1-mine-chip\s*\{[^}]*border:\s*1px solid var\(--border-control\)/);
        expect(css).toMatch(/\.s1-pick-side\s*\{[^}]*border:\s*1px solid var\(--border-control\)/);
        expect(css).toMatch(/\.s1-pick-card\.is-locked \.s1-pick-side:not\(\.is-picked\)\s*\{[^}]*border-color:\s*var\(--border-control\)/);
        expect(css).toMatch(/\.s1-pick-side\.is-picked\s*\{[^}]*border-color:\s*var\(--accent\)/);
        const sprint = readFileSync(new URL('./shell/sprint1.js', import.meta.url), 'utf8');
        expect(sprint).toMatch(/restoreMineChipFocus/);
        expect(sprint).toMatch(/data-action', 'mine-retry'|mine-retry/);
        expect(sprint).toMatch(/loadMine\(/);
    });

    it('shows the per-filter empty copy', () => {
        const none = present([]);
        const noneHost = mount();
        renderPicks(noneHost, { status: 'member', ...none });
        expect(noneHost.textContent).toContain("You haven't made any picks yet.");
        expect(noneHost.textContent).toContain('See open matches');

        const openEmpty = present([mineRow({ matchKey: 'locked-1', lockedAt: 1 })], { mineFilter: 'open' });
        expect(openEmpty.mine.empty).toBe('No open picks. See open matches');
        const lockedEmpty = present([mineRow({ matchKey: 'open-1' })], {
            open: [openMatch('open-1')],
            mineFilter: 'locked',
        });
        expect(lockedEmpty.mine.empty).toBe('Nothing locked right now.');
        const settledEmpty = present([mineRow({ matchKey: 'open-1' })], {
            open: [openMatch('open-1')],
            mineFilter: 'settled',
        });
        expect(settledEmpty.mine.empty).toBe('No results yet. Picks settle after the match finishes.');
    });
});
