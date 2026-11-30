// Sample matchup payloads for the localhost preview. The preview server
// refuses /api, so these files stand in for GET /api/matchup.

import full from './fixtures/matchup/sinner-alcaraz.json' with { type: 'json' };
import few from './fixtures/matchup/two-meetings.json' with { type: 'json' };
import never from './fixtures/matchup/never-met.json' with { type: 'json' };
import quiet from './fixtures/matchup/no-stats.json' with { type: 'json' };

const BY_PAIR = new Map([
    ['33648:47275', full],
    ['21001:21002', few],
    ['31001:31002', never],
    ['41001:41002', quiet],
]);

export function fixtureResult(route) {
    const mu = route && route.mu;
    if (mu === 'error') return { ok: false, status: 500 };
    if (mu === 'limited') return { ok: false, status: 429, retryAfter: 12 };
    const pair = route && route.pair;
    if (!pair || pair.invalid) return { ok: false, missing: true };
    const data = BY_PAIR.get(`${pair.a}:${pair.b}`);
    if (!data) return { ok: false, missing: true };
    if (mu === 'unlinked') {
        return { ok: true, data: { ...data, linked: false, stats: {}, tourAvg: {} } };
    }
    return { ok: true, data };
}
