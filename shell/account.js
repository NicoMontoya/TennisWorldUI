// DOM for /me and /picks. User strings are assigned with textContent only.

import {
    CONFIDENCE_MAX,
    CONFIDENCE_MIN,
    PICK_SEGMENTS,
    PICKS_CONFIDENCE_ENABLED,
    PICKS_COPY,
    pointsLabel,
} from './picks.js';
import { GATE_COPY, guestLine } from './viewModel.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null && text !== '') node.textContent = text;
    return node;
}

function field(id, label, type, value, autocomplete, maxLength) {
    const wrap = el('div', 's1-field');
    const lab = el('label', 's1-label', label);
    lab.htmlFor = id;
    const input = document.createElement('input');
    input.id = id;
    input.className = 's1-input';
    input.type = type;
    input.value = value || '';
    input.autocomplete = autocomplete;
    if (maxLength) input.maxLength = maxLength;
    wrap.appendChild(lab);
    wrap.appendChild(input);
    return { wrap, input };
}

function errorLine(message) {
    if (!message) return null;
    const node = el('p', 's1-error', message);
    node.setAttribute('role', 'alert');
    return node;
}

function countdownLine(seconds) {
    if (!seconds) return null;
    const node = el('p', 's1-countdown', `Try again in ${seconds}s`);
    node.id = 's1Cooldown';
    return node;
}

function submitButton(label, model) {
    const button = el('button', 's1-pick s1-hit s1-auth-submit', label);
    button.type = 'submit';
    if (model.submitting) {
        const spin = el('span', 's1-spinner');
        spin.setAttribute('aria-hidden', 'true');
        button.appendChild(spin);
        button.setAttribute('aria-busy', 'true');
    }
    button.disabled = Boolean(model.submitting) || Number(model.cooldown) > 0;
    return button;
}

function bindInput(input, fn) {
    if (!fn) return;
    input.addEventListener('input', () => fn(input.value));
}

export function renderMe(host, model, actions = {}) {
    const state = model || {};
    host.appendChild(el('h1', 's1-title', GATE_COPY.meTitle));
    if (state.sampleNote) host.appendChild(el('p', 's1-kicker', state.sampleNote));

    if (state.pending && state.status === 'member') {
        const pending = el('div', 's1-account');
        pending.setAttribute('aria-busy', 'true');
        if (state.record) pending.appendChild(el('p', 's1-note', state.record));
        host.appendChild(pending);
        return;
    }

    if (state.status === 'guest') renderGuest(host, state, actions);
    else if (state.status === 'member' && !state.pending) renderMember(host, state, actions);
    else renderSignedOut(host, state, actions);
}

function renderSignedOut(host, model, actions) {
    const card = el('section', 's1-account');
    const tabs = el('div', 's1-auth-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Account');
    const inviteTab = tabButton(GATE_COPY.tabInvite, model.tab !== 'signin', () => actions.onTab && actions.onTab('invite'));
    const signTab = tabButton(GATE_COPY.tabSignIn, model.tab === 'signin', () => actions.onTab && actions.onTab('signin'));
    tabs.appendChild(inviteTab);
    tabs.appendChild(signTab);
    card.appendChild(tabs);

    if (model.tab === 'signin') card.appendChild(signInForm(model, actions));
    else card.appendChild(inviteForm(model, actions));
    host.appendChild(card);
}

function tabButton(label, selected, onClick) {
    const button = el('button', 's1-auth-tab s1-hit', label);
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', selected ? 'true' : 'false');
    if (selected) button.className += ' is-active';
    button.addEventListener('click', onClick);
    return button;
}

function inviteForm(model, actions) {
    const form = el('form', 's1-auth-form');
    form.noValidate = true;
    const fields = model.fields || {};
    const code = field('s1InviteCode', 'Invite code', 'text', fields.inviteCode, 'off', 80);
    const first = field('s1FirstName', 'First name', 'text', fields.firstName, 'given-name', 80);
    const email = field('s1Email', 'Email', 'email', fields.email, 'email', 254);
    const password = field('s1Password', 'Password', 'password', fields.password, 'new-password', 200);
    [code, first, email, password].forEach((item) => form.appendChild(item.wrap));
    bindInput(code.input, (value) => actions.onField && actions.onField('inviteCode', value));
    bindInput(first.input, (value) => actions.onField && actions.onField('firstName', value));
    bindInput(email.input, (value) => actions.onField && actions.onField('email', value));
    bindInput(password.input, (value) => actions.onField && actions.onField('password', value));
    const err = errorLine(model.error);
    if (err) form.appendChild(err);
    const count = countdownLine(model.cooldown);
    if (count) form.appendChild(count);
    form.appendChild(submitButton(GATE_COPY.join, model));
    form.appendChild(el('p', 's1-fine', GATE_COPY.inviteOnly));
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!actions.onJoin || model.submitting || model.cooldown > 0) return;
        actions.onJoin({
            inviteCode: code.input.value,
            firstName: first.input.value,
            email: email.input.value,
            password: password.input.value,
        });
    });
    return form;
}

function signInForm(model, actions) {
    const form = el('form', 's1-auth-form');
    form.noValidate = true;
    const fields = model.fields || {};
    const email = field('s1SignEmail', 'Email', 'email', fields.email, 'username', 254);
    const password = field('s1SignPassword', 'Password', 'password', fields.password, 'current-password', 200);
    form.appendChild(email.wrap);
    form.appendChild(password.wrap);
    bindInput(email.input, (value) => actions.onField && actions.onField('email', value));
    bindInput(password.input, (value) => actions.onField && actions.onField('password', value));
    const err = errorLine(model.error);
    if (err) form.appendChild(err);
    const count = countdownLine(model.cooldown);
    if (count) form.appendChild(count);
    form.appendChild(submitButton(GATE_COPY.tabSignIn, model));
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!actions.onLogin || model.submitting || model.cooldown > 0) return;
        actions.onLogin({
            email: email.input.value,
            password: password.input.value,
        });
    });
    return form;
}

function renderGuest(host, model, actions) {
    const card = el('section', 's1-account');
    card.appendChild(el('p', 's1-note', guestLine(model.displayName)));
    const form = el('form', 's1-auth-form');
    form.noValidate = true;
    const fields = model.fields || {};
    const code = field('s1RedeemCode', 'Invite code', 'text', fields.redeemCode, 'off', 80);
    form.appendChild(code.wrap);
    bindInput(code.input, (value) => actions.onField && actions.onField('redeemCode', value));
    const err = errorLine(model.error);
    if (err) form.appendChild(err);
    const count = countdownLine(model.cooldown);
    if (count) form.appendChild(count);
    form.appendChild(submitButton(GATE_COPY.redeem, model));
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!actions.onRedeem || model.submitting || model.cooldown > 0) return;
        actions.onRedeem({ inviteCode: code.input.value });
    });
    card.appendChild(form);
    host.appendChild(card);
}

function renderMember(host, model, actions) {
    const card = el('section', 's1-account');
    if (model.editing) {
        const form = el('form', 's1-auth-form');
        form.noValidate = true;
        const draft = model.draft != null ? model.draft : model.displayName;
        const name = field('s1DisplayNameInput', 'Display name', 'text', draft, 'nickname', 24);
        form.appendChild(name.wrap);
        const counter = el('p', 's1-counter', `${String(name.input.value).length}/24`);
        counter.id = 's1NameCount';
        form.appendChild(counter);
        name.input.addEventListener('input', () => {
            counter.textContent = `${name.input.value.length}/24`;
            if (actions.onDraft) actions.onDraft(name.input.value);
        });
        const err = errorLine(model.error);
        if (err) form.appendChild(err);
        const row = el('div', 's1-auth-row');
        const save = submitButton('Save', model);
        const cancel = el('button', 's1-secondary s1-hit', 'Cancel');
        cancel.type = 'button';
        cancel.addEventListener('click', () => actions.onCancelEdit && actions.onCancelEdit());
        row.appendChild(save);
        row.appendChild(cancel);
        form.appendChild(row);
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (!actions.onSaveName || model.submitting) return;
            actions.onSaveName(name.input.value);
        });
        card.appendChild(form);
    } else {
        const row = el('div', 's1-name-row');
        const name = el('p', 's1-identity', model.displayName || '');
        name.id = 's1DisplayName';
        const edit = el('button', 's1-secondary s1-hit', GATE_COPY.edit);
        edit.type = 'button';
        edit.addEventListener('click', () => actions.onEdit && actions.onEdit());
        row.appendChild(name);
        row.appendChild(edit);
        card.appendChild(row);
    }

    card.appendChild(el('h2', 's1-sub', GATE_COPY.followed));
    const follows = Array.isArray(model.follows) ? model.follows : [];
    if (!follows.length) card.appendChild(el('p', 's1-empty', 'No followed players.'));
    follows.forEach((favorite) => {
        card.appendChild(el('p', 's1-follow', favorite.name || ''));
    });
    if (model.record) card.appendChild(el('p', 's1-note', model.record));
    const signOut = el('button', 's1-secondary s1-hit', GATE_COPY.signOut);
    signOut.type = 'button';
    signOut.disabled = Boolean(model.submitting);
    signOut.addEventListener('click', () => actions.onSignOut && actions.onSignOut());
    card.appendChild(signOut);
    host.appendChild(card);
}

function setAttrs(node, attrs) {
    Object.keys(attrs).forEach((name) => node.setAttribute(name, attrs[name]));
}

function sideAria(side, name, locked, picked) {
    if (locked) return `Locked, ${side}, ${name}`;
    if (picked) return `Picked ${side}, ${name}`;
    return `${side}, ${name}`;
}

function renderSegments(segment) {
    const tabs = el('div', 's1-segment');
    setAttrs(tabs, { role: 'tablist', 'aria-label': 'Picks' });
    PICK_SEGMENTS.forEach((item) => {
        const selected = item.id === segment;
        const button = el('button', selected ? 's1-segment-btn s1-hit is-active' : 's1-segment-btn s1-hit', item.label);
        button.type = 'button';
        setAttrs(button, {
            role: 'tab',
            'aria-selected': selected ? 'true' : 'false',
            'data-action': 'board',
            'data-board': item.id,
        });
        tabs.appendChild(button);
    });
    return tabs;
}

function renderOpen(host, model) {
    if (model.loading) return;
    if (model.loadError) {
        host.appendChild(el('p', 's1-error', model.loadError));
        const retry = el('button', 's1-secondary s1-hit', PICKS_COPY.retry);
        retry.type = 'button';
        retry.setAttribute('data-action', 'picks-retry');
        host.appendChild(retry);
        return;
    }
    if (model.countingPauseNotice) {
        const pause = el('p', 's1-note', model.countingPauseNotice);
        pause.setAttribute('role', 'status');
        host.appendChild(pause);
    }
    if (model.openNotice) {
        const notice = el('p', 's1-note', model.openNotice);
        notice.setAttribute('role', 'status');
        host.appendChild(notice);
    }
    if (!model.groups || !model.groups.length) {
        if (model.someHiddenNotice) {
            const hidden = el('p', 's1-note', model.someHiddenNotice);
            hidden.setAttribute('role', 'status');
            host.appendChild(hidden);
        } else if (!model.openNotice) {
            host.appendChild(el('p', 's1-empty', model.emptyOpen || PICKS_COPY.emptyOpen));
        }
        return;
    }
    (model.groups || []).forEach((group) => {
        host.appendChild(el('h2', 's1-group-title', group.name || ''));
        (group.matches || []).forEach((match) => host.appendChild(renderMatchCard(match)));
    });
    if (model.someHiddenNotice) {
        const hidden = el('p', 's1-note', model.someHiddenNotice);
        hidden.setAttribute('role', 'status');
        host.appendChild(hidden);
    }
}

function renderMatchCard(match) {
    const card = el('article', match.locked ? 's1-pick-card is-locked' : 's1-pick-card');
    setAttrs(card, { 'data-match-key': match.matchKey });
    card.tabIndex = -1;
    card.appendChild(el('h3', 's1-pick-question', match.question || ''));
    if (match.eventLine) card.appendChild(el('p', 's1-pick-meta', match.eventLine));
    const sides = el('div', 's1-pick-sides');
    sides.appendChild(renderSide(match, {
        side: 'yes',
        label: PICKS_COPY.yes,
        key: match.playerAKey,
        name: match.playerAName,
        picked: Boolean(match.yesPicked),
        tinted: !match.yesPicked && !match.noPicked,
    }));
    const noWrap = el('div', 's1-pick-no');
    noWrap.appendChild(renderSide(match, {
        side: 'no',
        label: PICKS_COPY.no,
        key: match.playerBKey,
        name: match.playerBName,
        picked: Boolean(match.noPicked),
        tinted: false,
    }));
    if (match.noHint) noWrap.appendChild(el('p', 's1-pick-no-hint', match.noHint));
    sides.appendChild(noWrap);
    card.appendChild(sides);
    if (!match.locked && match.freePickLine) {
        card.appendChild(el('p', 's1-pick-free', match.freePickLine));
    }
    renderPriceSlot(card, match);
    renderConfidence(card, match);
    if (match.lockText) card.appendChild(el('p', 's1-pick-lock', match.lockText));
    if (match.h2hHref) {
        const h2h = el('a', 's1-h2h-link', 'Head-to-head \u203a');
        h2h.href = match.h2hHref;
        h2h.setAttribute('href', match.h2hHref);
        h2h.setAttribute('data-nav', 'view');
        card.appendChild(h2h);
    }
    if (match.error) {
        const error = el('p', 's1-error', match.error);
        error.setAttribute('role', 'alert');
        card.appendChild(error);
    }
    return card;
}

function renderPriceSlot(card, match) {
    // Invisible unless the server sent a price. Copy for a visible price is
    // not decided, so this slot stays empty even if a price field appears.
    if (match.price == null || match.price === '') return;
}

function renderConfidence(card, match) {
    if (!PICKS_CONFIDENCE_ENABLED || !match.confidence || match.confidence.kind === 'none') return;
    const box = el('div', 's1-pick-confidence');
    const view = match.confidence;
    if (view.kind === 'blank') {
        box.appendChild(el('p', 's1-pick-confidence-prompt', view.prompt || PICKS_COPY.howSure));
        const chips = el('div', 's1-pick-confidence-chips');
        (view.chips || []).forEach((chip) => {
            const button = el('button', 's1-pick-chip s1-hit', `${chip}%`);
            button.type = 'button';
            button.disabled = Boolean(match.locked);
            setAttrs(button, {
                'data-action': 'confidence-chip',
                'data-match-key': match.matchKey,
                'data-confidence': String(chip),
                'aria-pressed': 'false',
            });
            if (match.locked) button.setAttribute('aria-disabled', 'true');
            chips.appendChild(button);
        });
        box.appendChild(chips);
    } else if (view.kind === 'set') {
        const valueLine = el('p', 's1-pick-confidence-text', view.text || '');
        valueLine.setAttribute('aria-live', 'polite');
        box.appendChild(valueLine);
        const stepper = el('div', 's1-pick-confidence-step');
        const minus = el('button', 's1-pick-step s1-hit', '\u2212');
        minus.type = 'button';
        minus.disabled = Boolean(match.locked) || view.value <= CONFIDENCE_MIN;
        setAttrs(minus, {
            'data-action': 'confidence-step',
            'data-match-key': match.matchKey,
            'data-delta': '-1',
            'aria-label': 'Less sure',
        });
        const plus = el('button', 's1-pick-step s1-hit', '+');
        plus.type = 'button';
        plus.disabled = Boolean(match.locked) || view.value >= CONFIDENCE_MAX;
        setAttrs(plus, {
            'data-action': 'confidence-step',
            'data-match-key': match.matchKey,
            'data-delta': '1',
            'aria-label': 'More sure',
        });
        const clear = el('button', 's1-secondary s1-hit', PICKS_COPY.clearConfidence);
        clear.type = 'button';
        clear.disabled = Boolean(match.locked);
        setAttrs(clear, {
            'data-action': 'confidence-clear',
            'data-match-key': match.matchKey,
            'aria-label': 'Clear confidence',
        });
        stepper.appendChild(minus);
        stepper.appendChild(plus);
        stepper.appendChild(clear);
        box.appendChild(stepper);
    } else if (view.kind === 'locked') {
        box.appendChild(el('p', 's1-pick-confidence-text', view.text || ''));
    }
    card.appendChild(box);
}

function renderSide(match, side) {
    const picked = Boolean(side.picked);
    let className = 's1-pick-side s1-hit';
    if (side.side === 'yes') className += ' s1-pick-yes';
    else className += ' s1-pick-no-btn';
    if (picked) className += ' is-picked';
    else if (side.tinted) className += ' is-tinted';
    else className += ' is-neutral';
    const button = el('button', className, side.label);
    button.type = 'button';
    button.disabled = Boolean(match.locked);
    setAttrs(button, {
        'data-action': 'pick',
        'data-match-key': match.matchKey,
        'data-player-key': side.key,
        'data-side': side.side,
        'aria-label': sideAria(side.label, side.name || '', match.locked, picked),
        'aria-pressed': picked ? 'true' : 'false',
    });
    if (match.locked) button.setAttribute('aria-disabled', 'true');
    return button;
}

function renderMineStrip(mine) {
    const wrap = el('div', 's1-mine-strip-wrap');
    const strip = el('div', 's1-mine-strip');
    strip.setAttribute('role', 'toolbar');
    strip.setAttribute('aria-label', 'My picks filters');
    (mine.chips || []).forEach((chip) => {
        const button = el('button', 's1-mine-chip s1-hit', chip.label || '');
        button.type = 'button';
        button.setAttribute('aria-pressed', chip.pressed ? 'true' : 'false');
        button.setAttribute('data-action', 'mine-filter');
        button.setAttribute('data-mine-filter', chip.id);
        strip.appendChild(button);
    });
    wrap.appendChild(strip);
    if ((mine.chips || []).length > 3) wrap.className += ' is-scrollable';
    return wrap;
}

function renderMine(host, model) {
    const mine = model.mine || {};
    if (model.loadError && !mine.matchesError && !model.loading) {
        host.appendChild(el('p', 's1-error', model.loadError));
        const retry = el('button', 's1-secondary s1-hit', PICKS_COPY.retry);
        retry.type = 'button';
        retry.setAttribute('data-action', 'mine-retry');
        host.appendChild(retry);
        return;
    }
    const heading = el('h2', 's1-mine-heading', 'Your picks');
    heading.id = 's1MineHeading';
    heading.tabIndex = -1;
    host.appendChild(heading);
    host.appendChild(renderMineStrip(mine));
    if (mine.matchesError) {
        host.appendChild(el('p', 's1-error', mine.matchesError));
        const retry = el('button', 's1-secondary s1-hit', PICKS_COPY.retry);
        retry.type = 'button';
        retry.setAttribute('data-action', 'mine-retry');
        host.appendChild(retry);
        return;
    }
    if (mine.loadingText) {
        host.appendChild(el('p', 's1-empty', mine.loadingText));
        return;
    }
    if (mine.pauseNotice) {
        const pause = el('p', 's1-note', mine.pauseNotice);
        pause.setAttribute('role', 'status');
        host.appendChild(pause);
    }
    if (mine.showRecord) {
        const head = el('div', 's1-record-head');
        head.appendChild(el('p', 's1-record-score', mine.record || ''));
        head.appendChild(el('p', 's1-record-points', mine.points || ''));
        host.appendChild(head);
    }
    if (!mine.rows || !mine.rows.length) {
        host.appendChild(el('p', 's1-empty', mine.empty || PICKS_COPY.emptyMine));
        if (mine.seeOpen) {
            const see = el('button', 's1-secondary s1-hit', 'See open matches');
            see.type = 'button';
            see.setAttribute('data-action', 'board');
            see.setAttribute('data-board', 'open');
            host.appendChild(see);
        }
        return;
    }
    const list = el('ul', 's1-mine-list');
    (mine.rows || []).forEach((row) => {
        const item = el('li', `s1-mine-row is-${row.result || 'pending'}`);
        item.setAttribute('data-match-key', row.matchKey || '');
        const main = el('div', 's1-mine-main');
        main.appendChild(el('p', 's1-mine-question', row.question || row.names || ''));
        if (row.line) main.appendChild(el('p', 's1-mine-line', row.line));
        item.appendChild(main);
        if (row.change) {
            const change = el('a', 's1-mine-change', 'Change');
            change.href = '/picks';
            change.setAttribute('href', '/picks');
            change.setAttribute('data-nav', 'view');
            change.setAttribute('data-action', 'mine-change');
            change.setAttribute('data-match-key', row.matchKey || '');
            item.appendChild(change);
        } else {
            item.appendChild(el('p', row.paused ? 's1-mine-status is-paused' : 's1-mine-status', row.label || ''));
        }
        list.appendChild(item);
    });
    host.appendChild(list);
}

function fillBoardRow(node, row) {
    node.appendChild(el('span', 's1-board-rank', String(row.rank)));
    node.appendChild(el('span', 's1-board-name', row.displayName || ''));
    const score = el('span', 's1-board-score');
    score.appendChild(el('span', 's1-board-points', row.pointsLabel || pointsLabel(row.points)));
    if (row.accuracyLabel) score.appendChild(el('span', 's1-board-acc', row.accuracyLabel));
    node.appendChild(score);
}

function renderBoard(host, model) {
    const board = model.board || {};
    if (model.loading) return;
    if (model.loadError) {
        host.appendChild(el('p', 's1-error', model.loadError));
        return;
    }
    if (board.notice) {
        const notice = el('p', 's1-note', board.notice);
        notice.setAttribute('role', 'status');
        host.appendChild(notice);
        return;
    }
    if (!board.rows || !board.rows.length) {
        host.appendChild(el('p', 's1-empty', board.empty || PICKS_COPY.emptyBoard));
        return;
    }
    const list = el('ol', 's1-board-list');
    let mine = null;
    (board.rows || []).forEach((row) => {
        const item = el('li', row.mine ? 's1-board-row is-mine' : 's1-board-row');
        if (row.mine) {
            item.setAttribute('data-mine-row', '1');
            mine = row;
        }
        fillBoardRow(item, row);
        list.appendChild(item);
    });
    host.appendChild(list);
    if (mine) {
        const pin = el('div', 's1-board-pin');
        pin.hidden = true;
        setAttrs(pin, { 'data-pin': '1', 'aria-hidden': 'true' });
        fillBoardRow(pin, mine);
        host.appendChild(pin);
    }
}

export function syncMinePin(root, frame) {
    if (!root || typeof root.querySelector !== 'function') return;
    const pin = root.querySelector('[data-pin]');
    if (!pin) return;
    const row = root.querySelector('[data-mine-row]');
    if (!row || !frame || typeof row.getBoundingClientRect !== 'function') {
        pin.hidden = true;
        return;
    }
    const rect = row.getBoundingClientRect();
    const inset = Number(frame.insetBottom) || 0;
    const off = rect.top < frame.top || rect.bottom > frame.bottom - inset;
    pin.hidden = !(rect.height > 0 && off);
}

function confidenceButtons(root, matchKey) {
    const key = matchKey == null ? '' : String(matchKey);
    const buttons = root.querySelectorAll('button');
    const found = [];
    for (let i = 0; i < buttons.length; i += 1) {
        const btn = buttons[i];
        const data = btn && btn.dataset ? btn.dataset : {};
        if (data.matchKey === key) found.push(btn);
    }
    return found;
}

function focusConfidenceButton(btn) {
    if (btn && typeof btn.focus === 'function') btn.focus();
    return btn || null;
}

export function restoreConfidenceFocus(root, matchKey, target) {
    if (!root || typeof root.querySelectorAll !== 'function') return null;
    const key = matchKey == null ? '' : String(matchKey);
    if (!key) return null;
    const buttons = confidenceButtons(root, key);
    if (target === 'chip') {
        const chip = buttons.find((btn) => btn.dataset && btn.dataset.action === 'confidence-chip');
        return focusConfidenceButton(chip);
    }
    const which = target === 'minus' ? 'minus' : target === 'plus' ? 'plus' : '';
    if (!which) return null;
    const label = which === 'minus' ? 'Less sure' : 'More sure';
    const otherLabel = which === 'minus' ? 'More sure' : 'Less sure';
    const btn = buttons.find((item) => item.getAttribute && item.getAttribute('aria-label') === label);
    if (btn && !btn.disabled) return focusConfidenceButton(btn);
    const other = buttons.find((item) => item.getAttribute && item.getAttribute('aria-label') === otherLabel);
    if (other && !other.disabled) return focusConfidenceButton(other);
    return null;
}

function findMineCard(root, key) {
    if (!root || typeof root.querySelectorAll !== 'function' || !key) return null;
    const cards = root.querySelectorAll('article');
    for (let i = 0; i < cards.length; i += 1) {
        const card = cards[i];
        if (card && card.dataset && card.dataset.matchKey === key) return card;
    }
    return null;
}

function afterOpenRender() {
    if (typeof requestAnimationFrame !== 'function') return Promise.resolve();
    return new Promise((resolve) => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve());
        });
    });
}

export async function focusMineCard(root, matchKey) {
    const key = matchKey == null ? '' : String(matchKey);
    if (!key) return null;
    let card = findMineCard(root, key);
    await afterOpenRender();
    if (!card) card = findMineCard(root, key);
    if (!card) return null;
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (typeof card.scrollIntoView === 'function') {
        card.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    }
    if (typeof card.focus === 'function') card.focus({ preventScroll: true });
    return card;
}

export function markMineStripOverflow(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const wraps = root.querySelectorAll('.s1-mine-strip-wrap');
    for (let i = 0; i < wraps.length; i += 1) {
        const wrap = wraps[i];
        const strip = wrap.querySelector ? wrap.querySelector('.s1-mine-strip') : null;
        if (!strip) continue;
        const overflow = strip.scrollWidth > strip.clientWidth + 1;
        wrap.classList.toggle('is-scrollable', overflow);
    }
}

export function restorePickFocus(root, matchKey, side) {
    if (!root || typeof root.querySelectorAll !== 'function') return null;
    const key = matchKey == null ? '' : String(matchKey);
    const which = side == null ? '' : String(side);
    if (!key || !which) return null;
    const buttons = root.querySelectorAll('button');
    for (let i = 0; i < buttons.length; i += 1) {
        const btn = buttons[i];
        const data = btn && btn.dataset ? btn.dataset : {};
        if (data.matchKey === key && data.side === which) {
            if (typeof btn.focus === 'function') btn.focus();
            return btn;
        }
    }
    return null;
}

export function restoreMineChipFocus(root, filter) {
    if (!root || typeof root.querySelectorAll !== 'function') return null;
    const which = filter == null ? '' : String(filter);
    if (!which) return null;
    const buttons = root.querySelectorAll('button');
    for (let i = 0; i < buttons.length; i += 1) {
        const btn = buttons[i];
        const data = btn && btn.dataset ? btn.dataset : {};
        if (data.mineFilter === which) {
            if (typeof btn.focus === 'function') btn.focus();
            return btn;
        }
    }
    return null;
}

export function renderPicks(host, model) {
    const state = model || {};
    host.appendChild(el('h1', 's1-title', GATE_COPY.picksTitle));
    if (state.sampleNote) host.appendChild(el('p', 's1-kicker', state.sampleNote));
    if (state.status === 'member') {
        host.appendChild(renderSegments(state.segment || 'open'));
        if ((state.segment || 'open') === 'mine') renderMine(host, state);
        else if (state.segment === 'leaders') renderBoard(host, state);
        else renderOpen(host, state);
        return;
    }
    if (state.signedOutAfterSave) {
        const card = el('section', 's1-account s1-teaser');
        card.appendChild(el('p', 's1-teaser', "You're signed out. Sign in to save your pick."));
        const link = el('a', 's1-pick s1-hit', 'Sign in');
        link.href = '/me';
        link.setAttribute('href', '/me');
        link.setAttribute('data-nav', 'view');
        card.appendChild(link);
        host.appendChild(card);
        return;
    }
    const card = el('section', 's1-account s1-teaser');
    card.appendChild(el('p', 's1-teaser', GATE_COPY.teaser));
    const link = el('a', 's1-pick s1-hit', GATE_COPY.haveInvite);
    link.href = '/me';
    link.setAttribute('data-nav', 'view');
    card.appendChild(link);
    host.appendChild(card);
}
