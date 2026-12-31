// Path and query routing for the Sprint 1 preview.
// Pretty paths (/today, /t/:tour/:id, /p/:tour/:id, /matchup/:pair) on the preview server.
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
function pathTour(value) {
    const tour = String(value == null ? '' : value).trim().toLowerCase();
    return tour === 'atp' || tour === 'wta' ? tour : null;
}

export function safeId(value) {
    const text = String(value == null ? '' : value);
    return /^[A-Za-z0-9_-]{1,128}$/.test(text) ? text : null;
}

export function parseTour(value) {
    const tour = String(value == null ? '' : value).trim().toUpperCase();
    return tour === 'ATP' || tour === 'WTA' ? tour : null;
}

function tourSegment(tour) {
    return tour === 'WTA' ? 'wta' : 'atp';
}

function digitsId(value, maxLen) {
    const text = String(value == null ? '' : value);
    return new RegExp(`^\\d{1,${maxLen}}$`).test(text) ? text : null;
}

function entityIdFor(kind, value) {
    const digits = digitsId(value, kind === 'p' ? 10 : 20);
    if (digits) return digits;
    return safeId(value);
}

function decodeSegment(value) {
    try {
        return decodeURIComponent(value);
    } catch {
        return null;
    }
}

function entityFromPath(path) {
    const nested = path.match(/^\/(p|t)\/([^/]+)\/([^/]+)$/);
    if (nested) {
        const kind = nested[1];
        const tourSeg = pathTour(nested[2]);
        const rawId = decodeSegment(nested[3]);
        const view = kind === 'p' ? 'player' : 'tournament';
        if (!tourSeg || rawId == null) {
            return { view, entityId: null, tour: null, legacyEntity: false, invalidEntity: true };
        }
        const entityId = entityIdFor(kind, rawId);
        return {
            view,
            entityId,
            tour: tourSeg === 'wta' ? 'WTA' : 'ATP',
            tourCase: nested[2] !== tourSeg,
            legacyEntity: false,
            invalidEntity: !entityId,
        };
    }
    const legacy = path.match(/^\/(p|t)\/([^/]+)$/);
    if (legacy) {
        const kind = legacy[1];
        const rawId = decodeSegment(legacy[2]);
        const view = kind === 'p' ? 'player' : 'tournament';
        if (rawId == null || pathTour(rawId)) {
            return { view, entityId: null, tour: null, legacyEntity: false, invalidEntity: true };
        }
        const digits = digitsId(rawId, kind === 'p' ? 10 : 20);
        const entityId = digits || safeId(rawId);
        return {
            view,
            entityId,
            tour: null,
            legacyEntity: Boolean(digits),
            invalidEntity: !entityId,
        };
    }
    if (path === '/p' || path === '/t' || path.startsWith('/p/') || path.startsWith('/t/')) {
        return {
            view: path === '/p' || path.startsWith('/p/') ? 'player' : 'tournament',
            entityId: null,
            tour: null,
            legacyEntity: false,
            invalidEntity: true,
        };
    }
    return null;
}

function viewFromPath(path) {
    if (/\/matchup\/(?:atp|wta)\/[^/]+$/i.test(path) || /\/matchup\/[^/]+$/.test(path)) return 'matchup';
    const entity = entityFromPath(path);
    if (entity) return entity.view;
    if (path.endsWith('/schedule')) return 'schedule';
    if (path.endsWith('/picks')) return 'picks';
    if (path.endsWith('/rankings')) return 'rankings';
    if (path.endsWith('/me')) return 'me';
    if (path.endsWith('/today') || path === '/' || path.endsWith('/sprint1') || path.endsWith('/sprint1.html')) {
        return 'today';
    }
    return null;
}

export function parseLocation(pathname, search) {
    const path = String(pathname || '/').split('#')[0].replace(/\/+$/, '') || '/';
    const params = new URLSearchParams(String(search || '').replace(/^\?/, ''));
    const fileMode = path.endsWith('/sprint1.html') || path.endsWith('/sprint1');
    const entity = fileMode ? null : entityFromPath(path);
    let view = viewFromPath(path) || 'today';
    let entityId = entity ? entity.entityId : null;
    let pair = view === 'matchup' ? (parseMatchupPath(path) || { invalid: true }) : null;
    let tourFromPath = (pair && pair.tour) || (entity && entity.tour) || null;
    let legacyEntity = Boolean(entity && entity.legacyEntity);
    let invalidEntity = Boolean(entity && entity.invalidEntity);
    let tourCase = Boolean(entity && entity.tourCase);

    if (fileMode) {
        const requested = params.get('view');
        if (requested === 'tournament') {
            view = 'tournament';
            entityId = entityIdFor('t', params.get('id'));
            pair = null;
            invalidEntity = !entityId;
            legacyEntity = false;
        } else if (requested === 'player') {
            view = 'player';
            entityId = entityIdFor('p', params.get('id'));
            pair = null;
            invalidEntity = !entityId;
            legacyEntity = false;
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
    const picksTab = params.get('tab');
    const board = view === 'picks' && (picksTab === 'mine' || picksTab === 'leaders' || picksTab === 'open')
        ? picksTab
        : (BOARDS.has(params.get('board')) ? params.get('board') : 'open');
    const mineFilter = view === 'picks' && board === 'mine' && (params.get('f') === 'open' || params.get('f') === 'locked' || params.get('f') === 'settled' || params.get('f') === 'void')
        ? params.get('f')
        : '';
    // Legacy /p/{digits} and /t/{digits} wait for loaded data before a tour
    // is chosen. Do not default those links to ATP.
    const tour = tourFromPath || (legacyEntity ? null : (parseTour(params.get('tour')) || 'ATP'));

    return {
        view,
        entityId,
        matchId: safeId(params.get('match')),
        segment,
        month,
        tab,
        round,
        tour,
        state,
        session,
        board,
        mineFilter,
        picksEmpty: params.get('picks') === 'empty',
        sample: params.get('sample') === '1',
        fileMode,
        pair,
        surface: MATCH_SURFACES.has(params.get('surface')) ? params.get('surface') : 'all',
        span: MATCH_SPANS.has(params.get('span')) ? params.get('span') : 'career',
        mu: MATCH_MU.has(params.get('mu')) ? params.get('mu') : '',
        legacyEntity,
        invalidEntity,
        tourCase,
    };
}

export function hrefFor(route, currentPath) {
    const fileMode = route.fileMode != null
        ? route.fileMode
        : /sprint1\.html$/i.test(String(currentPath || ''));
    const params = new URLSearchParams();
    const entityView = route.view === 'tournament' || route.view === 'player';
    if (route.sample) params.set('sample', '1');
    if (route.tour && route.tour !== 'ATP' && (fileMode || !entityView)) params.set('tour', route.tour);
    if (route.segment) params.set('segment', route.segment);
    if (route.month) params.set('month', route.month);
    if (route.view !== 'picks' && route.tab && route.tab !== 'matches') params.set('tab', route.tab);
    if (route.round && route.round !== 'all') params.set('round', route.round);
    if (route.matchId) params.set('match', route.matchId);
    if (route.state && route.state !== 'ready') params.set('state', route.state);
    if (route.session === 'sample') params.set('session', 'sample');
    if (route.view === 'picks' && route.board === 'mine') {
        params.set('tab', 'mine');
        if (route.mineFilter === 'open' || route.mineFilter === 'locked' || route.mineFilter === 'settled' || route.mineFilter === 'void') {
            params.set('f', route.mineFilter);
        }
    } else if (route.view === 'picks' && route.board && route.board !== 'open') params.set('board', route.board);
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
        if (entityView && route.entityId) {
            params.set('id', route.entityId);
        }
        if (entityView && route.tour && route.tour !== 'ATP' && !params.has('tour')) {
            params.set('tour', route.tour);
        }
    } else if (route.view === 'matchup' && route.pair && !route.pair.invalid) {
        path = matchupPath(route.pair.a, route.pair.b, route.tour);
    } else if (route.view === 'matchup') {
        path = '/matchup/unknown';
    } else if (route.view === 'tournament' && route.entityId) {
        path = `/t/${tourSegment(route.tour)}/${encodeURIComponent(route.entityId)}`;
    } else if (route.view === 'player' && route.entityId) {
        path = `/p/${tourSegment(route.tour)}/${encodeURIComponent(route.entityId)}`;
    } else if (!route.view || route.view === 'today') {
        path = '/today';
    } else {
        path = `/${route.view}`;
    }

    const query = params.toString();
    return query ? `${path}?${query}` : path;
}

export function resolveLegacyEntity(route, data) {
    if (!route || !route.legacyEntity || !route.entityId) {
        return { status: 'ready', route };
    }
    const hits = [];
    const source = route.view === 'player' ? (data && data.players) : (data && data.tournaments);
    (source || []).forEach((item) => {
        if (!item || item.id !== route.entityId) return;
        if (item.tour !== 'ATP' && item.tour !== 'WTA') return;
        if (hits.some((hit) => hit.tour === item.tour)) return;
        hits.push({
            tour: item.tour,
            name: String(item.name || (route.view === 'player' ? 'Player' : 'Tournament')),
        });
    });
    hits.sort((a, b) => (a.tour === 'WTA' ? 1 : 0) - (b.tour === 'WTA' ? 1 : 0));
    if (hits.length === 1) {
        const next = { ...route, tour: hits[0].tour, legacyEntity: false };
        return { status: 'replace', route: next, href: hrefFor(next, route.fileMode ? '/sprint1.html' : '/today') };
    }
    if (hits.length === 2) {
        return {
            status: 'choice',
            heading: route.view === 'player' ? 'Which player?' : 'Which tournament?',
            choices: hits.map((hit) => ({
                name: hit.name,
                tour: hit.tour,
                href: hrefFor({ ...route, tour: hit.tour, legacyEntity: false }, route.fileMode ? '/sprint1.html' : '/today'),
            })),
        };
    }
    return { status: 'empty', route };
}
