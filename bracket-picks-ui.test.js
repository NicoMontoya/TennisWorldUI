import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const drawsSrc = readFileSync(new URL('./draws.js', import.meta.url), 'utf8');
const makerSrc = readFileSync(new URL('./components/BracketMaker.js', import.meta.url), 'utf8');
const panelSrc = readFileSync(new URL('./player-panel.js', import.meta.url), 'utf8');
const stylesSrc = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

function fnBody(src, name) {
    const start = src.indexOf(`function ${name}(`);
    if (start < 0) throw new Error(`${name} not found`);
    let i = src.indexOf('{', start);
    let depth = 0;
    for (; i < src.length; i += 1) {
        if (src[i] === '{') depth += 1;
        else if (src[i] === '}') {
            depth -= 1;
            if (depth === 0) return src.slice(start, i + 1);
        }
    }
    throw new Error(`${name} unclosed`);
}

describe('Build My Bracket layout chrome', () => {
    it('highlights Bracket in picks mode even when the official layout is list', () => {
        const chrome = fnBody(drawsSrc, 'syncDrawOrderChrome');
        expect(drawsSrc).toMatch(/function picksModeShowsBracket\(/);
        expect(chrome).toMatch(/picksModeShowsBracket\(\) \? 'bracket' : currentDrawLayout/);
        expect(chrome).toMatch(/layoutOnScreen === 'bracket'/);
        expect(chrome).toMatch(/layoutOnScreen === 'list'/);
        expect(chrome).toMatch(/aria-pressed/);
        expect(fnBody(drawsSrc, 'renderBracketView')).toMatch(/syncDrawOrderChrome\(\)/);
        expect(fnBody(drawsSrc, 'setDrawLayout')).toMatch(/setMode\('official'\)/);
        expect(drawsSrc).toMatch(/let currentDrawLayout = 'bracket'/);
        expect(makerSrc).toMatch(/getMode: function \(\) \{ return mode; \}/);
    });
});

describe('Build My Bracket pick taps', () => {
    it('picks from a tap or keyboard activation anywhere on a pickable row, including the name', () => {
        expect(makerSrc).not.toMatch(/if \(ev\.target\.closest\('\[data-open-player\]'\)\) return/);
        expect(makerSrc).toMatch(/row\.onclick = function \(ev\) \{\s*ev\.preventDefault\(\);\s*ev\.stopPropagation\(\);\s*makePick\(key, sideKey\);/);
        expect(makerSrc).toMatch(/row\.onkeydown = function \(ev\)/);
        expect(makerSrc).toMatch(/tabindex', '0'/);
        expect(makerSrc).toMatch(/if \(!pickable \|\| !bp\.isRealKey\(sideKey\)\) return;/);
        expect(panelSrc).toMatch(/e\.target\.closest\('\[data-open-player\]'\)/);
        expect(panelSrc).toMatch(/document\.addEventListener\('click'/);
    });
});

describe('H2H muted heading and dates', () => {
    it('paints the win-estimate heading and match dates with the muted token and no fade', () => {
        const title = stylesSrc.match(/\.h2h-pred-title\s*\{([^}]*)\}/);
        const date = [...stylesSrc.matchAll(/\.h2h-match-date\s*\{([^}]*)\}/g)].map((hit) => hit[1]);
        expect(title[1]).toMatch(/color:\s*var\(--text-muted\)/);
        expect(title[1]).toMatch(/opacity:\s*1/);
        expect(title[1]).not.toMatch(/opacity:\s*0\./);
        expect(date.length).toBeGreaterThan(0);
        date.forEach((block) => {
            expect(block).toMatch(/--text-muted/);
            expect(block).not.toMatch(/opacity:\s*0\./);
        });
        expect(stylesSrc).toMatch(/--text-muted:\s+#666670/);
        expect(stylesSrc).toMatch(/--text-muted:\s+#848d97/);
    });
});
