// GET /api/matchup only. A matchup page never calls the upstream feed.

import { matchupRequestUrl, sortPair } from './matchup.js';

export function retryAfterSeconds(header) {
    if (header == null || header === '') return 60;
    const text = String(header).trim();
    if (/^\d+(\.\d+)?$/.test(text)) return Math.max(0, Math.ceil(Number(text)));
    const when = Date.parse(text);
    if (!Number.isFinite(when)) return 60;
    return Math.max(0, Math.ceil((when - Date.now()) / 1000));
}

function unwrap(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    if (Array.isArray(body.players)) return body;
    if (body.data && typeof body.data === 'object' && Array.isArray(body.data.players)) return body.data;
    return null;
}

export async function loadMatchup(a, b, deps, tour) {
    const pair = sortPair(a, b);
    const url = matchupRequestUrl(a, b, tour);
    if (!pair || !url) return { ok: false, missing: true };
    const fetchImpl = deps && deps.fetch ? deps.fetch : globalThis.fetch;
    let response;
    try {
        response = await fetchImpl(url, {
            method: 'GET',
            headers: { Accept: 'application/json' },
        });
    } catch {
        return { ok: false, status: 0 };
    }
    if (response.status === 429) {
        const header = response.headers && response.headers.get ? response.headers.get('Retry-After') : '';
        return { ok: false, status: 429, retryAfter: retryAfterSeconds(header) };
    }
    if (response.status === 400 || response.status === 404) {
        return { ok: false, missing: true, status: response.status };
    }
    if (!response.ok) return { ok: false, status: response.status };
    let body = null;
    try {
        body = await response.json();
    } catch {
        return { ok: false, status: response.status };
    }
    const data = unwrap(body);
    if (!data) return { ok: false, status: response.status };
    return { ok: true, data };
}
