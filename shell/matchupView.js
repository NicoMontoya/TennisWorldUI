// Matchup DOM. Every name, event, score, and stat is assigned with
// textContent. This file does not read the URL into the title.

import { MATCHUP_COPY, SPANS, SURFACES } from './matchup.js';

function el(doc, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null && text !== '') node.textContent = text;
    return node;
}

function button(doc, className, text, action, data) {
    const node = el(doc, 'button', className, text);
    node.type = 'button';
    node.setAttribute('data-action', action);
    if (data) {
        Object.keys(data).forEach((key) => node.setAttribute(`data-${key}`, data[key]));
    }
    return node;
}

function segments(doc, label, items, active, action, key) {
    const group = el(doc, 'div', 'mu-seg');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    items.forEach((item) => {
        const node = button(doc, item.id === active ? 'mu-seg-btn is-active' : 'mu-seg-btn', item.label, action, { [key]: item.id });
        node.setAttribute('aria-pressed', item.id === active ? 'true' : 'false');
        group.appendChild(node);
    });
    return group;
}

function skeleton(doc, host) {
    host.setAttribute('aria-busy', 'true');
    const head = el(doc, 'div', 'skeleton-block mu-skel mu-skel-head');
    head.setAttribute('aria-hidden', 'true');
    const record = el(doc, 'div', 'skeleton-block mu-skel mu-skel-record');
    record.setAttribute('aria-hidden', 'true');
    host.appendChild(head);
    host.appendChild(record);
    for (let i = 0; i < 6; i += 1) {
        const row = el(doc, 'div', 'skeleton-block mu-skel mu-skel-row');
        row.setAttribute('aria-hidden', 'true');
        host.appendChild(row);
    }
}

function names(doc, players) {
    const row = el(doc, 'div', 'mu-names');
    players.forEach((player, index) => {
        const side = el(doc, 'div', index === 1 ? 'mu-name mu-name-b' : 'mu-name');
        if (player.flag) side.appendChild(el(doc, 'span', 'mu-flag', player.flag));
        const who = el(doc, 'span', 'mu-who', player.name);
        side.appendChild(who);
        if (player.rank) side.appendChild(el(doc, 'span', 'mu-rank', player.rank));
        row.appendChild(side);
    });
    return row;
}

function recordBlock(doc, model) {
    const block = el(doc, 'section', 'mu-record');
    const head = el(doc, 'div', 'mu-record-names');
    model.players.forEach((player, index) => {
        const side = index === 0 ? 'a' : 'b';
        const node = el(doc, 'span', model.leader === side ? 'mu-leader' : 'mu-record-name', player.name);
        head.appendChild(node);
    });
    block.appendChild(head);
    if (model.recordText) block.appendChild(el(doc, 'p', 'mu-score', model.recordText));
    if (model.lastMet) block.appendChild(el(doc, 'p', 'mu-last', model.lastMet));
    if (model.splits && model.splits.length) {
        const bar = el(doc, 'div', 'mu-bar');
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', model.splits.map((split) => split.text).join(', '));
        model.splits.forEach((split) => {
            const seg = el(doc, 'span', `mu-bar-seg mu-bar-${split.id}`);
            seg.style.width = `${Math.round(split.share * 1000) / 10}%`;
            bar.appendChild(seg);
        });
        block.appendChild(bar);
        const labels = el(doc, 'div', 'mu-splits');
        model.splits.forEach((split) => labels.appendChild(el(doc, 'span', 'mu-split', split.text)));
        block.appendChild(labels);
    }
    if (model.recordAsOf) block.appendChild(el(doc, 'p', 'mu-asof', model.recordAsOf));
    return block;
}

function faceOff(doc, model) {
    const block = el(doc, 'section', 'mu-stats');
    if (model.tourNote) block.appendChild(el(doc, 'p', 'mu-tour-note', model.tourNote));
    const head = el(doc, 'div', 'mu-stat-head');
    head.appendChild(el(doc, 'span', 'mu-side-name', model.players[0].name));
    head.appendChild(el(doc, 'span', 'mu-side-gap', ''));
    head.appendChild(el(doc, 'span', 'mu-side-name mu-side-b', model.players[1].name));
    block.appendChild(head);
    const samples = el(doc, 'div', 'mu-samples');
    samples.appendChild(el(doc, 'span', 'mu-sample', model.aSample));
    samples.appendChild(el(doc, 'span', 'mu-side-gap', ''));
    samples.appendChild(el(doc, 'span', 'mu-sample mu-side-b', model.bSample));
    block.appendChild(samples);
    const table = el(doc, 'div', 'mu-table');
    (model.rows || []).forEach((row) => {
        const a = el(doc, 'span', row.aHi ? 'mu-val mu-hi' : 'mu-val', row.aText);
        const lab = el(doc, 'span', 'mu-lab', row.label);
        const b = el(doc, 'span', row.bHi ? 'mu-val mu-hi mu-val-b' : 'mu-val mu-val-b', row.bText);
        table.appendChild(a);
        table.appendChild(lab);
        table.appendChild(b);
    });
    block.appendChild(table);
    if (model.footer) block.appendChild(el(doc, 'p', 'mu-foot', model.footer));
    return block;
}

function meetings(doc, model) {
    const block = el(doc, 'section', 'mu-meetings');
    block.appendChild(el(doc, 'h2', 'mu-meet-title', 'Meetings'));
    const list = el(doc, 'ol', 'mu-meet-list');
    (model.meetings || []).forEach((meeting) => {
        const item = el(doc, 'li', 'mu-meet');
        item.appendChild(el(doc, 'span', 'mu-m-event', meeting.event));
        item.appendChild(el(doc, 'span', `mu-chip mu-chip-${meeting.surfaceId}`, meeting.surface));
        if (meeting.challenger) item.appendChild(el(doc, 'span', 'mu-challenger', 'Challenger'));
        if (meeting.round) item.appendChild(el(doc, 'span', 'mu-m-round', meeting.round));
        if (meeting.score) item.appendChild(el(doc, 'span', 'mu-m-score', meeting.score));
        if (meeting.winner) item.appendChild(el(doc, 'span', 'mu-m-winner', meeting.winner));
        if (meeting.noStats) item.appendChild(el(doc, 'span', 'mu-nostats', MATCHUP_COPY.noStatsTag));
        list.appendChild(item);
    });
    block.appendChild(list);
    return block;
}

export function renderMatchup(host, model, doc) {
    const documentRef = doc || (host && host.ownerDocument) || document;
    const state = model || { status: 'loading' };
    host.setAttribute('data-state', state.status || 'loading');
    if (state.mode) host.setAttribute('data-mode', state.mode);
    else host.removeAttribute('data-mode');
    if (state.status === 'loading') {
        skeleton(documentRef, host);
        return;
    }
    host.removeAttribute('aria-busy');
    if (state.status === 'missing') {
        host.appendChild(el(documentRef, 'h1', 'mu-title', state.message));
        const link = el(documentRef, 'a', 'mu-text-link s1-hit', state.backLabel);
        link.setAttribute('href', state.backHref || '/today');
        link.setAttribute('data-nav', 'view');
        host.appendChild(link);
        return;
    }
    if (state.status === 'error' || state.status === 'limited') {
        const note = el(documentRef, 'p', 'mu-status', state.message);
        note.setAttribute('role', 'alert');
        host.appendChild(note);
        if (state.status === 'error') {
            host.appendChild(button(documentRef, 'error-retry-btn s1-hit', state.retryLabel, 'matchup-retry'));
        }
        return;
    }

    const header = el(documentRef, 'header', 'mu-header');
    header.appendChild(names(documentRef, state.players || []));
    if (state.context) header.appendChild(el(documentRef, 'p', 'mu-context', state.context));
    host.appendChild(header);
    host.appendChild(recordBlock(documentRef, state));

    const lower = el(documentRef, 'div', 'mu-lower');
    const filters = el(documentRef, 'div', 'mu-filters');
    filters.appendChild(segments(documentRef, 'Surface', SURFACES, state.surface, 'matchup-surface', 'surface'));
    filters.appendChild(segments(documentRef, 'Time', SPANS, state.span, 'matchup-span', 'span'));
    lower.appendChild(filters);

    if (state.mode === 'empty' || state.mode === 'nostats' || state.mode === 'nohistory') {
        const note = el(documentRef, 'div', 'mu-note-block');
        note.appendChild(el(documentRef, 'p', 'mu-status', state.message));
        if (state.showAllSurfaces) {
            note.appendChild(button(documentRef, 'mu-text-btn s1-hit', MATCHUP_COPY.showAll, 'matchup-reset'));
        }
        lower.appendChild(note);
    }
    if (state.mode === 'never') {
        const note = el(documentRef, 'p', 'mu-status mu-never', state.message);
        lower.appendChild(note);
    }
    if (state.rows && state.rows.length && state.mode !== 'nostats' && state.mode !== 'empty') {
        lower.appendChild(faceOff(documentRef, state));
    }
    if (state.showMeetings) lower.appendChild(meetings(documentRef, state));
    if (state.showCredit) {
        const credit = el(documentRef, 'p', 'mu-credit');
        credit.appendChild(documentRef.createTextNode(state.creditBefore || ''));
        const link = el(documentRef, 'a', 'mu-credit-link', state.creditLicense || '');
        link.setAttribute('href', 'https://creativecommons.org/licenses/by-nc-sa/4.0/');
        link.setAttribute('rel', 'noopener noreferrer');
        credit.appendChild(link);
        credit.appendChild(documentRef.createTextNode('.'));
        host.appendChild(lower);
        host.appendChild(credit);
        return;
    }
    host.appendChild(lower);
}

export function applyShareTags(model, doc) {
    const documentRef = doc || document;
    const title = model && model.title ? model.title : 'TennisWorld';
    if (documentRef.title != null || documentRef === document) {
        documentRef.title = title;
    }
    const root = documentRef.querySelector ? documentRef : null;
    if (!root) return title;
    [
        ['property', 'og:title'],
        ['name', 'twitter:title'],
    ].forEach(([attr, value]) => {
        const node = root.querySelector(`meta[${attr}="${value}"]`);
        if (node) node.setAttribute('content', title);
    });
    const description = root.querySelector('meta[property="og:description"]');
    if (description) {
        const players = model && model.players;
        const named = players && players[0] && players[1] && players[0].name !== 'Player'
            ? `${players[0].name} vs ${players[1].name}. `
            : '';
        description.setAttribute('content', `${named}Head-to-head record and serve stats.`.trim());
    }
    return title;
}
