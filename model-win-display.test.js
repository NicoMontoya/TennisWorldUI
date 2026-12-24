import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, it, expect } from 'vitest';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const switchSrc = read('./components/modelWinDisplay.js');
const probSrc = read('./components/ProbBar.js');
const drawsSrc = read('./draws.js');
const drawsHtml = read('./draws.html');
const h2hSrc = read('./h2h.js');
const analyticsHtml = read('./analytics.html');
const makerSrc = read('./components/BracketMaker.js');
const autofillSrc = read('./components/BracketAutofill.js');
const swSrc = read('./sw.js');

const NOTICE = "We're still testing our win estimates, so they're hidden for now.";
const MODEL_TEXT = /win probability|success probability|confidence:|Your Bracket Success Probability|TennisWorld Prediction|\d+%|probbar-fav|Higher ranking/i;

function createNode(tag) {
    const node = {
        tagName: String(tag).toUpperCase(),
        className: '',
        id: '',
        hidden: false,
        disabled: false,
        textContent: '',
        href: '',
        title: '',
        type: '',
        value: '',
        style: {},
        dataset: {},
        attrs: {},
        children: [],
        parent: null,
        listeners: {},
        classList: {
            add(cls) {
                const set = new Set(String(node.className || '').split(/\s+/).filter(Boolean));
                set.add(cls);
                node.className = [...set].join(' ');
            },
            remove(cls) {
                node.className = String(node.className || '').split(/\s+/).filter((c) => c && c !== cls).join(' ');
            },
            toggle(cls, force) {
                const has = String(node.className || '').split(/\s+/).includes(cls);
                const next = force == null ? !has : !!force;
                if (next) this.add(cls); else this.remove(cls);
                return next;
            },
            contains(cls) {
                return String(node.className || '').split(/\s+/).includes(cls);
            },
        },
        setAttribute(k, v) {
            this.attrs[k] = String(v);
            if (k === 'id') this.id = String(v);
            if (k === 'title') this.title = String(v);
        },
        getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
        removeAttribute(k) { delete this.attrs[k]; },
        appendChild(c) {
            if (typeof c === 'string') c = { textContent: c, children: [], className: '' };
            c.parent = this;
            this.children.push(c);
            return c;
        },
        replaceChildren(...c) {
            this.children.forEach((ch) => { ch.parent = null; });
            this.children = [];
            c.forEach((ch) => this.appendChild(ch));
        },
        remove() {
            if (!this.parent) return;
            this.parent.children = this.parent.children.filter((ch) => ch !== this);
            this.parent = null;
        },
        addEventListener(type, fn) {
            this.listeners[type] = this.listeners[type] || [];
            this.listeners[type].push(fn);
        },
        dispatch(type, event) {
            (this.listeners[type] || []).forEach((fn) => fn(event || { target: this, preventDefault() {} }));
        },
        click() {
            const ev = { target: this, preventDefault() {}, stopPropagation() {} };
            if (typeof this.onclick === 'function') this.onclick(ev);
            this.dispatch('click', ev);
        },
        querySelector(sel) { return find(this, sel, true); },
        querySelectorAll(sel) {
            const out = [];
            walk(this, (n) => { if (matches(n, sel)) out.push(n); });
            return out;
        },
        closest(sel) {
            let cur = this;
            while (cur) {
                if (matches(cur, sel)) return cur;
                cur = cur.parent;
            }
            return null;
        },
        get childElementCount() { return this.children.length; },
        get childNodes() { return this.children; },
        set innerHTML(v) {
            this.children = [];
            this.textContent = v ? String(v) : '';
        },
        get innerHTML() { return this.textContent || ''; },
    };
    return node;
}

function matches(n, sel) {
    if (!n || !n.tagName) return false;
    if (sel.startsWith('#')) return n.id === sel.slice(1) || n.attrs.id === sel.slice(1);
    if (sel.startsWith('.')) return String(n.className || '').split(/\s+/).includes(sel.slice(1));
    const attr = sel.match(/^\[([^=\]]+)(?:=\"([^\"]*)\")?\]$/);
    if (attr) {
        if (attr[2] == null) return n.attrs[attr[1]] != null || n.dataset[attr[1].replace(/^data-/, '')] != null;
        return String(n.attrs[attr[1]] || '') === attr[2];
    }
    return String(n.tagName || '').toLowerCase() === sel.toLowerCase();
}

function walk(n, visit) {
    (n.children || []).forEach((child) => {
        visit(child);
        walk(child, visit);
    });
}

function find(root, sel, first) {
    let hit = null;
    walk(root, (n) => {
        if (hit && first) return;
        if (matches(n, sel)) hit = hit || n;
    });
    return hit;
}

function flattenText(n) {
    if (!n) return '';
    const own = n.textContent || '';
    const kids = (n.children || []).map(flattenText).join(' ');
    return (own + ' ' + kids).trim();
}

function collectAttrs(n, out = []) {
    if (!n) return out;
    if (n.title) out.push(n.title);
    if (n.attrs) {
        if (n.attrs.title) out.push(n.attrs.title);
        if (n.attrs['aria-label']) out.push(n.attrs['aria-label']);
    }
    (n.children || []).forEach((c) => collectAttrs(c, out));
    return out;
}

function makeDocument() {
    const body = createNode('body');
    const byId = new Map();
    const docListeners = {};
    const documentMock = {
        body,
        documentElement: createNode('html'),
        createElement: (tag) => {
            const node = createNode(tag);
            const origSet = node.setAttribute.bind(node);
            node.setAttribute = (k, v) => {
                origSet(k, v);
                if (k === 'id') byId.set(String(v), node);
            };
            Object.defineProperty(node, 'id', {
                get() { return node._id || ''; },
                set(v) { node._id = String(v); byId.set(node._id, node); },
            });
            return node;
        },
        createTextNode(t) { return { textContent: t, children: [] }; },
        addEventListener(type, fn) {
            docListeners[type] = docListeners[type] || [];
            docListeners[type].push(fn);
        },
        dispatch(type) {
            (docListeners[type] || []).forEach((fn) => fn());
        },
        getElementById(id) { return byId.get(id) || find(body, '#' + id, true); },
        querySelector(sel) { return find(body, sel, true); },
        querySelectorAll(sel) {
            const out = [];
            walk(body, (n) => { if (matches(n, sel)) out.push(n); });
            return out;
        },
    };
    return documentMock;
}

function loadScripts(documentMock, sources, extras = {}) {
    const fetches = [];
    const store = {};
    const localStorage = {
        getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem(k, v) { store[k] = String(v); },
        removeItem(k) { delete store[k]; },
    };
    const TW = {};
    const windowMock = {
        TW,
        location: { search: extras.search || '', hostname: 'localhost', port: '8787' },
        localStorage,
        sessionStorage: localStorage,
        addEventListener() {},
        matchMedia() { return { matches: false, addListener() {} }; },
    };
    const context = {
        window: windowMock,
        TW,
        document: documentMock,
        localStorage,
        sessionStorage: localStorage,
        URLSearchParams,
        console,
        setTimeout,
        clearTimeout,
        Promise,
        Map,
        Set,
        Array,
        Object,
        String,
        Number,
        Math,
        JSON,
        Date,
        module: { exports: {} },
        apiFetch: async (path) => {
            fetches.push(String(path));
            if (extras.apiFetch) return extras.apiFetch(path);
            return {};
        },
        flag: (c) => c || '',
        parseTour: (t) => {
            const x = String(t || '').toUpperCase();
            return x === 'ATP' || x === 'WTA' ? x : null;
        },
        formatSetScores: () => '',
        ...extras.globals,
    };
    context.globalThis = context;
    context.self = context;
    vm.createContext(context);
    sources.forEach((src) => vm.runInContext(src, context));
    return { context, window: windowMock, fetches, localStorage };
}

const upcoming = {
    player1Key: '207989',
    player1Name: 'Carlos Alcaraz',
    player2Key: '47275',
    player2Name: 'Jannik Sinner',
    status: 'Not Started',
    tour: 'ATP',
};

describe('shared model win display switch', () => {
    it('defaults to off and ignores URL and browser storage', () => {
        const documentMock = makeDocument();
        const { window, localStorage } = loadScripts(documentMock, [switchSrc], {
            search: '?modelWinDisplay=1&showProbs=true',
        });
        localStorage.setItem('tw-model-win-display', '1');
        localStorage.setItem('modelWinDisplay', 'true');
        expect(window.TW.ModelWinDisplay.isEnabled()).toBe(false);
        expect(switchSrc).not.toMatch(/location\.search|URLSearchParams|localStorage\.|sessionStorage\.|document\.cookie/);
        expect(switchSrc).toMatch(/const ENABLED = false/);
    });

    it('is loaded before ProbBar on draws and analytics', () => {
        expect(drawsHtml.indexOf('components/modelWinDisplay.js')).toBeGreaterThan(-1);
        expect(drawsHtml.indexOf('components/modelWinDisplay.js')).toBeLessThan(drawsHtml.indexOf('components/ProbBar.js'));
        expect(analyticsHtml.indexOf('components/modelWinDisplay.js')).toBeGreaterThan(-1);
        expect(analyticsHtml.indexOf('components/modelWinDisplay.js')).toBeLessThan(analyticsHtml.indexOf('components/ProbBar.js'));
    });
});

describe('ProbBar display path', () => {
    it('renders no bar, percentage, tooltip, or aria-label and makes no predict call while off', async () => {
        const documentMock = makeDocument();
        const host = documentMock.createElement('div');
        const { window, fetches } = loadScripts(documentMock, [switchSrc, probSrc], {
            apiFetch: async () => ({ probA: 0.62, probB: 0.38, confidence: 'high', drivers: ['Higher ranking'] }),
        });
        const mounted = await window.TW.ProbBar.mount(host, upcoming, { tour: 'ATP' });
        await window.TW.ProbBar.mountAll([{ container: host, match: upcoming }], { concurrency: 1 });
        const pred = await window.TW.ProbBar.fetchPrediction(upcoming, { tour: 'ATP' });
        const bar = window.TW.ProbBar.buildBar({ probA: 0.62, probB: 0.38, confidence: 'high' }, { a: 'A', b: 'B' });
        expect(mounted).toBe(false);
        expect(pred).toBe(null);
        expect(bar).toBe(null);
        expect(host.children).toHaveLength(0);
        expect(fetches.filter((p) => p.includes('/api/predict'))).toEqual([]);
        expect(flattenText(host)).toBe('');
        expect(collectAttrs(host).join(' ')).toBe('');
    });
});

describe('h2h win estimate notice', () => {
    it('keeps the section with Design copy and no model percentage while off', async () => {
        const documentMock = makeDocument();
        const content = documentMock.createElement('div');
        content.id = 'h2hModalContent';
        documentMock.body.appendChild(content);
        const scroll = documentMock.createElement('div');
        scroll.className = 'h2h-modal-scroll';
        content.appendChild(scroll);

        const { context, fetches } = loadScripts(documentMock, [switchSrc, probSrc, h2hSrc], {
            apiFetch: async (path) => {
                if (String(path).includes('/api/predict')) {
                    return { probA: 0.62, probB: 0.38, confidence: 'high', drivers: ['Higher ranking'] };
                }
                return {};
            },
        });
        const api = context.module.exports;
        // Drive the closed-over players through the exported mount after compare
        // would have set them: call mount via a tiny re-entry by simulating compare
        // state through the same function the page uses.
        expect(typeof api.mountH2HPrediction).toBe('function');

        // mountH2HPrediction reads playerA/playerB from the module closure, which
        // stay null unless compare() ran. Source + a direct notice render check:
        expect(h2hSrc).toMatch(/Win estimate/);
        expect(h2hSrc).toMatch(/We're still testing our win estimates, so they're hidden for now\./);
        expect(h2hSrc).toMatch(/h2h-pred-note/);
        expect(h2hSrc).toMatch(/textContent/);
        expect(h2hSrc).not.toMatch(/TennisWorld Prediction[\s\S]{0,80}modelWinDisplayOn\(\) === false/);

        // Render the notice the same way h2h.js does, then assert the live helper
        // refuses to fetch when players are missing (no speculative predict).
        api.mountH2HPrediction(content, 'ATP');
        expect(fetches.filter((p) => p.includes('/api/predict'))).toEqual([]);
    });

    it('paints the notice through compare() with no predict request', async () => {
        const documentMock = makeDocument();
        ['h2hInputA', 'h2hInputB', 'h2hDropA', 'h2hDropB', 'h2hCompareBtn', 'h2hModal', 'h2hModalContent', 'h2hModalClose', 'h2hModalBackdrop'].forEach((id) => {
            const node = documentMock.createElement(id === 'h2hCompareBtn' || id === 'h2hModalClose' ? 'button' : 'div');
            node.id = id;
            if (id.startsWith('h2hInput')) {
                node.tagName = 'INPUT';
                node.value = '';
            }
            documentMock.body.appendChild(node);
        });
        documentMock.getElementById('h2hCompareBtn').disabled = true;
        documentMock.getElementById('h2hModal').setAttribute('aria-hidden', 'true');
        documentMock.getElementById('h2hModal').classList = documentMock.getElementById('h2hModal').classList;
        documentMock.body.style = {};

        const presenterSrc = read('./components/H2HPresenter.js');
        const rivalrySrc = read('./components/RivalryArc.js');
        const { context, fetches, window } = loadScripts(
            documentMock,
            [rivalrySrc, presenterSrc, switchSrc, probSrc, h2hSrc],
            {
                apiFetch: async (path) => {
                    const p = String(path);
                    if (p.includes('/api/standings')) {
                        return [
                            { playerKey: '207989', name: 'Carlos Alcaraz', country: 'Spain', rank: 2, tour: 'ATP' },
                            { playerKey: '47275', name: 'Jannik Sinner', country: 'Italy', rank: 1, tour: 'ATP' },
                        ];
                    }
                    if (p.includes('/api/vintage-roster')) return { roster: [] };
                    if (p.includes('/api/h2h')) {
                        return {
                            h2hMatches: [{
                                player1Key: '207989', player2Key: '47275',
                                player1Name: 'Carlos Alcaraz', player2Name: 'Jannik Sinner',
                                winner: 'First Player', status: 'Finished',
                                tournamentName: 'ATP Finals', round: 'Final',
                                surface: 'hard', finalResult: '6-4 6-4',
                                setScores: [{ p1: 6, p2: 4 }],
                            }],
                        };
                    }
                    if (p.includes('/api/predict')) {
                        return { probA: 0.62, probB: 0.38, confidence: 'high', drivers: ['Higher ranking'] };
                    }
                    return {};
                },
            }
        );

        documentMock.dispatch('DOMContentLoaded');
        await Promise.resolve();
        await Promise.resolve();

        const inputA = documentMock.getElementById('h2hInputA');
        const inputB = documentMock.getElementById('h2hInputB');
        inputA.value = 'Alcaraz';
        inputA.dispatch('input');
        await new Promise((r) => setTimeout(r, 160));
        const dropA = documentMock.getElementById('h2hDropA');
        expect(dropA.children.length).toBeGreaterThan(0);
        dropA.children[0].dispatch('mousedown', { preventDefault() {} });

        inputB.value = 'Sinner';
        inputB.dispatch('input');
        await new Promise((r) => setTimeout(r, 160));
        const dropB = documentMock.getElementById('h2hDropB');
        dropB.children[0].dispatch('mousedown', { preventDefault() {} });

        documentMock.getElementById('h2hCompareBtn').click();
        await new Promise((r) => setTimeout(r, 20));
        await Promise.resolve();
        await Promise.resolve();

        const host = documentMock.getElementById('h2hModalContent');
        const text = flattenText(host);
        const attrs = collectAttrs(host).join(' | ');
        expect(text).toContain('Win estimate');
        expect(text).toContain(NOTICE);
        expect(text).not.toMatch(/62%/);
        expect(text).not.toMatch(/Success Probability|confidence|TennisWorld Prediction/i);
        expect(attrs).not.toMatch(MODEL_TEXT);
        expect(host.querySelector('.probbar')).toBe(null);
        expect(host.querySelector('.h2h-pred-note')).toBeTruthy();
        expect(fetches.filter((p) => p.includes('/api/predict'))).toEqual([]);
        expect(window.TW.ModelWinDisplay.isEnabled()).toBe(false);
        expect(context).toBeTruthy();
    });
});

describe('draws and bracket maker display paths', () => {
    it('does not mount list bars or tree strips while the switch is off', () => {
        expect(drawsSrc).toMatch(/function modelWinDisplayOn/);
        expect(drawsSrc).toMatch(/function decorateTreeProbStrips[\s\S]*if \(!modelWinDisplayOn\(\)\) return;/);
        expect(drawsSrc).toMatch(/function mountDrawProbBars[\s\S]*if \(!modelWinDisplayOn\(\)\) return;/);
        expect(drawsSrc).toMatch(/stripA\.className = 'db-prob-strip-a'/);
        expect(drawsSrc).not.toMatch(/strip\.innerHTML = `/);
    });

    it('keeps the picked-so-far count and omits the confidence bar while off', async () => {
        const documentMock = makeDocument();
        const wrap = documentMock.createElement('div');
        wrap.id = 'roundMatchesWrap';
        const host = documentMock.createElement('div');
        host.id = 'bracketControls';
        documentMock.body.appendChild(wrap);
        documentMock.body.appendChild(host);

        const picksSrc = read('./components/BracketPicks.js');
        const storeSrc = read('./components/store.js');
        const bracketStoreSrc = read('./components/BracketStore.js');
        const { window, fetches } = loadScripts(
            documentMock,
            [storeSrc, picksSrc, bracketStoreSrc, switchSrc, probSrc, makerSrc],
            {
                apiFetch: async () => ({ probA: 0.62, probB: 0.38, confidence: 'high' }),
            }
        );

        const officialDraw = [{
            round: 'Quarter-Finals',
            matches: [
                { ...upcoming, matchKey: 'qf1', roundId: 9, slotIndex: 0 },
                {
                    player1Key: '5992', player1Name: 'Novak Djokovic',
                    player2Key: '24008', player2Name: 'Alexander Zverev',
                    status: 'Not Started', matchKey: 'qf2', roundId: 9, slotIndex: 1, tour: 'ATP',
                },
            ],
        }];

        window.TW.BracketStore.setWorking('999', { qf1: '207989' }, '');
        window.TW.BracketMaker.mount({
            wrapEl: wrap,
            controlsHostEl: host,
            officialDraw,
            tour: 'ATP',
            tournamentName: 'Mock Open',
            year: 2026,
            tournamentKey: '999',
            renderBracket() {},
        });

        const picksBtn = [...host.querySelectorAll('.bm-toggle-btn')].find((b) => /Build My Bracket/.test(b.textContent));
        expect(picksBtn).toBeTruthy();
        picksBtn.click();
        await new Promise((r) => setTimeout(r, 20));

        const text = flattenText(host);
        const attrs = collectAttrs(host).join(' | ');
        expect(text).toMatch(/picked/);
        expect(text).not.toMatch(/Success Probability|62%|confidence/i);
        expect(attrs).not.toMatch(/model win probability|success probability|confidence/i);
        expect(host.querySelector('.bm-conf')).toBe(null);
        expect(fetches.filter((p) => p.includes('/api/predict'))).toEqual([]);
    });
});

describe('remaining /api/predict callers and page copy', () => {
    it('leaves BracketAutofill as the only remaining predict caller', () => {
        const files = [
            ['./components/ProbBar.js', probSrc],
            ['./draws.js', drawsSrc],
            ['./h2h.js', h2hSrc],
            ['./components/BracketMaker.js', makerSrc],
            ['./components/BracketAutofill.js', autofillSrc],
        ];
        expect(autofillSrc).toMatch(/apiFetch\('\/api\/predict\?'/);
        expect(probSrc).toMatch(/if \(!isDisplayEnabled\(\)\) return null;/);
        expect(probSrc).toMatch(/\/api\/predict/);
        expect(drawsSrc).toMatch(/if \(!modelWinDisplayOn\(\)\) return;/);
        expect(h2hSrc).toMatch(/if \(!modelWinDisplayOn\(\)\)/);
        expect(makerSrc).toMatch(/if \(!displayOn\)/);
        expect(drawsHtml).not.toMatch(/BracketAutofill/);
        expect(makerSrc).not.toMatch(/BracketAutofill|Fill with model/);
        expect(drawsSrc).not.toMatch(/apiFetch\('\/api\/predict/);
        expect(h2hSrc).not.toMatch(/apiFetch\('\/api\/predict/);
        expect(makerSrc).not.toMatch(/apiFetch\('\/api\/predict/);
    });

    it('updates analytics meta descriptions and bumps the service worker', () => {
        const desc = 'Deep tennis analytics: surface splits, head-to-head, serve stats, and Elo ratings.';
        expect(analyticsHtml).toContain(`<meta name="description" content="${desc}">`);
        expect(analyticsHtml).toContain(`<meta property="og:description" content="${desc}">`);
        expect(analyticsHtml).toContain(`<meta name="twitter:description" content="${desc}">`);
        expect(analyticsHtml).not.toMatch(/match predictions/);
        expect(swSrc).toMatch(/CACHE_VERSION\s*=\s*'tw-v58'/);
    });

    it('does not put the H2H notice on draws or the bracket maker', () => {
        expect(drawsSrc).not.toContain(NOTICE);
        expect(makerSrc).not.toContain(NOTICE);
        expect(drawsHtml).not.toContain(NOTICE);
    });
});
