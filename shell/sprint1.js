// Sprint 1 shell. DOM only: textContent / createElement.
// Sample fixtures load with a dynamic import after the localhost gate.
// Otherwise the shell loads the same-origin schedule feed.

import { loadShellData } from './dataSource.js';
import { loadLiveFeed } from './liveFeed.js';
import {
    RANKINGS_MORE,
    RANKINGS_RETRY,
    RANKINGS_SKIP,
    STANDINGS_PAGE,
    createStandingsSession,
} from './standings.js';
import { buildMatchRow, chipModifier } from './matchRow.js';
import { applyNav, planClick } from './navPlan.js';
import { sampleFixturesAllowed } from './previewGate.js';
import { hrefFor, parseLocation, resolveLegacyEntity, safeId } from './router.js';
import {
    focusMineCard,
    markMineStripOverflow,
    renderMe,
    renderPicks,
    restoreConfidenceFocus,
    restoreMineChipFocus,
    restorePickFocus,
    syncMinePin,
} from './account.js';
import {
    CONFIDENCE_SAVE_MS,
    actionFromSave,
    attachMineConfidence,
    clampConfidence,
    emptyBoardState,
    idleBoard,
    nextPickEvent,
    presentPicks,
    readMinePayload,
    readMineSummary,
    readOpenPayload,
    readPausedTours,
    readSomeHidden,
    reducePicks,
    sampleBoard,
    stepConfidence,
} from './picks.js';
import { loadMemberPicks, reloadMineAndOpen, savePick } from './picksClient.js';
import { loadMatchup } from './matchupClient.js';
import {
    presentError,
    presentLimited,
    presentLoading,
    presentMatchup,
    presentMissing,
} from './matchup.js';
import { applyShareTags, renderMatchup } from './matchupView.js';
import {
    displayNameFromUser,
    followsFromUser,
    hintedStatus,
    loadViewer,
    loginAccount,
    logoutAccount,
    redeemInvite,
    registerAccount,
    saveDisplayName,
    shouldFetchPicks,
    viewerFromSession,
    NETWORK_ERROR,
} from './session.js';
import { SCHEDULE_UPDATING, buildView, playerHeaderLine } from './viewModel.js';

const main = document.getElementById('shellMain');
const banner = document.getElementById('s1Banner');
const stale = document.getElementById('s1Stale');
const sheet = document.getElementById('matchSheet');
const sheetBody = document.getElementById('sheetBody');
const sheetTitle = document.getElementById('sheetTitle');

let sampleModule = null;
let liveFeed = null;
let liveForce = false;
let liveTimer = null;
let paintToken = 0;
let lowerOpen = false;
let returnMatchId = null;
let careerChart = null;
let lastSheetOpen = false;
let liveAccount = null;
let sessionStarted = false;
let cooldownTimer = null;
let livePicks = idleBoard();
let picksSignedOutAfterSave = false;
let pendingPickFocus = null;
let pendingConfidenceFocus = null;
let pendingMineChipFocus = null;
let pendingMineCard = null;
let pendingMineHeadingFocus = false;
let samplePicksState = null;
let lockTimer = null;
let confidenceSaveTimer = null;
let pendingConfidenceSave = null;
let matchupToken = 0;
let matchupCache = null;
let rankingsVisible = STANDINGS_PAGE;
let rankingsTour = 'ATP';
const standingsSession = createStandingsSession();

const accountUi = {
    tab: 'invite',
    error: '',
    submitting: false,
    cooldownUntil: 0,
    editing: false,
    draft: '',
    fields: {
        inviteCode: '',
        firstName: '',
        email: '',
        password: '',
        redeemCode: '',
    },
};

const LIVE_REFRESH_MS = 30000;

function zone() {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function gateOpen() {
    return sampleFixturesAllowed({
        hostname: location.hostname,
        search: location.search,
        preview: document.documentElement.getAttribute('data-tw-preview'),
    });
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null && text !== '') node.textContent = text;
    return node;
}

function button(className, text, action, data) {
    const node = el('button', className, text);
    node.type = 'button';
    node.dataset.action = action;
    if (data) {
        Object.keys(data).forEach((key) => {
            node.dataset[key] = data[key];
        });
    }
    return node;
}

function link(className, text, href, nav) {
    const node = el('a', className, text);
    node.href = href;
    node.dataset.nav = nav;
    return node;
}

function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
}

function currentRoute() {
    const route = parseLocation(location.pathname, location.search);
    route.pushed = Boolean(history.state && history.state.pushed);
    return route;
}

function replaceLegacyHref(href) {
    const current = `${location.pathname}${location.search}`;
    if (!href || href === current) return;
    const state = history.state && history.state.tw
        ? history.state
        : { tw: true, scrollY: 0, sheet: false, pushed: false, navDepth: 0 };
    history.replaceState(state, '', href);
}

function cooldownLeft() {
    if (!accountUi.cooldownUntil) return 0;
    return Math.max(0, Math.ceil((accountUi.cooldownUntil - Date.now()) / 1000));
}

function armCooldown() {
    if (cooldownTimer) return;
    cooldownTimer = setInterval(() => {
        const left = cooldownLeft();
        const node = document.getElementById('s1Cooldown');
        if (node) node.textContent = left > 0 ? `Try again in ${left}s` : '';
        document.querySelectorAll('.s1-auth-submit').forEach((button) => {
            button.disabled = left > 0 || accountUi.submitting;
        });
        if (left > 0) return;
        clearInterval(cooldownTimer);
        cooldownTimer = null;
        accountUi.cooldownUntil = 0;
        paint();
    }, 1000);
}

function blankAccount(status) {
    return {
        status,
        displayName: '',
        follows: [],
        error: '',
        pending: false,
        sampleSession: false,
        sampleNote: '',
    };
}

function startSession(allowed) {
    if (allowed) return;
    if (!liveAccount) {
        liveAccount = { ...blankAccount(hintedStatus()), pending: true };
    }
    if (sessionStarted) return;
    sessionStarted = true;
    loadViewer().then((next) => {
        liveAccount = { ...blankAccount(next.status), ...next, pending: false };
        paint();
    });
}

function accountFor(allowed, route) {
    if (allowed && route.session === 'sample') {
        const follows = sampleModule ? sampleModule.SAMPLE_FOLLOWS : [];
        return {
            ...blankAccount('member'),
            displayName: 'Sample Member',
            follows: follows.map((favorite) => ({ name: favorite.name })),
            sampleSession: true,
            sampleNote: 'Sample sign-in. Not a real account and not stored.',
        };
    }
    if (allowed) return blankAccount('signed-out');
    startSession(false);
    return liveAccount || blankAccount(hintedStatus());
}

function meScreen(account) {
    return {
        ...account,
        tab: accountUi.tab,
        error: accountUi.error || (account.status === 'offline' ? account.error : ''),
        submitting: accountUi.submitting,
        cooldown: cooldownLeft(),
        editing: accountUi.editing,
        draft: accountUi.draft,
        fields: accountUi.fields,
    };
}

function applyUser(user) {
    const keepMember = user.member == null && liveAccount && liveAccount.status === 'member';
    const member = user.member === true || keepMember;
    liveAccount = {
        ...blankAccount(member ? 'member' : 'guest'),
        displayName: displayNameFromUser(user) || (liveAccount && liveAccount.displayName) || '',
        follows: member ? followsFromUser(user) : [],
        pending: false,
    };
    if (member) picksSignedOutAfterSave = false;
}

function accountActions() {
    return {
        onTab(tab) {
            accountUi.tab = tab === 'signin' ? 'signin' : 'invite';
            accountUi.error = '';
            paint();
        },
        onField(name, value) {
            if (Object.prototype.hasOwnProperty.call(accountUi.fields, name)) {
                accountUi.fields[name] = value;
            }
        },
        onDraft(value) {
            accountUi.draft = value;
        },
        onEdit() {
            accountUi.editing = true;
            accountUi.draft = (liveAccount && liveAccount.displayName) || '';
            accountUi.error = '';
            paint();
        },
        onCancelEdit() {
            accountUi.editing = false;
            accountUi.error = '';
            paint();
        },
        onJoin(body) { runAuth('join', body); },
        onLogin(body) { runAuth('login', body); },
        onRedeem(body) { runAuth('redeem', body); },
        onSaveName(name) { runAuth('name', { displayName: name }); },
        onSignOut() { runSignOut(); },
    };
}

async function runAuth(kind, body) {
    if (accountUi.submitting || cooldownLeft() > 0) return;
    accountUi.submitting = true;
    accountUi.error = '';
    paint();
    let result;
    try {
        if (kind === 'join') result = await registerAccount(body);
        else if (kind === 'login') result = await loginAccount(body);
        else if (kind === 'redeem') result = await redeemInvite(body);
        else result = await saveDisplayName(body.displayName);
    } catch {
        result = { ok: false, status: 0, error: NETWORK_ERROR, cooldown: 0, user: null };
    }
    accountUi.submitting = false;
    accountUi.fields.password = '';
    if (!result || !result.ok) {
        accountUi.error = (result && result.error) || NETWORK_ERROR;
        if (result && result.cooldown) {
            accountUi.cooldownUntil = Date.now() + result.cooldown * 1000;
            armCooldown();
        }
        paint();
        return;
    }
    accountUi.error = '';
    accountUi.cooldownUntil = 0;
    accountUi.editing = false;
    accountUi.fields.inviteCode = '';
    accountUi.fields.redeemCode = '';
    if (result.user) applyUser(result.user);
    else if (!liveAccount || liveAccount.pending) {
        sessionStarted = false;
        liveAccount = null;
        startSession(false);
    }
    paint();
}

async function runSignOut() {
    accountUi.submitting = true;
    paint();
    try {
        await logoutAccount();
    } catch {
        /* The cookie clear is server-side; the screen still returns to signed out. */
    }
    accountUi.submitting = false;
    accountUi.error = '';
    accountUi.editing = false;
    accountUi.tab = 'invite';
    liveAccount = blankAccount('signed-out');
    livePicks = idleBoard();
    picksSignedOutAfterSave = false;
    samplePicksState = null;
    paint();
}

async function ensureSample(allowed) {
    if (!allowed) return null;
    if (!sampleModule) sampleModule = await import('./fixtures.js');
    return sampleModule;
}

function historyApi() {
    return {
        getScroll: () => main.scrollTop,
        setScroll: (y) => { main.scrollTop = y; },
        getState: () => history.state,
        commitScroll: (y) => {
            const state = history.state;
            if (state && state.tw) history.replaceState({ ...state, scrollY: y }, '');
        },
        pushState: (state, href) => history.pushState(state, '', href),
        replaceState: (state, href) => history.replaceState(state, '', href),
        back: () => history.back(),
    };
}

function go(target) {
    const route = currentRoute();
    const plan = planClick(route, target);
    if (target && target.upcoming) plan.upcoming = target.upcoming;
    if (plan.method !== 'back') plan.href = hrefFor(plan.route, location.pathname);
    if (target.kind === 'sheet') returnMatchId = target.matchId;
    const y = historyApi().getScroll();
    applyNav(historyApi(), plan);
    if (plan.method !== 'back') {
        const cardKey = pendingMineCard;
        return paint().then(() => {
            if (plan.preserveScroll && !cardKey) main.scrollTop = y;
        });
    }
}

function renderSkeleton() {
    clear(main);
    const wrap = el('div', 's1-skeleton');
    wrap.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 4; i += 1) {
        const block = el('div', 'skeleton-block s1-skel-card');
        wrap.appendChild(block);
    }
    main.appendChild(wrap);
    main.setAttribute('aria-busy', 'true');
}

function renderBanner(model) {
    clear(banner);
    if (model.view === 'matchup' || model.view === 'rankings') {
        banner.hidden = true;
        return;
    }
    if (model.sample) {
        banner.hidden = false;
        banner.appendChild(el('strong', 's1-banner-kicker', 'Sample data'));
        banner.appendChild(el('p', 's1-banner-copy', model.banner));
        return;
    }
    if (model.updating) {
        banner.hidden = false;
        banner.appendChild(el('p', 's1-banner-copy', model.banner || SCHEDULE_UPDATING));
        if (model.asOf) banner.appendChild(el('p', 's1-banner-copy s1-time-muted', model.asOf));
        banner.appendChild(button('error-retry-btn s1-hit', 'Try again', 'retry'));
        return;
    }
    banner.hidden = true;
}

function renderStale(model) {
    clear(stale);
    if (model.view === 'rankings' || (!model.stale && !model.error)) {
        stale.hidden = true;
        return;
    }
    stale.hidden = false;
    if (model.error) stale.appendChild(el('span', 's1-stale-msg', model.error));
    if (model.stale) stale.appendChild(el('span', 's1-stale-msg', `Showing stored sample copy ${model.stale}.`));
    const retry = button('error-retry-btn s1-hit', 'Try again', 'retry');
    stale.appendChild(retry);
}

function renderTour(host, model) {
    const group = el('div', 's1-segment');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Tour');
    ['ATP', 'WTA'].forEach((tour) => {
        const node = button('s1-segment-btn s1-hit', tour, 'tour', { tour });
        node.setAttribute('aria-pressed', String(model.tour === tour));
        if (model.tour === tour) node.classList.add('is-active');
        group.appendChild(node);
    });
    host.appendChild(group);
}

function renderMatch(row) {
    return buildMatchRow(document, row);
}

function renderGroupList(host, groups) {
    (groups || []).forEach((group) => {
        const title = el('h3', 's1-group-title');
        title.appendChild(link('s1-group-link', group.name, group.href, 'view'));
        host.appendChild(title);
        const list = el('div', 's1-rows');
        (group.rows || []).forEach((row) => list.appendChild(renderMatch(row)));
        host.appendChild(list);
    });
}

function renderDayList(host, days) {
    (days || []).forEach((day) => {
        host.appendChild(el('h2', 's1-date-head', day.label));
        renderGroupList(host, day.groups);
    });
}

function renderToday(host, model) {
    const today = model.today;
    host.appendChild(el('h1', 's1-title', 'Today'));
    renderTour(host, model);
    if (today.scoresNote) host.appendChild(el('p', 's1-note s1-scores-note', today.scoresNote));
    const tourGroups = today.groups || [];
    const lowerGroups = today.lowerGroups || [];
    const earlierGroups = today.earlierGroups || [];
    const earlierLowerGroups = today.earlierLowerGroups || [];
    if (!tourGroups.length && !lowerGroups.length && !earlierGroups.length && !earlierLowerGroups.length) {
        host.appendChild(el('p', 's1-empty', today.emptyLiveText));
        if (today.nextScheduled) {
            host.appendChild(el('p', 's1-note', 'Next scheduled match'));
            host.appendChild(renderMatch(today.nextScheduled));
        }
    } else {
        renderGroupList(host, tourGroups);
        if (earlierGroups.length || earlierLowerGroups.length) {
            host.appendChild(el('h2', 's1-sub', today.earlierHeading || 'Earlier today'));
            renderGroupList(host, earlierGroups);
            renderGroupList(host, earlierLowerGroups);
        }
        if (lowerGroups.length) {
            host.appendChild(el('h2', 's1-sub', 'Challengers & ITF'));
            renderGroupList(host, lowerGroups);
        }
    }
    host.appendChild(el('h2', 's1-sub', 'Followed players'));
    if (today.followsNote) host.appendChild(el('p', 's1-note', today.followsNote));
    if (!today.follows.length && !today.followsNote) host.appendChild(el('p', 's1-empty', 'No followed players.'));
    today.follows.forEach((favorite) => {
        const row = el('div', 's1-follow');
        if (favorite.href) row.appendChild(link('s1-hit', favorite.name, favorite.href, 'view'));
        else row.appendChild(el('span', null, favorite.name));
        if (favorite.detail) row.appendChild(el('span', 's1-note', favorite.detail));
        host.appendChild(row);
    });
}

function renderSchedule(host, model) {
    const schedule = model.schedule;
    host.appendChild(el('h1', 's1-title', 'Schedule'));
    if (!model.sample && schedule.scoresNote && !model.updating) {
        host.appendChild(el('p', 's1-note s1-time-muted', schedule.scoresNote));
    }
    const segments = el('div', 's1-segment');
    segments.setAttribute('role', 'tablist');
    segments.setAttribute('aria-label', 'Schedule range');
    schedule.segments.forEach((segment) => {
        const node = button('s1-segment-btn s1-hit', segment.label, 'segment', { segment: segment.id });
        node.setAttribute('role', 'tab');
        node.setAttribute('aria-selected', String(schedule.segment === segment.id));
        if (schedule.segment === segment.id) node.classList.add('is-active');
        segments.appendChild(node);
    });
    host.appendChild(segments);
    const months = el('div', 's1-months');
    months.tabIndex = 0;
    months.setAttribute('aria-label', 'Months');
    months.appendChild(button('s1-month s1-hit', 'All', 'month', { month: '' }));
    schedule.months.forEach((month) => {
        const node = button('s1-month s1-hit', month.label, 'month', { month: month.key });
        if (month.active) node.classList.add('is-active');
        months.appendChild(node);
    });
    host.appendChild(months);
    if (schedule.seasonOver) host.appendChild(el('p', 's1-season-over', schedule.seasonOver));
    if (schedule.empty) host.appendChild(el('p', 's1-empty', schedule.empty));
    if (schedule.days && schedule.days.length) {
        renderDayList(host, schedule.days);
    } else {
        const grid = el('div', 's1-cards');
        schedule.cards.forEach((card) => grid.appendChild(renderCard(card, model.sample)));
        host.appendChild(grid);
    }
    const lowerDays = schedule.lowerDays || [];
    const lowerCards = schedule.lowerCards || [];
    if (lowerDays.length || lowerCards.length) {
        const details = el('details', 's1-lower');
        if (lowerOpen) details.open = true;
        const summary = el('summary', 's1-lower-summary', schedule.lowerHeading || 'Challengers & ITF');
        details.appendChild(summary);
        if (lowerDays.length) renderDayList(details, lowerDays);
        else {
            const lowerGrid = el('div', 's1-cards');
            lowerCards.forEach((card) => lowerGrid.appendChild(renderCard(card, model.sample)));
            details.appendChild(lowerGrid);
        }
        details.addEventListener('toggle', () => { lowerOpen = details.open; });
        host.appendChild(details);
    }
}

function renderCard(card, sample) {
    const surface = card.surface === 'clay' || card.surface === 'grass' ? card.surface : 'hard';
    const node = link(`s1-card cal-t-card surface-${surface}${card.chipKind === 'live' ? ' is-live' : ''}`, '', card.href, 'view');
    node.dataset.surface = surface;
    if (sample) node.appendChild(el('p', 's1-kicker', 'Sample'));
    const top = el('div', 'cal-card-top');
    top.appendChild(el('span', 's1-tier', card.tier));
    if (card.chip) {
        const chipClass = card.chipKind === 'live'
            ? 'cal-card-status-live'
            : card.chipKind === 'final'
                ? 'cal-card-status-done'
                : card.chipKind === 'scheduled'
                    ? 's1-chip-scheduled'
                    : 'cal-card-status-upcoming';
        top.appendChild(el('span', chipClass, card.chip));
    }
    node.appendChild(top);
    node.appendChild(el('span', 'cal-card-city', card.name));
    node.appendChild(el('span', 'cal-card-dates', card.dates));
    node.appendChild(el('span', `surface-pill ${surface}`, surface));
    if (card.nextLabel) node.appendChild(el('span', 's1-note', card.nextLabel));
    return node;
}

function renderTournament(host, model) {
    const tournament = model.tournament;
    host.appendChild(button('s1-back s1-hit', 'Back', 'back'));
    if (model.choice) {
        renderChoice(host, model.choice);
        return;
    }
    if (!tournament || tournament.missing) {
        host.appendChild(el('h1', 's1-title', 'Tournament'));
        host.appendChild(el('p', 's1-empty', 'Nothing to show for this tournament yet.'));
        host.appendChild(link('s1-hit', 'See schedule', hrefFor({
            ...currentRoute(),
            view: 'schedule',
            entityId: null,
            matchId: null,
            legacyEntity: false,
        }, location.pathname), 'view'));
        return;
    }
    if (model.sample) host.appendChild(el('p', 's1-kicker', 'Sample'));
    host.appendChild(el('h1', 's1-title', tournament.name));
    host.appendChild(el('p', 's1-note', `${tournament.tier} · ${tournament.surface} · ${tournament.dates}`));
    if (tournament.chip) host.appendChild(el('p', `s1-chip s1-chip-${tournament.chipKind}`, tournament.chip));
    const tabs = el('div', 's1-segment');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Tournament');
    tournament.tabs.forEach((tab) => {
        const node = button('s1-segment-btn s1-hit', tab.label, 'tab', { tab: tab.id });
        node.setAttribute('role', 'tab');
        node.setAttribute('aria-selected', String(tournament.tab === tab.id));
        if (tournament.tab === tab.id) node.classList.add('is-active');
        tabs.appendChild(node);
    });
    host.appendChild(tabs);
    if (tournament.tab !== 'draw') {
        const rounds = el('div', 's1-months');
        rounds.setAttribute('aria-label', 'Rounds');
        tournament.rounds.forEach((round) => {
            const node = button('s1-month s1-hit', round.label, 'round', { round: round.id });
            if (tournament.round === round.id) node.classList.add('is-active');
            rounds.appendChild(node);
        });
        host.appendChild(rounds);
        if (tournament.empty) host.appendChild(el('p', 's1-empty', tournament.empty));
        tournament.matches.forEach((row) => host.appendChild(renderMatch(row, model.sample)));
        return;
    }
    const drawHost = el('div', 's1-draw');
    drawHost.id = 's1Draw';
    host.appendChild(drawHost);
}

function renderChoice(host, choice) {
    host.appendChild(el('h1', 's1-title', choice.heading));
    (choice.choices || []).forEach((row) => {
        const item = el('div', 's1-choice');
        item.appendChild(link('s1-hit', row.name, row.href, 'view'));
        item.appendChild(el('p', 's1-note', row.tour));
        host.appendChild(item);
    });
}

function renderForm(host, label, form) {
    const wrap = el('div', 's1-form');
    wrap.appendChild(el('span', 's1-note', label));
    const strip = el('div', 's1-form-strip');
    (form || []).forEach((mark) => {
        const pill = el('span', mark === 'L' ? 's1-loss' : 's1-win', mark);
        pill.setAttribute('aria-label', mark === 'L' ? 'Sample loss' : 'Sample win');
        strip.appendChild(pill);
    });
    wrap.appendChild(strip);
    host.appendChild(wrap);
}

function renderPlayer(host, model) {
    const player = model.player;
    host.appendChild(button('s1-back s1-hit', 'Back', 'back'));
    if (model.choice) {
        renderChoice(host, model.choice);
        return;
    }
    if (!player || player.missing) {
        host.appendChild(el('h1', 's1-title', 'Player'));
        host.appendChild(el('p', 's1-empty', 'Nothing to show for this player yet.'));
        host.appendChild(link('s1-hit', 'See rankings', hrefFor({
            ...currentRoute(),
            view: 'rankings',
            entityId: null,
            matchId: null,
            legacyEntity: false,
        }, location.pathname), 'view'));
        return;
    }
    if (model.sample) host.appendChild(el('p', 's1-kicker', 'Sample'));
    const title = el('h1', 's1-title');
    const mark = rankingFlag(player.country);
    if (mark) {
        const flagEl = el('span', 's1-rank-flag', mark);
        flagEl.setAttribute('aria-hidden', 'true');
        title.appendChild(flagEl);
        title.appendChild(document.createTextNode(` ${player.name}`));
    } else {
        title.textContent = player.name;
    }
    host.appendChild(title);
    const moveDir = player.move && player.move.dir ? player.move.dir : 'flat';
    const move = el('p', `s1-move s1-move-${moveDir}`);
    const headerLine = playerHeaderLine(player);
    if (headerLine) move.textContent = headerLine;
    host.appendChild(move);
    const meta = [player.age].filter(Boolean).join(' · ');
    if (meta) host.appendChild(el('p', 's1-note', meta));
    if (player.next) {
        host.appendChild(el('h2', 's1-sub', 'Next match'));
        host.appendChild(renderMatch(player.next, model.sample));
    } else {
        host.appendChild(el('p', 's1-empty', 'No match is scheduled next.'));
    }
    if (!model.sample) return;
    renderForm(host, 'Sample form, last 10', player.form);
    host.appendChild(el('h2', 's1-sub', 'Sample surface record'));
    player.surfaces.forEach((line) => host.appendChild(el('p', 's1-record', line)));
    host.appendChild(el('h2', 's1-sub', 'Sample career curve'));
    host.appendChild(el('p', 's1-note', 'Sample career curve. Not a real player.'));
    const canvas = document.createElement('canvas');
    canvas.id = 's1Career';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Sample career curve of cumulative wins by age');
    host.appendChild(canvas);
    const table = el('table', 'rankings-table s1-career-table');
    const head = el('tr');
    head.appendChild(el('th', null, 'Age'));
    head.appendChild(el('th', null, 'Sample wins'));
    const thead = el('thead');
    thead.appendChild(head);
    table.appendChild(thead);
    const body = el('tbody');
    player.career.forEach((point) => {
        const tr = el('tr');
        tr.appendChild(el('td', null, String(point.age)));
        tr.appendChild(el('td', null, String(point.wins)));
        body.appendChild(tr);
    });
    table.appendChild(body);
    host.appendChild(table);
    host.appendChild(el('h2', 's1-sub', 'Recent sample results'));
    if (!player.recent.length) host.appendChild(el('p', 's1-empty', 'No results yet.'));
    player.recent.forEach((result) => host.appendChild(el('p', 's1-record', result.text)));
    host.appendChild(el('h2', 's1-sub', 'Sample head-to-head'));
    const h2h = el('div', 's1-h2h');
    h2h.id = 's1PlayerH2h';
    host.appendChild(h2h);
}

function rankingFlag(country) {
    if (!country || typeof globalThis.flag !== 'function') return '';
    const mark = globalThis.flag(country);
    return mark && mark !== '🏳' ? mark : '';
}

function renderRankings(host, model) {
    const rankings = model.rankings || {};
    const skip = el('a', 's1-skip', RANKINGS_SKIP);
    skip.href = '#s1RankingsEnd';
    host.appendChild(skip);
    host.appendChild(el('h1', 's1-title', 'Rankings'));
    renderTour(host, model);
    const tourGroup = host.querySelector('.s1-segment');
    if (tourGroup) tourGroup.classList.add('s1-rankings-tour');
    if (model.sample) host.appendChild(el('p', 's1-kicker', 'Sample rankings'));
    if (rankings.rankingDate) host.appendChild(el('p', 's1-note s1-rankings-date', rankings.rankingDate));
    if (rankings.status === 'loading' || rankings.loading) {
        host.appendChild(el('p', 's1-empty', rankings.loading || 'Loading rankings…'));
        const end = el('div');
        end.id = 's1RankingsEnd';
        host.appendChild(end);
        return;
    }
    if (rankings.status === 'error' || rankings.error) {
        host.appendChild(el('p', 's1-error', rankings.error || "Couldn't load rankings."));
        host.appendChild(button('error-retry-btn s1-hit', RANKINGS_RETRY, 'standings-retry'));
        const end = el('div');
        end.id = 's1RankingsEnd';
        host.appendChild(end);
        return;
    }
    if (rankingsTour !== model.tour) {
        rankingsTour = model.tour;
        rankingsVisible = STANDINGS_PAGE;
    }
    const table = el('table', 'rankings-table rankings-table--standings');
    table.id = 's1RankingsList';
    const head = el('tr');
    ['Rank', 'Player', 'Points'].forEach((label) => {
        const th = el('th', label === 'Points' ? 'num' : null, label);
        th.setAttribute('scope', 'col');
        head.appendChild(th);
    });
    const thead = el('thead');
    thead.appendChild(head);
    table.appendChild(thead);
    const body = el('tbody');
    const rows = rankings.rows || [];
    const visible = model.sample ? rows : rows.slice(0, rankingsVisible);
    visible.forEach((row) => {
        const tr = el('tr', 's1-rank-row');
        tr.appendChild(el('td', 'rank-num', row.rank));
        const name = el('td', 's1-rank-player');
        const line = el('div', 's1-rank-name');
        const mark = rankingFlag(row.country);
        if (mark) {
            const flagEl = el('span', 's1-rank-flag', mark);
            flagEl.setAttribute('aria-hidden', 'true');
            line.appendChild(flagEl);
        }
        line.appendChild(link('s1-hit s1-rank-link', row.name, row.href, 'view'));
        name.appendChild(line);
        const countryLabel = row.countryLabel || row.country;
        if (countryLabel) name.appendChild(el('span', 's1-note s1-rank-country', countryLabel));
        tr.appendChild(name);
        tr.appendChild(el('td', 'num', row.points));
        body.appendChild(tr);
    });
    table.appendChild(body);
    host.appendChild(table);
    if (!model.sample && rows.length > visible.length) {
        host.appendChild(button('s1-month s1-hit', RANKINGS_MORE, 'rankings-more'));
    }
    const end = el('div');
    end.id = 's1RankingsEnd';
    host.appendChild(end);
}

function boardState(account, route) {
    if (account.sampleSession) {
        if (route.picksEmpty) return emptyBoardState();
        if (!samplePicksState) samplePicksState = sampleBoard(Date.now());
        return samplePicksState;
    }
    return livePicks;
}

function storeBoard(account, next) {
    if (account.sampleSession) samplePicksState = next;
    else livePicks = next;
}

function picksView(account, route, data) {
    return presentPicks(boardState(account, route), {
        segment: route.board,
        mineFilter: route.mineFilter,
        now: Date.now(),
        timeZone: zone(),
        nextEvent: data ? nextPickEvent(data.tournaments, data.now || Date.now(), zone()) : null,
    });
}

function renderPicksScreen(host, account, route, data) {
    const presented = account.status === 'member' ? picksView(account, route, data) : {};
    renderPicks(host, {
        status: account.status,
        sampleNote: account.sampleNote,
        signedOutAfterSave: picksSignedOutAfterSave,
        ...presented,
    });
}

function renderMeScreen(host, account, route) {
    const record = account.status === 'member' ? picksView(account, route).meLine : '';
    renderMe(host, { ...meScreen(account), record }, accountActions());
}

function retryMine() {
    const account = accountFor(gateOpen(), currentRoute());
    if (account.status !== 'member' || account.sampleSession || !shouldFetchPicks(account)) {
        livePicks = { ...boardState(account, currentRoute()), phase: 'ready', openReady: true };
        pendingMineHeadingFocus = true;
        paint();
        return;
    }
    livePicks = { ...livePicks, phase: 'loading', loadError: '' };
    paint();
    reloadMineAndOpen().then((result) => {
        if (!liveAccount || liveAccount.status !== 'member' || picksSignedOutAfterSave) return;
        if (result.auth === 'signed-out') {
            liveAccount = blankAccount('signed-out');
            livePicks = idleBoard();
        } else if (result.auth === 'guest') {
            liveAccount = { ...blankAccount('guest'), displayName: (liveAccount && liveAccount.displayName) || '' };
            livePicks = idleBoard();
        } else if (result.openResult && result.openResult.ok && result.mineResult && result.mineResult.ok) {
            livePicks = {
                ...livePicks,
                phase: 'ready',
                loadError: '',
                openReady: true,
                open: attachMineConfidence(readOpenPayload(result.openResult.data), readMinePayload(result.mineResult.data)),
                pausedTours: readPausedTours(result.openResult.data),
                someHidden: readSomeHidden(result.openResult.data),
                mine: readMinePayload(result.mineResult.data),
                mineSummary: readMineSummary(result.mineResult.data),
            };
            pendingMineHeadingFocus = true;
        } else {
            livePicks = {
                ...livePicks,
                phase: 'error',
                loadError: NETWORK_ERROR,
                openReady: Boolean(result.openResult && result.openResult.ok),
                mine: result.mineResult && result.mineResult.ok ? readMinePayload(result.mineResult.data) : [],
                mineSummary: result.mineResult && result.mineResult.ok ? readMineSummary(result.mineResult.data) : null,
            };
        }
        paint();
    }).catch(() => {
        if (!liveAccount || liveAccount.status !== 'member' || picksSignedOutAfterSave) return;
        livePicks = { ...livePicks, phase: 'error', loadError: NETWORK_ERROR, openReady: false, mine: [], mineSummary: null };
        paint();
    });
}

function kickPicks(account) {
    if (!shouldFetchPicks(account)) return;
    if (livePicks.phase === 'loading' || livePicks.phase === 'ready' || livePicks.phase === 'error') return;
    livePicks = { ...livePicks, phase: 'loading' };
    loadMemberPicks().then((result) => {
        if (!liveAccount || liveAccount.status !== 'member' || picksSignedOutAfterSave) return;
        if (result.auth === 'signed-out') {
            liveAccount = blankAccount('signed-out');
            livePicks = idleBoard();
        } else if (result.auth === 'guest') {
            liveAccount = { ...blankAccount('guest'), displayName: (liveAccount && liveAccount.displayName) || '' };
            livePicks = idleBoard();
        } else if (result.state) {
            livePicks = {
                ...result.state,
                loadError: result.error ? NETWORK_ERROR : (result.state.loadError || ''),
            };
        } else {
            livePicks = { ...idleBoard(), phase: 'error', loadError: NETWORK_ERROR, openReady: false };
        }
        paint();
    }).catch(() => {
        if (!liveAccount || liveAccount.status !== 'member' || picksSignedOutAfterSave) return;
        livePicks = { ...idleBoard(), phase: 'error', loadError: NETWORK_ERROR, openReady: false };
        paint();
    });
}

function applyPickSave(pending, result) {
    if (!liveAccount || liveAccount.status !== 'member' || picksSignedOutAfterSave) return;
    const reduced = reducePicks(livePicks, actionFromSave(pending, result));
    if (reduced.state.auth === 'signed-out') {
        liveAccount = blankAccount('signed-out');
        livePicks = idleBoard();
        picksSignedOutAfterSave = true;
    } else if (reduced.state.auth === 'guest') {
        liveAccount = { ...blankAccount('guest'), displayName: (liveAccount && liveAccount.displayName) || '' };
        livePicks = idleBoard();
    } else {
        livePicks = reduced.state;
    }
    paint().then(() => {
        pendingPickFocus = null;
        pendingConfidenceFocus = null;
    });
}

function sendPickSave(pending) {
    const send = Object.prototype.hasOwnProperty.call(pending, 'confidence')
        ? savePick(pending.matchKey, pending.playerKey, pending.tour, undefined, pending.confidence)
        : savePick(pending.matchKey, pending.playerKey, pending.tour);
    send.then((result) => {
        applyPickSave(pending, result);
    }).catch(() => {
        if (!liveAccount || liveAccount.status !== 'member' || picksSignedOutAfterSave) return;
        livePicks = reducePicks(livePicks, actionFromSave(pending, { network: true, status: 0 })).state;
        paint().then(() => {
            pendingPickFocus = null;
            pendingConfidenceFocus = null;
        });
    });
}

function cancelConfidenceSave() {
    if (confidenceSaveTimer) {
        clearTimeout(confidenceSaveTimer);
        confidenceSaveTimer = null;
    }
    pendingConfidenceSave = null;
}

function submitPick(matchKey, playerKey) {
    const allowed = gateOpen();
    const route = currentRoute();
    const account = accountFor(allowed, route);
    if (account.status !== 'member' || !matchKey || !playerKey) return;
    cancelConfidenceSave();
    const next = reducePicks(boardState(account, route), { type: 'tap', matchKey, playerKey });
    storeBoard(account, next.state);
    const waiting = Boolean(next.request && !account.sampleSession && shouldFetchPicks(account));
    paint().then(() => {
        if (!waiting) pendingPickFocus = null;
    });
    if (!waiting) return;
    sendPickSave(next.request);
}

function submitConfidence(matchKey, confidence, debounce) {
    const allowed = gateOpen();
    const route = currentRoute();
    const account = accountFor(allowed, route);
    if (account.status !== 'member' || !matchKey) return;
    const nextValue = confidence == null ? null : clampConfidence(confidence);
    if (confidence != null && nextValue == null) return;
    const next = reducePicks(boardState(account, route), {
        type: 'confidence',
        matchKey,
        confidence: nextValue,
    });
    storeBoard(account, next.state);
    const waiting = Boolean(next.request && !account.sampleSession && shouldFetchPicks(account));
    paint().then(() => {
        if (!waiting) pendingConfidenceFocus = null;
    });
    if (!waiting) {
        cancelConfidenceSave();
        return;
    }
    const pending = next.request;
    if (!debounce) {
        cancelConfidenceSave();
        sendPickSave(pending);
        return;
    }
    pendingConfidenceSave = pending;
    if (confidenceSaveTimer) clearTimeout(confidenceSaveTimer);
    confidenceSaveTimer = setTimeout(() => {
        confidenceSaveTimer = null;
        const queued = pendingConfidenceSave;
        pendingConfidenceSave = null;
        if (queued) sendPickSave(queued);
    }, CONFIDENCE_SAVE_MS);
}

function submitConfidenceStep(matchKey, delta) {
    const allowed = gateOpen();
    const route = currentRoute();
    const account = accountFor(allowed, route);
    if (account.status !== 'member' || !matchKey) return;
    const match = (boardState(account, route).open || []).find((item) => item.matchKey === matchKey);
    if (!match) return;
    const nextValue = stepConfidence(match.confidence, delta);
    if (nextValue == null || nextValue === clampConfidence(match.confidence)) {
        pendingConfidenceFocus = null;
        return;
    }
    submitConfidence(matchKey, nextValue, true);
}

function pinFrame() {
    const rect = main.getBoundingClientRect();
    const tabs = document.querySelector('.s1-tabs');
    let insetBottom = 0;
    if (tabs && typeof getComputedStyle === 'function' && getComputedStyle(tabs).display !== 'none') {
        insetBottom = tabs.getBoundingClientRect().height;
    }
    return { top: rect.top, bottom: rect.bottom, insetBottom };
}

function refreshMinePin() {
    const screen = main.querySelector('.s1-screen');
    if (screen) syncMinePin(screen, pinFrame());
}

function armLockLabels(view) {
    if (view !== 'picks') {
        if (lockTimer) clearInterval(lockTimer);
        lockTimer = null;
        return;
    }
    if (lockTimer) return;
    lockTimer = setInterval(() => {
        if (document.hidden) return;
        if (currentRoute().view !== 'picks') return;
        paint();
    }, 30000);
}

function mountH2H(host, payload) {
    if (!host) return;
    clear(host);
    if (!payload) {
        host.appendChild(el('p', 's1-empty', 'No head-to-head.'));
        return;
    }
    if (window.TW && window.TW.H2HPresenter) {
        window.TW.H2HPresenter.mount(host, payload);
        return;
    }
    host.appendChild(el('p', null, `${payload.player1.name} vs ${payload.player2.name}`));
}

function mountDraw(model) {
    const host = document.getElementById('s1Draw');
    if (!host || !model.tournament || !model.tournament.draw) return;
    const draw = model.tournament.draw;
    if (window.TW && window.TW.DrawBracket) {
        try {
            const built = window.TW.DrawBracket(draw.rounds, draw.tour, draw.name, draw.year);
            host.appendChild(built.el);
            return;
        } catch (err) {
            host.appendChild(el('p', 's1-empty', 'Draw could not be drawn.'));
        }
    }
    model.tournament.matches.forEach((row) => host.appendChild(el('p', null, `${row.p1.name} vs ${row.p2.name}`)));
}

function mountCareer(points) {
    const canvas = document.getElementById('s1Career');
    if (!canvas || !window.Chart || !points || !points.length) return;
    if (careerChart) {
        careerChart.destroy();
        careerChart = null;
    }
    const ink = getComputedStyle(document.documentElement).getPropertyValue('--text-primary').trim() || '#141414';
    careerChart = new window.Chart(canvas, {
        type: 'line',
        data: {
            datasets: [{
                label: 'Sample wins',
                data: points.map((point) => ({ x: point.age, y: point.wins })),
                borderColor: ink,
                backgroundColor: 'transparent',
                pointRadius: 2,
                tension: 0,
            }],
        },
        options: {
            animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 200 },
            plugins: { legend: { display: false }, tooltip: { enabled: true } },
            scales: {
                x: { type: 'linear', title: { display: true, text: 'Years old', color: ink } },
                y: { title: { display: true, text: 'Sample wins', color: ink }, beginAtZero: true },
            },
        },
    });
}

function renderSheet(model) {
    const open = Boolean(model.sheet);
    sheet.hidden = !open;
    document.body.classList.toggle('s1-sheet-open', open);
    main.inert = open;
    const tabs = document.querySelector('.s1-tabs');
    const nav = document.getElementById('mainNav');
    if (tabs) tabs.inert = open;
    if (nav) nav.inert = open;
    if (!open) {
        if (lastSheetOpen) restoreFocus();
        lastSheetOpen = false;
        return;
    }
    clear(sheetBody);
    const data = model.sheet;
    sheetTitle.textContent = data.title;
    if (model.sample) sheetBody.appendChild(el('p', 's1-kicker', 'Sample'));
    const line = data.slotKind === 'time' ? data.timeText : data.detail;
    if (line) {
        sheetBody.appendChild(el('p', data.slotKind === 'scheduled' ? 's1-match-primary s1-time-muted' : 's1-match-primary', line));
    }
    if (data.asOfLine) sheetBody.appendChild(el('p', 's1-note s1-match-asof', data.asOfLine));
    if (data.slot) sheetBody.appendChild(el('p', `s1-slot s1-chip s1-chip-${chipModifier(data.slotKind)}`, data.slot));
    if (data.round) sheetBody.appendChild(el('p', 's1-note', data.round));
    [data.p1, data.p2].forEach((player, index) => {
        const block = el('div', 's1-sheet-player');
        const nameText = [player.name, player.rank].filter(Boolean).join(' ');
        const name = link('s1-hit s1-sheet-name', nameText, player.href, 'view');
        if ((index === 0 && data.winnerSide === 'p1') || (index === 1 && data.winnerSide === 'p2')) {
            name.classList.add('s1-name-winner');
        }
        block.appendChild(name);
        if (player.seed) block.appendChild(el('span', 's1-note', `Seed ${player.seed}`));
        if (model.sample) {
            renderForm(block, 'Sample form, last 10', index === 0 ? data.form1 : data.form2);
            const record = index === 0 ? data.surface1 : data.surface2;
            if (record) block.appendChild(el('p', 's1-record', record));
        }
        sheetBody.appendChild(block);
    });
    if (model.sample) {
        const h2h = el('div', 's1-h2h');
        h2h.id = 's1SheetH2h';
        sheetBody.appendChild(h2h);
        mountH2H(h2h, data.h2h);
    }
    const pick = button('s1-pick s1-hit', data.pickLabel, 'noop');
    pick.disabled = true;
    pick.setAttribute('aria-disabled', 'true');
    sheetBody.appendChild(pick);
    sheetBody.appendChild(el('p', 's1-note', 'Picks stay closed. No estimate is shown.'));
    if (!lastSheetOpen) {
        const close = document.getElementById('sheetClose');
        if (close) close.focus();
    }
    lastSheetOpen = true;
}

function restoreFocus() {
    if (!returnMatchId) return;
    const target = main.querySelector(`[data-match-id="${CSS.escape(returnMatchId)}"]`);
    returnMatchId = null;
    if (target) target.focus();
}

function highlightNav(model) {
    const active = model.view === 'tournament' ? 'schedule' : model.view;
    const route = currentRoute();
    document.querySelectorAll('[data-tab]').forEach((node) => {
        const viewName = node.dataset.tab;
        const on = viewName === active;
        node.href = hrefFor({
            ...route,
            view: viewName,
            entityId: null,
            matchId: null,
            tab: 'matches',
            round: 'all',
            segment: viewName === 'schedule' ? route.segment : null,
            month: viewName === 'schedule' ? route.month : null,
        }, location.pathname);
        node.classList.toggle('active', on);
        node.classList.toggle('is-active', on);
        if (on) node.setAttribute('aria-current', 'page');
        else node.removeAttribute('aria-current');
    });
}

async function shellData(allowed, route) {
    if (allowed) {
        const now = sampleModule ? Date.parse(sampleModule.SAMPLE_NOW) : Date.now();
        return loadShellData({
            allowed: true,
            state: route.state,
            dataset: sampleModule ? sampleModule.buildSampleDataset() : null,
            now,
        });
    }
    const force = liveForce;
    liveForce = false;
    if (!liveFeed || force) {
        const previous = liveFeed;
        try {
            const next = await loadLiveFeed({ now: Date.now() });
            if (next && next.ok && next.shell && !next.shell.neverHadData) {
                liveFeed = next;
            } else if (previous && previous.shell) {
                previous.shell.now = Date.now();
                liveFeed = previous;
            } else {
                liveFeed = next;
            }
        } catch (err) {
            if (previous && previous.shell) {
                previous.shell.now = Date.now();
                liveFeed = previous;
            } else {
                liveFeed = null;
            }
        }
    } else if (liveFeed.shell) {
        liveFeed.shell.now = Date.now();
    }
    if (liveFeed && liveFeed.shell) return liveFeed.shell;
    return loadShellData({ allowed: false, state: 'ready', dataset: null, now: Date.now() });
}

function armLiveRefresh(allowed) {
    if (allowed) {
        if (liveTimer) clearInterval(liveTimer);
        liveTimer = null;
        return;
    }
    if (liveTimer) return;
    liveTimer = setInterval(() => {
        if (document.hidden) return;
        const route = currentRoute();
        if (route.view === 'me' || route.view === 'picks' || route.view === 'matchup' || route.view === 'rankings') return;
        liveForce = true;
        if (liveFeed && liveFeed.shell) liveFeed.shell.now = Date.now();
        paint();
    }, LIVE_REFRESH_MS);
}

async function paint() {
    const token = paintToken + 1;
    paintToken = token;
    const allowed = gateOpen();
    const route = currentRoute();
    const account = accountFor(allowed, route);
    if (account.status === 'member' && (route.view === 'picks' || route.view === 'me')) kickPicks(account);
    if (!allowed && (route.view === 'rankings' || route.view === 'player')) {
        const snap = standingsSession.peek(route.tour);
        if (snap.status === 'idle') {
            standingsSession.load(route.tour).then(() => {
                const view = currentRoute().view;
                if (view === 'rankings' || view === 'player') paint();
            });
        }
    }
    if (!allowed && route.view !== 'rankings' && !liveFeed) {
        renderSkeleton();
    }
    const data = (!allowed && route.view === 'rankings')
        ? ((liveFeed && liveFeed.shell) || loadShellData({ allowed: false, state: 'ready', dataset: null, now: Date.now() }))
        : await shellData(allowed, route);
    if (token !== paintToken) return;
    const standings = (!allowed && (route.view === 'rankings' || route.view === 'player'))
        ? standingsSession.peek(route.tour)
        : null;
    let activeRoute = route;
    let choice = null;
    if (route.tourCase && !route.invalidEntity && route.entityId) {
        replaceLegacyHref(hrefFor(route, location.pathname));
    }
    if (route.legacyEntity) {
        const resolved = resolveLegacyEntity(route, data);
        if (resolved.status === 'replace') {
            replaceLegacyHref(resolved.href);
            activeRoute = resolved.route;
        } else if (resolved.status === 'choice') {
            choice = resolved;
        }
    }
    const model = buildView({
        data,
        route: activeRoute,
        now: data.now,
        timeZone: zone(),
        viewer: viewerFromSession(account),
        standings,
    });
    model.choice = choice;
    renderBanner(model);
    renderStale(model);
    if (careerChart) {
        careerChart.destroy();
        careerChart = null;
    }
    clear(main);
    main.removeAttribute('aria-busy');
    const screen = el('div', 's1-screen');
    screen.dataset.screen = model.view;
    if (model.view === 'today') renderToday(screen, model);
    else if (model.view === 'schedule') renderSchedule(screen, model);
    else if (model.view === 'tournament') renderTournament(screen, model);
    else if (model.view === 'player') renderPlayer(screen, model);
    else if (model.view === 'rankings') renderRankings(screen, model);
    else if (model.view === 'picks') renderPicksScreen(screen, account, route, data);
    else if (model.view === 'me') renderMeScreen(screen, account, route);
    else if (model.view === 'matchup') renderMatchupScreen(screen, route);
    main.appendChild(screen);
    if (pendingPickFocus && model.view === 'picks') {
        restorePickFocus(screen, pendingPickFocus.matchKey, pendingPickFocus.side);
    }
    if (pendingConfidenceFocus && model.view === 'picks') {
        restoreConfidenceFocus(screen, pendingConfidenceFocus.matchKey, pendingConfidenceFocus.target);
    }
    if (pendingMineChipFocus && model.view === 'picks') {
        restoreMineChipFocus(screen, pendingMineChipFocus);
    }
    if (pendingMineCard && model.view === 'picks') {
        const key = pendingMineCard;
        focusMineCard(screen, key).then((card) => {
            if (card && pendingMineCard === key) pendingMineCard = null;
        });
    }
    if (pendingMineHeadingFocus && model.view === 'picks') {
        const heading = screen.querySelector('#s1MineHeading');
        if (heading && typeof heading.focus === 'function') heading.focus();
        pendingMineHeadingFocus = false;
    }
    if (model.view === 'picks') markMineStripOverflow(screen);
    if (model.view === 'tournament' && model.tournament && !model.tournament.missing && model.tournament.tab === 'draw') {
        mountDraw(model);
    }
    if (model.view === 'player' && model.player && !model.player.missing) {
        mountCareer(model.player.career);
        mountH2H(document.getElementById('s1PlayerH2h'), model.player.h2h);
    }
    highlightNav(model);
    renderSheet(model);
    armLockLabels(model.view);
    refreshMinePin();
    if (model.view !== 'matchup') {
        document.title = model.sample ? 'TennisWorld — Sample preview' : 'TennisWorld';
    }
    armLiveRefresh(allowed);
}

function todayHref(route) {
    return hrefFor({
        ...route,
        view: 'today',
        entityId: null,
        matchId: null,
        pair: null,
        surface: 'all',
        span: 'career',
        mu: '',
    }, location.pathname);
}

function paintMatchup(root, route, result) {
    clear(root);
    const flag = typeof globalThis.flag === 'function' ? globalThis.flag : null;
    let model;
    if (!result) model = presentLoading();
    else if (result.missing || (route.pair && route.pair.invalid)) model = presentMissing();
    else if (result.status === 429) model = presentLimited(result.retryAfter);
    else if (!result.ok) model = presentError();
    else {
        model = presentMatchup(result.data, {
            a: route.pair && route.pair.a,
            b: route.pair && route.pair.b,
            surface: route.surface,
            span: route.span,
            upcoming: history.state && history.state.upcoming,
            flag,
        });
    }
    if (model.status === 'missing') model.backHref = todayHref(route);
    renderMatchup(root, model);
    applyShareTags(model, document);
}

function renderMatchupScreen(host, route) {
    host.appendChild(button('s1-back s1-hit', 'Back', 'back'));
    const root = el('div', 'mu');
    root.id = 'matchupRoot';
    host.appendChild(root);
    const token = matchupToken + 1;
    matchupToken = token;
    if (route.pair && route.pair.swapped) {
        const state = history.state || { tw: true, scrollY: main.scrollTop, navDepth: 0 };
        history.replaceState(state, '', hrefFor(route, location.pathname));
    }
    const key = route.pair && !route.pair.invalid ? `${route.pair.a}:${route.pair.b}:${route.mu || ''}` : '';
    if (!route.pair || route.pair.invalid) {
        paintMatchup(root, route, { ok: false, missing: true });
        return;
    }
    if (matchupCache && matchupCache.key === key) {
        paintMatchup(root, route, matchupCache.result);
        return;
    }
    paintMatchup(root, route, null);
    const load = gateOpen()
        ? import('./matchupFixtures.js').then((mod) => mod.fixtureResult(route))
        : loadMatchup(route.pair.a, route.pair.b, null, route.pair.tour || route.tour);
    load.then((result) => {
        if (token !== matchupToken) return;
        if (result && result.ok) matchupCache = { key, result };
        const node = document.getElementById('matchupRoot');
        if (!node) return;
        paintMatchup(node, currentRoute(), result);
    }).catch(() => {
        if (token !== matchupToken) return;
        const node = document.getElementById('matchupRoot');
        if (!node) return;
        paintMatchup(node, currentRoute(), { ok: false, status: 500 });
    });
}

function onClick(event) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const playerNode = event.target.closest('[data-open-player]');
    if (playerNode && safeId(playerNode.dataset.playerKey)) {
        event.preventDefault();
        const route = currentRoute();
        go({
            kind: 'view',
            route: {
                ...route,
                view: 'player',
                entityId: safeId(playerNode.dataset.playerKey),
                tour: playerNode.dataset.tour === 'WTA' || playerNode.dataset.tour === 'ATP'
                    ? playerNode.dataset.tour
                    : route.tour,
                matchId: null,
            },
        });
        return;
    }
    const drawCard = event.target.closest('.db-card[data-match-key]');
    if (drawCard && safeId(drawCard.dataset.matchKey)) {
        event.preventDefault();
        go({ kind: 'sheet', matchId: safeId(drawCard.dataset.matchKey) });
        return;
    }
    const actionNode = event.target.closest('[data-action]');
    const anchor = event.target.closest('a[data-nav]');
    if (!actionNode && !anchor) return;
    if (actionNode && actionNode.disabled) return;
    event.preventDefault();
    const route = currentRoute();
    if (actionNode) {
        const action = actionNode.dataset.action;
        if (action === 'retry') {
            liveForce = true;
            go({ kind: 'filter', patch: { state: 'ready' } });
            return;
        }
        if (action === 'segment') {
            go({ kind: 'filter', patch: { segment: actionNode.dataset.segment } });
            return;
        }
        if (action === 'month') {
            go({ kind: 'filter', patch: { month: actionNode.dataset.month || null } });
            return;
        }
        if (action === 'tab') {
            go({ kind: 'filter', patch: { tab: actionNode.dataset.tab, round: 'all' } });
            return;
        }
        if (action === 'round') {
            go({ kind: 'filter', patch: { round: actionNode.dataset.round || 'all' } });
            return;
        }
        if (action === 'tour') {
            rankingsVisible = STANDINGS_PAGE;
            go({ kind: 'filter', patch: { tour: actionNode.dataset.tour } });
            return;
        }
        if (action === 'standings-retry') {
            const tour = currentRoute().tour;
            standingsSession.load(tour, { force: true }).then(() => {
                if (currentRoute().view === 'rankings') paint();
            });
            paint();
            return;
        }
        if (action === 'rankings-more') {
            rankingsVisible += STANDINGS_PAGE;
            paint();
            return;
        }
        if (action === 'session') {
            go({ kind: 'filter', patch: { session: actionNode.dataset.session || null } });
            return;
        }
        if (action === 'board') {
            const board = actionNode.dataset.board;
            if (board === 'open' || board === 'mine' || board === 'leaders') {
                go({ kind: 'filter', patch: { board, mineFilter: board === 'mine' ? (route.mineFilter || '') : '' } });
            }
            return;
        }
        if (action === 'mine-filter') {
            const next = actionNode.dataset.mineFilter;
            const current = route.mineFilter || '';
            pendingMineChipFocus = next;
            go({ kind: 'filter', patch: { board: 'mine', mineFilter: current === next ? '' : next } });
            return;
        }
        if (action === 'mine-change') {
            pendingMineCard = actionNode.dataset.matchKey || '';
            go({ kind: 'filter', patch: { board: 'open', mineFilter: '' } });
            return;
        }
        if (action === 'mine-retry') {
            retryMine();
            return;
        }
        if (action === 'pick') {
            pendingPickFocus = {
                matchKey: actionNode.dataset.matchKey,
                side: actionNode.dataset.side,
            };
            submitPick(actionNode.dataset.matchKey, actionNode.dataset.playerKey);
            return;
        }
        if (action === 'confidence-chip') {
            const value = clampConfidence(Number(actionNode.dataset.confidence));
            pendingConfidenceFocus = {
                matchKey: actionNode.dataset.matchKey,
                target: value === 99 ? 'minus' : 'plus',
            };
            submitConfidence(actionNode.dataset.matchKey, Number(actionNode.dataset.confidence), false);
            return;
        }
        if (action === 'confidence-step') {
            pendingConfidenceFocus = {
                matchKey: actionNode.dataset.matchKey,
                target: Number(actionNode.dataset.delta) < 0 ? 'minus' : 'plus',
            };
            submitConfidenceStep(actionNode.dataset.matchKey, Number(actionNode.dataset.delta));
            return;
        }
        if (action === 'confidence-clear') {
            pendingConfidenceFocus = {
                matchKey: actionNode.dataset.matchKey,
                target: 'chip',
            };
            submitConfidence(actionNode.dataset.matchKey, null, false);
            return;
        }
        if (action === 'picks-retry') {
            livePicks = idleBoard();
            kickPicks(accountFor(gateOpen(), currentRoute()));
            paint();
            return;
        }
        if (action === 'matchup-surface') {
            go({ kind: 'filter', patch: { surface: actionNode.dataset.surface || 'all' } });
            return;
        }
        if (action === 'matchup-span') {
            go({ kind: 'filter', patch: { span: actionNode.dataset.span || 'career' } });
            return;
        }
        if (action === 'matchup-reset') {
            go({ kind: 'filter', patch: { surface: 'all' } });
            return;
        }
        if (action === 'matchup-retry') {
            matchupCache = null;
            paint();
            return;
        }
        if (action === 'close-sheet') {
            go({ kind: 'close-sheet', pushed: Boolean(history.state && history.state.pushed) });
            return;
        }
        if (action === 'back') {
            if (history.state && Number(history.state.navDepth) > 0) go({ kind: 'back' });
            else if (route.view === 'matchup') {
                go({ kind: 'view', route: { ...route, view: 'today', entityId: null, matchId: null, pair: null } });
            } else go({ kind: 'view', route: { ...route, view: 'schedule', entityId: null, matchId: null } });
        }
        return;
    }
    const next = parseLocation(new URL(anchor.href).pathname, new URL(anchor.href).search);
    next.fileMode = route.fileMode;
    if (route.sample) next.sample = true;
    if (anchor.dataset.nav === 'sheet') {
        go({ kind: 'sheet', matchId: anchor.dataset.matchId || next.matchId });
        return;
    }
    if (anchor.hasAttribute('data-mu-event')) {
        go({
            kind: 'view',
            route: next,
            upcoming: {
                event: anchor.dataset.muEvent || '',
                round: anchor.dataset.muRound || '',
                startLocal: anchor.dataset.muTime || '',
            },
        });
        return;
    }
    go({ kind: 'view', route: next });
}

function onKeydown(event) {
    if (event.key === 'Escape' && !sheet.hidden) {
        event.preventDefault();
        go({ kind: 'close-sheet', pushed: Boolean(history.state && history.state.pushed) });
        return;
    }
    if (event.key !== 'Tab' || sheet.hidden) return;
    const nodes = [...sheet.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])')]
        .filter((node) => !node.hasAttribute('disabled'));
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
}

function onTouch() {
    const grab = document.querySelector('.s1-sheet-grab');
    if (!grab) return;
    let startY = null;
    grab.addEventListener('touchstart', (event) => {
        startY = event.touches[0].clientY;
    }, { passive: true });
    grab.addEventListener('touchend', (event) => {
        if (startY == null) return;
        const delta = event.changedTouches[0].clientY - startY;
        startY = null;
        if (delta > 72 && window.innerWidth < 768 && !sheet.hidden) {
            go({ kind: 'close-sheet', pushed: Boolean(history.state && history.state.pushed) });
        }
    }, { passive: true });
}

document.body.addEventListener('click', onClick);
document.addEventListener('keydown', onKeydown);
window.addEventListener('popstate', () => {
    const y = history.state && typeof history.state.scrollY === 'number' ? history.state.scrollY : 0;
    paint().then(() => { main.scrollTop = y; });
});
main.addEventListener('scroll', () => {
    const state = history.state;
    refreshMinePin();
    if (!state || !state.tw) return;
    history.replaceState({ ...state, scrollY: main.scrollTop }, '');
}, { passive: true });
document.addEventListener('visibilitychange', () => {
    if (document.hidden || gateOpen()) return;
    liveForce = true;
    if (currentRoute().view === 'me' || currentRoute().view === 'picks' || currentRoute().view === 'matchup') {
        sessionStarted = false;
        startSession(false);
    }
    paint();
});

async function boot() {
    renderSkeleton();
    const allowed = gateOpen();
    try {
        await ensureSample(allowed);
    } catch (err) {
        sampleModule = null;
    }
    if (!history.state || !history.state.tw) {
        const route = currentRoute();
        history.replaceState({
            tw: true,
            scrollY: 0,
            sheet: Boolean(route.matchId),
            pushed: false,
            navDepth: 0,
        }, '', location.href);
    }
    paint();
    onTouch();
}

boot();
