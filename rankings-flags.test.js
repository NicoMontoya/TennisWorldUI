import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { displayCountry, normalizeStandingsPayload, presentStandings } from './shell/standings.js';

const src = readFileSync(new URL('./shared.js', import.meta.url), 'utf8');

const REQUIRED_FLAGS = {
    Algeria: '🇩🇿',
    Andorra: '🇦🇩',
    Armenia: '🇦🇲',
    Belarus: '🇧🇾',
    Bolivia: '🇧🇴',
    'Bosnia and Herzegovina': '🇧🇦',
    Burundi: '🇧🇮',
    'Costa Rica': '🇨🇷',
    "Cote d'Ivoire": '🇨🇮',
    Cyprus: '🇨🇾',
    'Dominican Republic': '🇩🇴',
    Ecuador: '🇪🇨',
    Egypt: '🇪🇬',
    'FYR Macedonia': '🇲🇰',
    'Hong Kong': '🇭🇰',
    Indonesia: '🇮🇩',
    Iran: '🇮🇷',
    Ireland: '🇮🇪',
    Jamaica: '🇯🇲',
    Jordan: '🇯🇴',
    Kenya: '🇰🇪',
    'Korea, Rep.': '🇰🇷',
    Lebanon: '🇱🇧',
    Liechtenstein: '🇱🇮',
    Luxembourg: '🇱🇺',
    Malaysia: '🇲🇾',
    Malta: '🇲🇹',
    Mexico: '🇲🇽',
    Moldova: '🇲🇩',
    Monaco: '🇲🇨',
    Montenegro: '🇲🇪',
    Morocco: '🇲🇦',
    'New Zealand': '🇳🇿',
    Pakistan: '🇵🇰',
    Paraguay: '🇵🇾',
    Peru: '🇵🇪',
    Philippines: '🇵🇭',
    Senegal: '🇸🇳',
    Syria: '🇸🇾',
    Turkey: '🇹🇷',
    Uruguay: '🇺🇾',
    Uzbekistan: '🇺🇿',
    Venezuela: '🇻🇪',
};

function loadFlags() {
    const flagsChunk = src.match(/const COUNTRY_FLAGS = \{[\s\S]*?\n\};/);
    const flagFn = src.match(/function flag\(country\) \{[\s\S]*?\n\}/);
    if (!flagsChunk || !flagFn) throw new Error('COUNTRY_FLAGS or flag() missing from shared.js');
    return new Function(`${flagsChunk[0]}\n${flagFn[0]}\nreturn { COUNTRY_FLAGS, flag };`)();
}

describe('rankings flags', () => {
    const { COUNTRY_FLAGS, flag } = loadFlags();

    it('includes every standings country flag from the rankings list', () => {
        Object.entries(REQUIRED_FLAGS).forEach(([country, emoji]) => {
            expect(COUNTRY_FLAGS[country]).toBe(emoji);
            expect(flag(country)).toBe(emoji);
        });
    });

    it('shows no flag when a country has no entry, including Chinese Taipei', () => {
        expect(COUNTRY_FLAGS['Chinese Taipei']).toBeUndefined();
        expect(flag('Chinese Taipei')).toBe('');
        expect(flag('Atlantis')).toBe('');
        expect(flag('')).toBe('');
        expect(flag(null)).toBe('');
        expect(src).not.toMatch(/COUNTRY_FLAGS\[country\] \|\| '🏳'/);
        expect(flag('Chinese Taipei')).not.toBe('🏳');
        expect(flag('Atlantis')).not.toBe('🏳');
    });

    it('changes only the three country labels and keeps the stored values', () => {
        expect(displayCountry('Korea, Rep.')).toBe('South Korea');
        expect(displayCountry('FYR Macedonia')).toBe('North Macedonia');
        expect(displayCountry("Cote d'Ivoire")).toBe("Côte d'Ivoire");
        expect(displayCountry('Germany')).toBe('Germany');
        expect(displayCountry('Chinese Taipei')).toBe('Chinese Taipei');

        const parsed = normalizeStandingsPayload({
            ok: true,
            data: [
                { rank: 1, playerKey: '1', name: 'A', country: 'Korea, Rep.', points: 10, rankingDate: '2026-12-21', tour: 'ATP' },
                { rank: 2, playerKey: '2', name: 'B', country: 'FYR Macedonia', points: 9, rankingDate: '2026-12-21', tour: 'ATP' },
                { rank: 3, playerKey: '3', name: 'C', country: "Cote d'Ivoire", points: 8, rankingDate: '2026-12-21', tour: 'ATP' },
                { rank: 4, playerKey: '4', name: 'D', country: 'Chinese Taipei', points: 7, rankingDate: '2026-12-21', tour: 'ATP' },
            ],
        }, 'ATP');
        expect(parsed.rows.map((row) => row.country)).toEqual([
            'Korea, Rep.',
            'FYR Macedonia',
            "Cote d'Ivoire",
            'Chinese Taipei',
        ]);
        const view = presentStandings({ status: 'ready', ...parsed }, { tour: 'ATP' });
        expect(view.rows.map((row) => row.country)).toEqual([
            'Korea, Rep.',
            'FYR Macedonia',
            "Cote d'Ivoire",
            'Chinese Taipei',
        ]);
        expect(view.rows.map((row) => row.countryLabel)).toEqual([
            'South Korea',
            'North Macedonia',
            "Côte d'Ivoire",
            'Chinese Taipei',
        ]);
        expect(flag(view.rows[0].country)).toBe('🇰🇷');
        expect(flag(view.rows[3].country)).toBe('');
    });
});
