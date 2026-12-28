// TennisWorld — TournamentCard component
// Builds a calendar tournament card with DOM nodes and textContent.

window.TW = window.TW || {};

TW.TournamentCard = function TournamentCard(t, meta) {
    const isLive = t.status === 'live';
    const isDone = t.status === 'completed';
    const surfaceRaw = String(t.surface || '').toLowerCase();
    const surfaceCls = surfaceRaw === 'clay' || surfaceRaw === 'grass' || surfaceRaw === 'hard' ? surfaceRaw : '';
    const catClass = String(meta.category || '').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');

    function formatDateShort(iso) {
        if (!iso) return '—';
        const d = new Date(iso + 'T00:00:00');
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
    function formatDateFull(iso) {
        if (!iso) return '—';
        const d = new Date(iso + 'T00:00:00');
        return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }

    const dateStr = t.startDate && t.endDate
        ? (t.startDate === t.endDate
            ? formatDateFull(t.startDate)
            : formatDateShort(t.startDate) + ' – ' + formatDateShort(t.endDate))
        : '—';

    const fullNameDisplay = meta.fullName !== meta.city ? meta.fullName : t.name;

    const card = document.createElement('div');
    card.className = 'cal-t-card' + (surfaceCls ? ' surface-' + surfaceCls : '') + (isLive ? ' is-live' : '');
    card.dataset.key = t.tournamentKey == null ? '' : String(t.tournamentKey);
    card.dataset.name = t.name == null ? '' : String(t.name);
    card.dataset.season = String(t.season || new Date().getFullYear());

    const top = document.createElement('div');
    top.className = 'cal-card-top';
    const badge = document.createElement('span');
    badge.className = 'cat-badge' + (catClass ? ' cat-' + catClass : '');
    badge.textContent = meta.category || '';
    top.appendChild(badge);

    const status = document.createElement('span');
    status.className = isLive ? 'cal-card-status-live' : isDone ? 'cal-card-status-done' : 'cal-card-status-upcoming';
    status.textContent = isLive ? '● Live' : isDone ? 'Completed' : 'Upcoming';
    top.appendChild(status);

    const star = document.createElement('button');
    star.type = 'button';
    const fav = typeof TW !== 'undefined' && TW.Favorites && typeof TW.Favorites.isTournament === 'function'
        ? TW.Favorites.isTournament(t.tournamentKey)
        : false;
    star.className = 'star-btn' + (fav ? ' is-fav' : '');
    star.dataset.favType = 'tournament';
    star.dataset.favId = t.tournamentKey == null ? '' : String(t.tournamentKey);
    star.dataset.favName = fullNameDisplay == null ? '' : String(fullNameDisplay);
    star.setAttribute('aria-label', fav ? 'Remove from favorites' : 'Add to favorites');
    star.setAttribute('aria-pressed', String(!!fav));
    star.title = fav ? 'Saved' : 'Save';
    star.textContent = fav ? '★' : '☆';
    top.appendChild(star);
    card.appendChild(top);

    const main = document.createElement('div');
    main.className = 'cal-card-main';
    const city = document.createElement('div');
    city.className = 'cal-card-city';
    city.textContent = String(meta.city || '') + (meta.flag ? ' ' + meta.flag : '');
    const full = document.createElement('div');
    full.className = 'cal-card-fullname';
    full.textContent = fullNameDisplay == null ? '' : String(fullNameDisplay);
    main.appendChild(city);
    main.appendChild(full);
    card.appendChild(main);

    const footer = document.createElement('div');
    footer.className = 'cal-card-footer';
    const dates = document.createElement('span');
    dates.className = 'cal-card-dates';
    dates.textContent = dateStr;
    const surface = document.createElement('span');
    surface.className = 'surface-pill' + (surfaceCls ? ' ' + surfaceCls : '');
    surface.textContent = t.surface == null ? '' : String(t.surface);
    footer.appendChild(dates);
    footer.appendChild(surface);
    card.appendChild(footer);

    let statsText = '';
    if (isLive && Number(t.live) > 0) {
        statsText = String(t.live) + ' live · ' + String(t.finished || 0) + ' played';
    } else if (Number(t.finished) > 0) {
        statsText = String(t.finished) + ' matches played';
    } else if (Number(t.upcoming) > 0) {
        statsText = String(t.upcoming) + ' scheduled';
    }
    if (statsText) {
        const stats = document.createElement('div');
        stats.className = 'cal-card-stats' + (isLive ? ' is-live' : '');
        stats.textContent = statsText;
        card.appendChild(stats);
    }

    const cta = document.createElement('div');
    cta.className = 'cal-card-cta';
    cta.textContent = 'View Full Draw';
    card.appendChild(cta);
    return card;
};
