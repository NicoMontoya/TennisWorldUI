import { describe, expect, it } from 'vitest';
import {
    formatMatchWhen,
    formatTbaLabel,
    presentMatch,
    resolveMatchStatus,
} from './shell/derive.js';
import { readFileSync } from 'node:fs';

const PHOENIX = 'America/Phoenix';
const NEW_YORK = 'America/New_York';
const MELBOURNE = 'Australia/Melbourne';

// Noon UTC on 1 Jan 2026 is still 1 Jan in Phoenix, New York, and Melbourne.
const NOW = Date.parse('2026-01-01T12:00:00.000Z');

// 02:00 UTC on 2 Jan is still 1 Jan in Phoenix and New York, and 2 Jan in Melbourne.
const CROSS = '2026-01-02T02:00:00.000Z';

const scoresSrc = readFileSync(new URL('./scores.js', import.meta.url), 'utf8');

function extractFn(src, name) {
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

function loadScoresWhen() {
    const names = [
        'scoreAgeApi', 'matchDisplay',
        'matchPhase', 'isFinishedStatus', 'isDelayedStatus', 'isLiveOrInProgressMatch',
        'scoresTimeZone', 'scoresNow', 'localDateISOScores', 'addCalendarDaysScores',
        'formatDayLabelScores', 'formatClockScores', 'dateOnlyDay', 'matchInstantMs',
        'matchHasClock', 'matchCalendarDayScores', 'formatMatchWhen', 'scoreHasResult',
        'dataSaysWalkover', 'statusText', 'syncScoresTzNote',
    ];
    const body = [
        "const SCORES_TZ_NOTE = 'Match times shown in your time zone.';",
        'let livescoreFetchedAt = null;',
        ...names.map((name) => extractFn(scoresSrc, name)),
    ].join('\n');
    return new Function(`${body}; return { formatMatchWhen, statusText, syncScoresTzNote };`)();
}

describe('match day and time in the visitor zone', () => {
    it('labels Today, Tomorrow, and a later weekday in Phoenix, New York, and Melbourne', () => {
        expect(formatMatchWhen({ startsAtUtc: '2026-01-01T21:30:00.000Z' }, PHOENIX, NOW)).toBe('Today, 2:30 PM');
        expect(formatMatchWhen({ startsAtUtc: '2026-01-01T21:30:00.000Z' }, NEW_YORK, NOW)).toBe('Today, 4:30 PM');
        expect(formatMatchWhen({ startsAtUtc: '2026-01-01T02:00:00.000Z' }, MELBOURNE, NOW)).toBe('Today, 1:00 PM');

        expect(formatMatchWhen({ startsAtUtc: '2026-01-02T18:00:00.000Z' }, PHOENIX, NOW)).toBe('Tomorrow, 11:00 AM');
        expect(formatMatchWhen({ startsAtUtc: '2026-01-02T16:00:00.000Z' }, NEW_YORK, NOW)).toBe('Tomorrow, 11:00 AM');
        expect(formatMatchWhen({ startsAtUtc: '2026-01-02T00:00:00.000Z' }, MELBOURNE, NOW)).toBe('Tomorrow, 11:00 AM');

        expect(formatMatchWhen({ startsAtUtc: '2026-01-04T16:00:00.000Z' }, PHOENIX, NOW)).toBe('Sun, Jan 4, 9:00 AM');
        expect(formatMatchWhen({ startsAtUtc: '2026-01-04T14:00:00.000Z' }, NEW_YORK, NOW)).toBe('Sun, Jan 4, 9:00 AM');
        expect(formatMatchWhen({ startsAtUtc: '2026-01-03T22:00:00.000Z' }, MELBOURNE, NOW)).toBe('Sun, Jan 4, 9:00 AM');
    });

    it('shows a match as today in one zone and tomorrow in another', () => {
        expect(formatMatchWhen({ startsAtUtc: CROSS }, PHOENIX, NOW)).toBe('Today, 7:00 PM');
        expect(formatMatchWhen({ startsAtUtc: CROSS }, NEW_YORK, NOW)).toBe('Today, 9:00 PM');
        expect(formatMatchWhen({ startsAtUtc: CROSS }, MELBOURNE, NOW)).toBe('Tomorrow, 1:00 PM');
        expect(presentMatch({ startsAtUtc: CROSS, status: 'Not Started' }, PHOENIX, NOW).timeText).toBe('Today, 7:00 PM');
        expect(presentMatch({ startsAtUtc: CROSS, status: 'Not Started' }, MELBOURNE, NOW).timeText).toBe('Tomorrow, 1:00 PM');
    });

    it('names the day and Time TBA when a match has a day and no time, and never guesses a clock', () => {
        expect(formatMatchWhen({ date: '2026-01-01' }, PHOENIX, NOW)).toBe('Today · Time TBA');
        expect(formatMatchWhen({ date: '2026-01-02' }, NEW_YORK, NOW)).toBe('Tomorrow · Time TBA');
        expect(formatMatchWhen({ date: '2026-01-04' }, MELBOURNE, NOW)).toBe('Sun, Jan 4 · Time TBA');
        expect(formatMatchWhen({ date: '2026-01-01', time: '19:30' }, PHOENIX, NOW)).toBe('Today · Time TBA');
        expect(formatMatchWhen({ startsAtUtc: '', date: '2026-01-01' }, PHOENIX, NOW)).not.toMatch(/\d{1,2}:\d{2}/);
        expect(presentMatch({ date: '2026-01-01' }, PHOENIX, NOW).timeText).toBe('Today · Time TBA');
        expect(presentMatch({ date: '2026-01-01' }, PHOENIX, NOW).timeText).not.toMatch(/AM|PM|\d{1,2}:\d{2}/);
        expect(formatTbaLabel('2027-01-01', 'UTC', Date.parse('2026-12-20T12:00:00.000Z'))).toBe('Fri, Jan 1 · Time TBA');
        expect(formatTbaLabel('2026-01-01', PHOENIX, NOW)).toBe('Today · Time TBA');
    });

    it('uses the same day-and-time copy on Scores', () => {
        const { formatMatchWhen: scoresWhen, statusText } = loadScoresWhen();
        expect(scoresWhen({ date: CROSS }, PHOENIX, NOW)).toBe('Today, 7:00 PM');
        expect(scoresWhen({ date: CROSS }, NEW_YORK, NOW)).toBe('Today, 9:00 PM');
        expect(scoresWhen({ date: CROSS }, MELBOURNE, NOW)).toBe('Tomorrow, 1:00 PM');
        expect(scoresWhen({ date: '2026-01-01' }, PHOENIX, NOW)).toBe('Today · Time TBA');
        expect(scoresWhen({ date: '2026-01-01', time: '14:30' }, PHOENIX, NOW)).toBe('Today, 7:30 AM');
        expect(statusText({ status: 'Not Started', date: CROSS }, MELBOURNE, NOW)).toBe('Tomorrow, 1:00 PM');
        expect(statusText({ status: 'Not Started', time: '14:30' }, PHOENIX, NOW)).toBe('Upcoming');
    });
});

describe('status labels', () => {
    it('uses Final, Awaiting score, and No result yet from the match data', () => {
        expect(presentMatch({
            status: 'Finished',
            startsAtUtc: '2026-01-01T10:00:00.000Z',
            setScores: ['6-4', '6-2'],
            winnerId: 'p1',
        }, PHOENIX, NOW).slot).toBe('Final');

        expect(presentMatch({
            status: 'Not Started',
            startsAtUtc: '2026-01-01T10:00:00.000Z',
        }, PHOENIX, NOW).slot).toBe('Awaiting score');

        expect(presentMatch({
            status: 'Not Started',
            startsAtUtc: '2025-12-30T16:00:00.000Z',
            date: '2025-12-30',
        }, PHOENIX, NOW).slot).toBe('No result yet');
    });

    it('uses 12 hours from the start time, not the viewer calendar day', () => {
        const start = Date.parse('2026-01-01T10:00:00.000Z');
        const match = { status: 'Not Started', startsAtUtc: '2026-01-01T10:00:00.000Z' };
        expect(presentMatch(match, PHOENIX, start + (11 * 60 + 59) * 60 * 1000).slot).toBe('Awaiting score');
        expect(presentMatch(match, PHOENIX, start + 12 * 60 * 60 * 1000).slot).toBe('No result yet');

        // 11 PM Phoenix on 1 Jan is 06:00 UTC on 2 Jan. 12:12 AM Phoenix is 1 h 12 min later.
        const late = { status: 'Not Started', startsAtUtc: '2026-01-02T06:00:00.000Z' };
        expect(presentMatch(late, PHOENIX, Date.parse('2026-01-02T07:12:00.000Z')).slot).toBe('Awaiting score');

        // 7 AM Phoenix on 1 Jan is 14:00 UTC. Thirteen hours later is still the same local day.
        const morning = { status: 'Not Started', startsAtUtc: '2026-01-01T14:00:00.000Z' };
        expect(presentMatch(morning, PHOENIX, Date.parse('2026-01-02T03:00:00.000Z')).slot).toBe('No result yet');

        const finished = presentMatch({ status: 'Finished', startsAtUtc: '2026-01-01T10:00:00.000Z' }, PHOENIX, NOW);
        expect(finished.slot).toBe('Final');
        expect(finished.detail).toBe('Result not available yet');

        expect(presentMatch({ status: 'Not Started', date: '2025-12-30' }, PHOENIX, NOW).slot).toBe('');
        expect(presentMatch({ status: 'Not Started', date: '2025-12-30' }, PHOENIX, NOW).timeText).toBe('Tue, Dec 30 · Time TBA');
        expect(presentMatch({ status: 'Not Started', date: '2026-01-01' }, PHOENIX, NOW).slot).not.toBe('Awaiting score');
        expect(presentMatch({ status: 'Not Started', date: '2026-01-01' }, PHOENIX, NOW).slot).not.toBe('No result yet');
    });

    it('shows W/O only when the data says walkover', () => {
        expect(resolveMatchStatus({ winnerId: 'p1' })).toBe('Finished');
        expect(presentMatch({ winnerId: 'p1' }, PHOENIX, NOW).slot).toBe('Final');
        expect(resolveMatchStatus({ status: 'Walkover', winnerId: 'p1' })).toBe('Walkover');
        expect(presentMatch({ status: 'Walkover', winnerId: 'p1' }, PHOENIX, NOW).slot).toBe('W/O');
        expect(resolveMatchStatus({ status: 'walkover' })).toBe('Walkover');
        expect(presentMatch({ winnerId: 'p1', setScores: [] }, MELBOURNE, NOW).slot).not.toBe('W/O');
    });

    it('uses the same status labels on Scores', () => {
        const { statusText } = loadScoresWhen();
        expect(statusText({
            status: 'Finished',
            date: '2026-01-01T10:00:00.000Z',
            setScores: ['6-3', '6-4'],
            winner: 'player1',
        }, PHOENIX, NOW)).toBe('Final');
        expect(statusText({
            status: 'Not Started',
            date: '2026-01-01T10:00:00.000Z',
        }, NEW_YORK, NOW)).toBe('Awaiting score');
        expect(statusText({
            status: 'Not Started',
            date: '2025-12-30T16:00:00.000Z',
        }, MELBOURNE, NOW)).toBe('No result yet');
        expect(statusText({ status: 'Walkover', winner: 'player1' }, PHOENIX, NOW)).toBe('W/O');
        expect(statusText({ status: 'Finished', winner: 'player1' }, PHOENIX, NOW)).toBe('Final');
        expect(statusText({ status: 'Finished' }, PHOENIX, NOW)).toBe('Final');
        expect(statusText({ status: 'Not Started', date: '2025-12-30' }, PHOENIX, NOW)).not.toBe('No result yet');
        const start = Date.parse('2026-01-01T10:00:00.000Z');
        expect(statusText({ status: 'Not Started', date: '2026-01-01T10:00:00.000Z' }, PHOENIX, start + (11 * 60 + 59) * 60 * 1000)).toBe('Awaiting score');
        expect(statusText({ status: 'Not Started', date: '2026-01-01T10:00:00.000Z' }, PHOENIX, start + 12 * 60 * 60 * 1000)).toBe('No result yet');
    });
});

describe('Today and Schedule row layout', () => {
    it('keeps both names visible on phones and uses readable status colors', () => {
        const css = readFileSync(new URL('./shell/sprint1.css', import.meta.url), 'utf8');
        expect(css).toMatch(/h2\.s1-group-title\s*\{\s*margin-top:\s*12px;/);
        expect(css).toMatch(/\[data-theme="dark"\]\s*\.s1-chip-live\s*\{\s*color:\s*var\(--accent-live\);/);
        expect(css).toMatch(/\.s1-chip-final,[\s\S]*\.s1-sub\s*\{\s*color:\s*var\(--text-secondary\);/);
        expect(css).toMatch(/@media \(max-width: 479px\)\s*\{[\s\S]*\.s1-match-main\s*\{[^}]*flex-direction:\s*column/);
        expect(css).toMatch(/@media \(max-width: 479px\)\s*\{[\s\S]*\.s1-match-names\s*\{[^}]*white-space:\s*normal/);
    });
});

describe('matches with no date', () => {
    it('keeps Time TBA and Scheduled on Schedule, and Upcoming on Scores', () => {
        const undated = presentMatch({ status: 'Not Started' }, PHOENIX, NOW);
        expect(undated.slot).toBe('Scheduled');
        expect(undated.detail).toBe('Time TBA');
        expect(undated.timeText).toBe('');
        expect(formatTbaLabel('', PHOENIX, NOW)).toBe('Time TBA');
        const { statusText } = loadScoresWhen();
        expect(statusText({ status: 'Not Started' }, PHOENIX, NOW)).toBe('Upcoming');
    });
});

describe('Scores time zone note', () => {
    it('replaces a cached UTC note with the local-time sentence', () => {
        const scoresHtml = readFileSync(new URL('./scores.html', import.meta.url), 'utf8');
        expect(scoresHtml).toContain('Match times shown in your time zone.');
        expect(scoresHtml).not.toContain('Match times shown in UTC.');
        expect(scoresSrc).not.toContain('Match times shown in UTC.');
        const note = { textContent: 'Match times shown in UTC.' };
        const { syncScoresTzNote } = loadScoresWhen();
        syncScoresTzNote({ getElementById: (id) => (id === 'scoresTzNote' ? note : null) });
        expect(note.textContent).toBe('Match times shown in your time zone.');
        expect(scoresSrc).toMatch(/syncScoresTzNote\(document\)/);
    });
});
