import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderPicks, restorePickFocus } from './shell/account.js';
import {
    CONFIDENCE_MAX,
    CONFIDENCE_MIN,
    PICKS_CONFIDENCE_ENABLED,
    PICKS_COPY,
    cardEventLine,
    clampConfidence,
    confidenceView,
    emptyOpenCopy,
    nextPickEvent,
    presentPicks,
    questionTitle,
    readOpenPayload,
    reducePicks,
} from './shell/picks.js';
import { pickRequestBody, savePick } from './shell/picksClient.js';

const NOW = Date.parse('2026-11-20T12:00:00.000Z');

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
        round: 'Semifinal',
        startsAtUtc: '2026-11-21T19:30:00.000Z',
        locksAtUtc: '2026-11-21T19:30:00.000Z',
        lockKind: 'start',
        player1Key: 'alcaraz',
        player1Name: 'Carlos Alcaraz',
        player2Key: 'sinner',
        player2Name: 'Jannik Sinner',
        pick: null,
        savedPick: null,
        locked: false,
        generation: 0,
        price: null,
        confidence: null,
        savedConfidence: null,
        ...extra,
    };
}

function ready(open, extra = {}) {
    return { phase: 'ready', open, mine: [], board: [], errors: {}, ...extra };
}

function render(state, extra = {}) {
    const view = presentPicks(state, { segment: 'open', now: NOW, timeZone: 'UTC', ...extra });
    const host = mount();
    renderPicks(host, { status: 'member', ...view });
    return { view, host };
}

function cardOf(host) {
    return walk(host).find((node) => node.getAttribute && node.getAttribute('data-match-key') === 'm1' && node.tagName === 'ARTICLE');
}

describe('Kalshi-style yes/no pick card', () => {
    it('builds the question title from display names', () => {
        expect(questionTitle('Carlos Alcaraz', 'Jannik Sinner')).toBe('Will Carlos Alcaraz beat Jannik Sinner?');
        expect(questionTitle('Alcaraz', 'Sinner')).toBe('Will Alcaraz beat Sinner?');
        const { host, view } = render(ready([openMatch()]));
        expect(view.groups[0].matches[0].question).toBe('Will Carlos Alcaraz beat Jannik Sinner?');
        expect(host.textContent).toContain('Will Carlos Alcaraz beat Jannik Sinner?');
        expect(cardEventLine(openMatch(), 'UTC', NOW)).toBe('Nitto ATP Finals · Semifinal · Tomorrow, 7:30 PM');
        expect(host.textContent).toContain('Nitto ATP Finals · Semifinal · Tomorrow, 7:30 PM');
    });

    it('maps Yes to playerA and No to playerB', () => {
        const { host } = render(ready([openMatch()]));
        const yes = walk(host).find((node) => node.getAttribute && node.getAttribute('data-side') === 'yes');
        const no = walk(host).find((node) => node.getAttribute && node.getAttribute('data-side') === 'no');
        expect(yes.textContent).toBe('Yes');
        expect(no.textContent).toBe('No');
        expect(yes.getAttribute('data-player-key')).toBe('alcaraz');
        expect(no.getAttribute('data-player-key')).toBe('sinner');
        expect(host.textContent).toContain('Jannik Sinner wins');

        const yesTap = reducePicks(ready([openMatch()]), { type: 'tap', matchKey: 'm1', playerKey: yes.getAttribute('data-player-key') });
        expect(yesTap.request.playerKey).toBe('alcaraz');
        const noTap = reducePicks(ready([openMatch()]), { type: 'tap', matchKey: 'm1', playerKey: no.getAttribute('data-player-key') });
        expect(noTap.request.playerKey).toBe('sinner');
    });

    it('keeps the chosen side filled and the other neutral after a pick', () => {
        const pickedYes = render(ready([openMatch({ pick: 'alcaraz', savedPick: 'alcaraz' })]));
        const yes = walk(pickedYes.host).find((node) => node.getAttribute && node.getAttribute('data-side') === 'yes');
        const no = walk(pickedYes.host).find((node) => node.getAttribute && node.getAttribute('data-side') === 'no');
        expect(yes.className).toContain('is-picked');
        expect(no.className).toContain('is-neutral');
        expect(no.className).not.toContain('is-picked');
        expect(yes.getAttribute('aria-pressed')).toBe('true');
        expect(no.getAttribute('aria-pressed')).toBe('false');

        const pickedNo = render(ready([openMatch({ pick: 'sinner', savedPick: 'sinner' })]));
        const yesAfter = walk(pickedNo.host).find((node) => node.getAttribute && node.getAttribute('data-side') === 'yes');
        const noAfter = walk(pickedNo.host).find((node) => node.getAttribute && node.getAttribute('data-side') === 'no');
        expect(noAfter.className).toContain('is-picked');
        expect(yesAfter.className).toContain('is-neutral');
        expect(yesAfter.className).not.toContain('is-tinted');
    });

    it('shows the free pick line on every open unlocked card', () => {
        const { host } = render(ready([openMatch()]));
        const line = walk(host).find((node) => node.className === 's1-pick-free');
        expect(line).toBeTruthy();
        expect(line.textContent).toBe('Free pick · 1 point if you\'re right');
        expect(line.children[0].tagName).toBe('#text');
        expect(host.textContent).toContain('Free pick · 1 point if you\'re right');
        expect(host.textContent).not.toContain('Model price coming soon');
        const locked = render(ready([openMatch({ locked: true })]));
        expect(walk(locked.host).some((node) => node.className === 's1-pick-free')).toBe(false);
        expect(locked.host.textContent).not.toContain('Free pick · 1 point if you\'re right');
    });

    it('hides confidence while the API ignores it, and never sends confidence', async () => {
        expect(PICKS_CONFIDENCE_ENABLED).toBe(false);
        const blank = render(ready([openMatch()]));
        expect(blank.host.textContent).not.toContain('How sure are you?');
        expect(blank.host.textContent).not.toContain('Optional');
        const picked = render(ready([openMatch({ pick: 'alcaraz', savedPick: 'alcaraz', confidence: 70 })]));
        expect(picked.host.textContent).not.toContain('How sure are you?');
        expect(picked.host.textContent).not.toContain('70% sure');
        expect(picked.host.textContent).not.toContain('You said');
        expect(walk(picked.host).some((node) => String(node.className).includes('s1-pick-confidence'))).toBe(false);
        expect(confidenceView(openMatch({ pick: 'alcaraz' }))).toBeNull();

        expect(clampConfidence(49)).toBe(CONFIDENCE_MIN);
        expect(clampConfidence(50)).toBe(50);
        expect(clampConfidence(91)).toBe(91);
        expect(clampConfidence(99)).toBe(99);
        expect(clampConfidence(100)).toBe(CONFIDENCE_MAX);
        expect(CONFIDENCE_MAX).toBe(99);
        const forced = confidenceView(openMatch({ pick: 'alcaraz', confidence: 91 }), { force: true });
        expect(forced.kind).toBe('set');
        expect(forced.value).toBe(91);
        expect(forced.text).toBe('91% sure Carlos Alcaraz wins');

        expect(Object.keys(pickRequestBody('m1', 'alcaraz', 'ATP')).sort()).toEqual(['matchKey', 'playerKey', 'tour']);
        const calls = [];
        await savePick('m1', 'alcaraz', 'ATP', {
            fetch: async (_url, opts) => {
                calls.push(JSON.parse(opts.body));
                return new Response(JSON.stringify({ ok: true, data: { matchKey: 'm1', pickedPlayerKey: 'alcaraz' } }), { status: 200 });
            },
        });
        expect(calls[0]).toEqual({ matchKey: 'm1', playerKey: 'alcaraz', tour: 'ATP' });
        expect(calls[0].confidence).toBeUndefined();
        expect(readFileSync(new URL('./shell/picksClient.js', import.meta.url), 'utf8')).not.toMatch(/confidence/);
    });

    it('freezes a locked card with no active buttons', () => {
        const { host } = render(ready([openMatch({ pick: 'alcaraz', savedPick: 'alcaraz', locked: true })]));
        const buttons = walk(host).filter((node) => node.tagName === 'BUTTON' && node.getAttribute('data-action') === 'pick');
        expect(buttons).toHaveLength(2);
        buttons.forEach((button) => {
            expect(button.disabled).toBe(true);
            expect(button.getAttribute('aria-disabled')).toBe('true');
        });
        const tap = reducePicks(ready([openMatch({ locked: true, pick: 'alcaraz', savedPick: 'alcaraz' })]), {
            type: 'tap',
            matchKey: 'm1',
            playerKey: 'sinner',
        });
        expect(tap.request).toBeNull();
        expect(tap.state.open[0].pick).toBe('alcaraz');
    });

    it('renders no model percentage, price text, or empty price slot', () => {
        const { host } = render(ready([openMatch()]));
        const card = cardOf(host);
        expect(card.textContent).not.toMatch(/\d+%/);
        expect(card.textContent).not.toMatch(/price|odds|probability|favorite|coming soon/i);
        expect(walk(card).some((node) => /price|prob|odds/i.test(String(node.className)))).toBe(false);
        expect(walk(card).some((node) => node.getAttribute && node.getAttribute('data-price-slot'))).toBe(false);
        const emptyKids = (card.children || []).filter((child) => child.tagName !== '#text' && !child.textContent && !(child.children || []).length);
        expect(emptyKids).toEqual([]);

        const priced = readOpenPayload({
            matches: [{ ...openMatch(), price: 62 }],
        });
        expect(priced[0].price).toBe(62);
        const pricedView = render(ready(priced));
        const pricedCard = cardOf(pricedView.host);
        expect(pricedCard.textContent).not.toMatch(/62|price|coming soon/i);
        expect(walk(pricedCard).some((node) => /price/i.test(String(node.className)))).toBe(false);
    });

    it('uses the next event empty line only when that data is already on the client', () => {
        expect(emptyOpenCopy(null)).toBe(PICKS_COPY.emptyOpen);
        expect(nextPickEvent([], NOW, 'UTC')).toBeNull();
        const next = nextPickEvent([
            { name: 'Preview Hard Open', startDate: '2026-11-24', tierClass: 'tour' },
        ], NOW, 'UTC');
        expect(next).toEqual({ event: 'Preview Hard Open', day: 'Tue, Nov 24' });
        const withNext = presentPicks(ready([]), {
            segment: 'open',
            now: NOW,
            timeZone: 'UTC',
            nextEvent: next,
        });
        expect(withNext.emptyOpen).toBe('No matches open for picks right now. Next: Preview Hard Open starts Tue, Nov 24.');
        const without = presentPicks(ready([]), { segment: 'open', now: NOW, timeZone: 'UTC' });
        expect(without.emptyOpen).toBe(PICKS_COPY.emptyOpen);
    });

    it('shows the existing load error with a Retry button', () => {
        const host = mount();
        renderPicks(host, {
            status: 'member',
            segment: 'open',
            loadError: "Couldn't reach TennisWorld. Try again.",
        });
        expect(host.textContent).toContain("Couldn't reach TennisWorld. Try again.");
        const retry = walk(host).find((node) => node.tagName === 'BUTTON' && node.textContent === 'Retry');
        expect(retry).toBeTruthy();
        expect(retry.getAttribute('data-action')).toBe('picks-retry');
    });

    it('restores focus to the same Yes/No button after a re-render', () => {
        const view = presentPicks(ready([openMatch({ pick: 'alcaraz', savedPick: 'alcaraz' })]), {
            segment: 'open',
            now: NOW,
            timeZone: 'UTC',
        });
        const first = mount();
        renderPicks(first, { status: 'member', ...view });
        const again = mount();
        renderPicks(again, { status: 'member', ...view });
        const buttons = walk(again).filter((node) => node.tagName === 'BUTTON' && node.getAttribute('data-side'));
        buttons.forEach((button) => {
            button.dataset = {
                matchKey: button.getAttribute('data-match-key'),
                side: button.getAttribute('data-side'),
            };
            button.focus = function focus() { this.focused = true; };
        });
        again.querySelectorAll = (selector) => (selector === 'button' ? buttons : []);
        const restored = restorePickFocus(again, 'm1', 'yes');
        expect(restored).toBe(buttons.find((button) => button.dataset.side === 'yes'));
        expect(restored.focused).toBe(true);
        expect(buttons.find((button) => button.dataset.side === 'no').focused).toBeUndefined();
        const accountSrc = readFileSync(new URL('./shell/account.js', import.meta.url), 'utf8');
        expect(accountSrc).toMatch(/data\.matchKey === key && data\.side === which/);
        expect(accountSrc).not.toMatch(/querySelector\([^)]*matchKey/);
        expect(readFileSync(new URL('./shell/sprint1.js', import.meta.url), 'utf8')).toMatch(/restorePickFocus/);
        expect(readFileSync(new URL('./shell/sprint1.js', import.meta.url), 'utf8')).toMatch(/pendingPickFocus = \{/);
    });

    it('does not fade a locked card with opacity', () => {
        const css = readFileSync(new URL('./shell/sprint1.css', import.meta.url), 'utf8');
        expect(css).not.toMatch(/\.s1-pick-card\.is-locked\s*\{[^}]*opacity/);
        expect(css).toMatch(/\.s1-pick-card\.is-locked \.s1-pick-side:not\(\.is-picked\)\s*\{[^}]*border-style:\s*dashed/);
        expect(css).toMatch(/\.s1-pick-side\.is-picked\s*\{[^}]*background:\s*var\(--accent-strong\)/);
        const tokens = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
        expect(tokens).toMatch(/--accent-strong:\s*#c0392b/);
        expect(tokens).toMatch(/--accent-strong:\s*#c93a31/);
        expect(tokens).toMatch(/--accent:\s*#c0392b/);
        expect(tokens).toMatch(/--accent:\s*#f85149/);
        const { host } = render(ready([openMatch({ locked: true, pick: 'alcaraz', savedPick: 'alcaraz' })]));
        const card = cardOf(host);
        expect(card.className).toContain('is-locked');
        const picked = walk(card).find((node) => node.getAttribute && node.getAttribute('data-side') === 'yes');
        const unpicked = walk(card).find((node) => node.getAttribute && node.getAttribute('data-side') === 'no');
        expect(unpicked.className).not.toContain('is-picked');
        expect(picked.className).toContain('is-picked');
    });
});
