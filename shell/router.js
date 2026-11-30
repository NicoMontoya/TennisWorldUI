// Path and query routing for the Sprint 1 preview.
// Pretty paths (/today, /t/:id, /p/:id, /matchup/:pair) on the preview server.
// sprint1.html?view= keeps the same screens on a static file server.

import { matchupPath, parseMatchupPath, sortPair } from './matchup.js';

const VIEWS = new Set(['today', 'schedule', 'picks', 'rankings', 'me', 'tournament', 'player']);
const MATCH_SURFACES = new Set(['all', 'hard', 'clay', 'grass']);
const MATCH_SPANS = new Set(['career', '2y', '12m']);
const MATCH_MU = new Set(['error', 'limited', 'unlinked']);
const SEGMENTS = new Set(['past', 'now', 'upnext']);
const BOARDS = new Set(['open', 'mine', 'leaders']);
const TABS = new Set(['matches', 'draw', 'results']);
const STATES = new Set(['ready', 'empty', 'error', 'stale']);

export function safeId(value) {
    const text = String(value == null ? '' : value);
    return /^[A-Za-z0-9_-]{1,128}$/.test(text) ? text : null;
}

export function parseTour(value) {
    const tour = String(value == null ? '' : value).trim().toUpperCase();
    return tour === 'ATP' || tour === 'WTA' ? tour : null;
}

function viewFromPath(path) {
    if (/\/matchup\/[^/]+$/.test(path)) return 'matchup';
    if (/\/t\/[^/]+$/.test(path)) return 'tournament';
    if (/\/p\/[^/]+$/.test(path)) return 'player';
    if (path.endsWith('/schedule')) return 'schedule';
    if (path.endsWith('/picks')) return 'picks';
    if (path.endsWith('/rankings')) return 'rankings';
    if (path.endsWith('/me')) return 'me';
    if (path.endsWith('/today') || path === '/' || path.endsWith('/sprint1') || path.endsWith('/sprint1.html')) {
        return 'today';
    }
    return null;
}

function entityFromPath(path) {
    const tournament = path.match(/\/t\/([^/]+)$/);
    if (tournament) return safeId(decodeURIComponent(tournament[1]));
    const player = path.match(/\/p\/([^/]+)$/);
    if (player) return safeId(decodeURIComponent(player[1]));
    return null;
}

export function parseLocation(pathname, search) {
    const path = String(pathname || '/').split('#')[0].replace(/\/+$/, '') || '/';
    const params = new URLSearchParams(String(search || '').replace(/^\?/, ''));
    const fileMode = path.endsWith('/sprint1.html') || path.endsWith('/sprint1');
    let view = viewFromPath(path) || 'today';
    let entityId = entityFromPath(path);
    let pair = view === 'matchup' ? (parseMatchupPath(path) || { invalid: true }) : null;

    if (fileMode) {
        const requested = params.get('view');
        if (requested === 'tournament') {
            view = 'tournament';
            entityId = safeId(params.get('id'));
            pair = null;
        } else if (requested === 'player') {
            view = 'player';
            entityId = safeId(params.get('id'));
            pair = null;
        } else if (requested === 'matchup') {
            view = 'matchup';
            entityId = null;
            const sorted = sortPair(params.get('a'), params.get('b'));
            pair = sorted
                ? { a: sorted[0], b: sorted[1], invalid: false, swapped: false }
                : { invalid: true };
        } else if (VIEWS.has(requested)) {
            view = requested;
            entityId = null;
            pair = null;
        }
    }

    const segment = SEGMENTS.has(params.get('segment')) ? params.get('segment') : null;
    const tab = TABS.has(params.get('tab')) ? params.get('tab') : 'matches';
    const round = params.get('round') === 'all' || params.get('round') == null
        ? 'all'
        : (safeId(params.get('round')) || 'all');
    const month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : null;
    const state = STATES.has(params.get('state')) ? params.get('state') : 'ready';
    const session = params.get('session') === 'sample' ? 'sample' : null;
    const board = BOARDS.has(params.get('board')) ? params.get('board') : 'open';

    return {
        view,
        entityId,
        matchId: safeId(params.get('match')),
        segment,
        month,
        tab,
        round,
        tour: parseTour(params.get('tour')) || 'ATP',
        state,
        session,
        board,
        picksEmpty: params.get('picks') === 'empty',
        sample: params.get('sample') === '1',
        fileMode,
        pair,
        surface: MATCH_SURFACES.has(params.get('surface')) ? params.get('surface') : 'all',
        span: MATCH_SPANS.has(params.get('span')) ? params.get('span') : 'career',
        mu: MATCH_MU.has(params.get('mu')) ? params.get('mu') : '',
    };
}

export function hrefFor(route, currentPath) {
    const fileMode = route.fileMode != null
        ? route.fileMode
        : /sprint1\.html$/i.test(String(currentPath || ''));
    const params = new URLSearchParams();
    if (route.sample) params.set('sample', '1');
    if (route.tour && route.tour !== 'ATP') params.set('tour', route.tour);
    if (route.segment) params.set('segment', route.segment);
    if (route.month) params.set('month', route.month);
    if (route.tab && route.tab !== 'matches') params.set('tab', route.tab);
    if (route.round && route.round !== 'all') params.set('round', route.round);
    if (route.matchId) params.set('match', route.matchId);
    if (route.state && route.state !== 'ready') params.set('state', route.state);
    if (route.session === 'sample') params.set('session', 'sample');
    if (route.view === 'picks' && route.board && route.board !== 'open') params.set('board', route.board);
    if (route.picksEmpty) params.set('picks', 'empty');
    if (route.view === 'matchup' && route.surface && route.surface !== 'all') params.set('surface', route.surface);
    if (route.view === 'matchup' && route.span && route.span !== 'career') params.set('span', route.span);
    if (route.view === 'matchup' && route.mu) params.set('mu', route.mu);

    let path;
    if (fileMode) {
        path = '/sprint1.html';
        if (route.view === 'matchup') {
            params.set('view', 'matchup');
            if (route.pair && !route.pair.invalid) {
                params.set('a', route.pair.a);
                params.set('b', route.pair.b);
            }
        } else if (route.view && route.view !== 'today') params.set('view', route.view);
        if ((route.view === 'tournament' || route.view === 'player') && route.entityId) {
            params.set('id', route.entityId);
        }
    } else if (route.view === 'matchup' && route.pair && !route.pair.invalid) {
        path = matchupPath(route.pair.a, route.pair.b);
    } else if (route.view === 'matchup') {
        path = '/matchup/unknown';
    } else if (route.view === 'tournament' && route.entityId) {
        path = `/t/${encodeURIComponent(route.entityId)}`;
    } else if (route.view === 'player' && route.entityId) {
        path = `/p/${encodeURIComponent(route.entityId)}`;
    } else if (!route.view || route.view === 'today') {
        path = '/today';
    } else {
        path = `/${route.view}`;
    }

    const query = params.toString();
    return query ? `${path}?${query}` : path;
}
