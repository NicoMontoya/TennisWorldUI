// Same-origin JSON for member picks. Credentials travel as the session cookie.
// The body of a save is matchKey, playerKey, and tour. Confidence is optional
// and is sent only as null or an integer from 50 to 99.

import {
    attachMineConfidence,
    clampConfidence,
    readLeaderboardPayload,
    readMinePayload,
    readMineSummary,
    readOpenPayload,
    readPausedTours,
    readSomeHidden,
} from './picks.js';

export function pickRequestBody(matchKey, playerKey, tour, confidence) {
    const body = {
        matchKey: typeof matchKey === 'string' ? matchKey : '',
        playerKey: typeof playerKey === 'string' ? playerKey : '',
        tour: tour === 'WTA' ? 'WTA' : tour === 'ATP' ? 'ATP' : '',
    };
    if (arguments.length < 4) return body;
    if (confidence == null) {
        body.confidence = null;
        return body;
    }
    const value = clampConfidence(confidence);
    if (value != null) body.confidence = value;
    return body;
}

function jsonHeaders() {
    return {
        Accept: 'application/json',
        'Content-Type': 'application/json',
    };
}

async function readResponse(response) {
    let json = null;
    try {
        json = await response.json();
    } catch {
        json = null;
    }
    const wrapped = json && typeof json === 'object' && Object.prototype.hasOwnProperty.call(json, 'data');
    const data = wrapped ? json.data : json;
    const retryAfter = response.headers && typeof response.headers.get === 'function'
        ? response.headers.get('Retry-After')
        : null;
    return {
        ok: Boolean(response.ok),
        status: response.status,
        data,
        retryAfter,
        network: false,
        code: json && typeof json.code === 'string' ? json.code : '',
        countingPaused: Boolean(json && typeof json === 'object' && json.countingPaused === true),
    };
}

async function request(path, options, deps) {
    const fetchImpl = (deps && deps.fetch) || globalThis.fetch;
    try {
        const response = await fetchImpl(path, options);
        return readResponse(response);
    } catch {
        return { ok: false, status: 0, data: null, retryAfter: null, network: true, code: '', countingPaused: false };
    }
}

export function loadOpen(deps) {
    return request('/api/picks/open', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
    }, deps);
}

export function loadMine(deps) {
    return request('/api/picks/mine', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
    }, deps);
}

export function loadLeaderboard(deps) {
    return request('/api/leaderboard', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
    }, deps);
}

export function savePick(matchKey, playerKey, tour, deps, confidence) {
    const body = arguments.length >= 5
        ? pickRequestBody(matchKey, playerKey, tour, confidence)
        : pickRequestBody(matchKey, playerKey, tour);
    return request('/api/picks', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: jsonHeaders(),
        body: JSON.stringify(body),
    }, deps);
}

function authOf(results) {
    if (results.some((result) => result && result.status === 401)) return 'signed-out';
    if (results.some((result) => result && result.status === 403)) return 'guest';
    return '';
}

export async function reloadMineAndOpen(deps) {
    const [openResult, mineResult] = await Promise.all([loadOpen(deps), loadMine(deps)]);
    const auth = authOf([openResult, mineResult]);
    if (auth) return { auth, openResult, mineResult };
    return { auth: '', openResult, mineResult };
}

export async function loadMemberPicks(deps) {
    const [openResult, mineResult, boardResult] = await Promise.all([
        loadOpen(deps),
        loadMine(deps),
        loadLeaderboard(deps),
    ]);
    const results = [openResult, mineResult, boardResult];
    const auth = authOf(results);
    if (auth) return { auth, state: null };
    if (results.some((result) => !result.ok)) {
        return {
            auth: '',
            error: true,
            openOk: Boolean(openResult.ok),
            mineOk: Boolean(mineResult.ok),
            state: {
                phase: 'error',
                loadError: '',
                openReady: Boolean(openResult.ok),
                open: openResult.ok
                    ? attachMineConfidence(readOpenPayload(openResult.data), mineResult.ok ? readMinePayload(mineResult.data) : [])
                    : [],
                pausedTours: openResult.ok ? readPausedTours(openResult.data) : [],
                someHidden: openResult.ok ? readSomeHidden(openResult.data) : false,
                mine: mineResult.ok ? readMinePayload(mineResult.data) : [],
                mineSummary: mineResult.ok ? readMineSummary(mineResult.data) : null,
                board: boardResult.ok ? readLeaderboardPayload(boardResult.data) : [],
                countingPaused: boardResult.countingPaused === true,
                errors: {},
            },
        };
    }
    return {
        auth: '',
        state: {
            phase: 'ready',
            openReady: true,
            open: attachMineConfidence(readOpenPayload(openResult.data), readMinePayload(mineResult.data)),
            pausedTours: readPausedTours(openResult.data),
            someHidden: readSomeHidden(openResult.data),
            mine: readMinePayload(mineResult.data),
            mineSummary: readMineSummary(mineResult.data),
            board: readLeaderboardPayload(boardResult.data),
            countingPaused: boardResult.countingPaused === true,
            errors: {},
        },
    };
}
