/* My games - static, dependency-free.
 *
 * Card-per-game, mobile first. One card per *game*, not per purchase: a title
 * owned on Steam and available through Game Pass is one card listing both.
 *
 * State lives in the URL hash so any view can be bookmarked or opened on a phone.
 */
(() => {
  'use strict';

  const STORE_CODE = {
    Steam: 'STEAM', Epic: 'EPIC', GOG: 'GOG', 'Ubisoft Connect': 'UPLAY',
    'EA app': 'EA_APP', 'Battle.net': 'BATTLENET', Xbox: 'XBOX', 'Xbox Game Pass': 'XBOX'
  };
  const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', xi: '11', xii: '12' };

  const GFN_RANK = { yes: 0, other: 1, no: 2, na: 3 };
  const SYNC_RANK = { auto: 0, mark: 1, 'claim+mark': 2 };

  const ACCESS_LABEL = {
    owned: 'Owned', gamepass: 'Game Pass', eaplay: 'EA Play',
    ubisoftplus: 'Ubisoft+', shared: 'Family share', unknown: 'Unknown'
  };

  /* Where a game actually launches - not which shop the licence came from.
   * Game Pass hands some titles to another launcher: the Microsoft Store build
   * of an EA Play or Ubisoft title is a thin stub that starts the EA app or
   * Ubisoft Connect. The pipeline writes `launcher`; older data is derived
   * from the store, the store package id and the publisher, in that order. */
  const SOURCE_LAUNCHER = {
    Steam: 'Steam', 'Steam Family Sharing': 'Steam', Epic: 'Epic', GOG: 'GOG',
    'itch.io': 'itch', Humble: 'Humble', 'Battle.net': 'Battle.net',
    'Riot Games': 'Riot', 'EA app': 'EA', Origin: 'EA',
    'Ubisoft Connect': 'Ubisoft', Xbox: 'Xbox', 'Xbox Game Pass': 'Xbox'
  };

  // Playnite game ids of Microsoft Store titles name the real package:
  // "Origin.OFR..."/"OFB-EAST:..." is an EA app offer, "Ubisoft.PC..." a
  // Ubisoft Connect one.
  const PACKAGE_LAUNCHER = [
    [/^(origin|ofb)[.:-]/i, 'EA'],
    [/^electronicarts/i, 'EA'],
    [/^ubisoft[.\-]/i, 'Ubisoft'],
    [/^blizzard/i, 'Battle.net'],
    [/^riot/i, 'Riot']
  ];

  const PUBLISHER_LAUNCHER = [
    [/electronic arts|\bea\b/i, 'EA'],
    [/ubisoft/i, 'Ubisoft'],
    [/blizzard/i, 'Battle.net'],
    [/riot games/i, 'Riot']
  ];

  function launcherOf(raw, kind) {
    if (raw.launcher) return raw.launcher;
    const store = raw.store || '';
    const msStore = kind === 'gp' || store === 'Xbox' || store === 'Xbox Game Pass';
    if (msStore) {
      const pkg = String(raw.gameId || '');
      for (const [re, name] of PACKAGE_LAUNCHER) if (re.test(pkg)) return name;
      const pub = [raw.publisher, ...asArray(raw.publishers)].filter(Boolean).join(' | ');
      for (const [re, name] of PUBLISHER_LAUNCHER) if (re.test(pub)) return name;
      return 'Xbox';
    }
    return SOURCE_LAUNCHER[store] || store || 'Unknown';
  }

  const $ = sel => document.querySelector(sel);
  const asArray = v => (v == null ? [] : Array.isArray(v) ? v : [v]);

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function normalize(s) {
    return String(s ?? '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(' ')
      .map(w => ROMAN[w] || w)
      .join(' ');
  }

  // Noise words mirror the module's ConvertTo-GfnKey. Used only for the loose
  // "is this title in the Game Pass catalogue?" test; card grouping stays exact.
  // The extras are catalogue SKU names rather than platform filler: a library
  // title like "Battlefield V" has to meet "Battlefield™ V Year 2 Edition".
  const NOISE = new Set([
    'the', 'standard', 'deluxe', 'ultimate', 'premium', 'definitive',
    'complete', 'enhanced', 'gold', 'legendary', 'digital', 'anniversary',
    'goty', 'game', 'of', 'year', 'special', 'collector', 'collectors',
    'remastered', 'remaster', 'edition', 'pc', 'windows', 'xbox', 'version',
    'preview', 'cross', 'gen', 'english', 'us',
    'revolution', 'hunter', 'maximum', 'launcher', 'play', 'ea'
  ]);

  // The Microsoft Store sometimes renames a product ("NEW MONOPOLY"), or carries
  // the subtitle Playnite drops ("Valiant Hearts: The Great War"), or a SKU word
  // that is not a genre of edition ("- Standalone", "- Elite Edition"). No fuzzy
  // rule separates those safely, so they are listed. Keys are post-normalisation.
  const TITLE_ALIAS = new Map([
    ['assassin s creed freedom cry standalone', 'assassin s creed freedom cry'],
    ['tom clancy s rainbow six siege elite', 'tom clancy s rainbow six siege'],
    ['valiant hearts great war', 'valiant hearts'],
    ['new monopoly', 'monopoly']
  ]);

  // Mirrors the module's ConvertTo-GroupKeyRaw: a trailing "for Windows"/"for PC"
  // is store filler, not part of a title.
  const gpKey = s => {
    const cleaned = String(s ?? '')
      .replace(/\s+for\s+(windows|pc)\b.*$/i, ' ')
      .replace(/\b(year|season)\s+\d+\b/gi, ' ')
      .replace(/\(\s*(19|20)\d\d\s*\)/g, ' ')
      .replace(/\b(19|20)\d\d\s+edition\b/gi, ' ');
    const key = normalize(cleaned).split(' ').filter(w => w && !NOISE.has(w)).join(' ');
    return TITLE_ALIAS.get(key) || key;
  };

  // Playnite/IGDB and the Microsoft Store name the same genre differently; one
  // filter should not list "Role-playing (RPG)", "Role playing" and "RPG".
  const GENRE_ALIAS = new Map([
    ['Role-playing (RPG)', 'RPG'], ['Role playing', 'RPG'],
    ['Simulator', 'Simulation'],
    ['Platform', 'Platformer'],
    ['Sport', 'Sports'],
    ['Action', 'Action & adventure'],
    ['Puzzle & trivia', 'Puzzle'],
    ['Quiz/Trivia', 'Puzzle'],
    ['Racing & flying', 'Racing'],
    ['Card & Board Game', 'Card & board'],
    ['Multi-player Online Battle Arena', 'MOBA'],
    // store taxonomy noise, not genres: drop
    ['Other', null], ['Utilities', null], ['Tools', null], ['Remaster', null],
    ['Free To Play', null]
  ]);
  const genreOf = (name) => (GENRE_ALIAS.has(name) ? GENRE_ALIAS.get(name) : name);

  const fmt = n => new Intl.NumberFormat().format(n);
  const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

  function ago(iso) {
    if (!iso) return '';
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    if (!isFinite(days)) return '';
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 30) return plural(days, 'day', 'days') + ' ago';
    if (days < 365) return plural(Math.floor(days / 30), 'month', 'months') + ' ago';
    return plural(Math.floor(days / 365), 'year', 'years') + ' ago';
  }

  /* Copy to clipboard, for the "Copy list" button. navigator.clipboard needs a
   * secure context (https://, localhost) and a live user gesture, so it is tried
   * only when it is actually available: awaiting a rejected promise first would
   * spend the gesture and break the fallback. The textarea path covers plain
   * http:// and file://. */
  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch { /* permission denied - fall through */ }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    // iOS only selects a textarea that is in the document and not display:none.
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;';
    document.body.appendChild(ta);
    const sel = document.getSelection();
    const previous = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    if (previous && sel) { sel.removeAllRanges(); sel.addRange(previous); }
    return ok;
  }

  // ------------------------------------------------------------------- state

  const state = {
    games: [], gamePass: [], meta: null,
    gfn: 'all', q: '', qRaw: '', genre: '', sort: 'community',
    stores: new Set(), access: 'all',
    shown: 0, list: []
  };

  const PAGE = 120;

  function readHash() {
    const p = new URLSearchParams(location.hash.replace(/^#/, ''));
    const gfn = p.get('gfn');
    if (['all', 'yes', 'no'].includes(gfn)) state.gfn = gfn;
    state.qRaw = p.get('q') || '';
    state.q = normalize(state.qRaw);
    state.genre = p.get('genre') || '';
    state.stores = new Set((p.get('stores') || '').split(',').filter(Boolean));
    const access = p.get('access');
    state.access = ['owned', 'gp'].includes(access) ? access : 'all';
    if (SORTS[p.get('sort')]) state.sort = p.get('sort');
    else state.sort = 'community';
  }

  // Every filter lives in the hash so a view can be bookmarked or sent to a
  // phone. Discrete changes push a history entry (Back undoes them); typing
  // only replaces, so a search does not bury the Back button.
  function writeHash(mode = 'replace') {
    const p = new URLSearchParams();
    if (state.gfn !== 'all') p.set('gfn', state.gfn);
    if (state.qRaw) p.set('q', state.qRaw);
    if (state.genre) p.set('genre', state.genre);
    if (state.stores.size) p.set('stores', [...state.stores].join(','));
    if (state.access !== 'all') p.set('access', state.access);
    if (state.sort !== 'community') p.set('sort', state.sort);
    const hash = p.toString();
    const url = hash ? '#' + hash : location.pathname;
    if (url === location.pathname + location.hash) return;
    if (mode === 'push') history.pushState(null, '', url);
    else history.replaceState(null, '', url);
  }

  // --------------------------------------------------------- merging routes

  // Playnite's Xbox plugin uses 9998-12-30 for "release date unknown"; a year
  // that far out must not render or win the "Newest" sort.
  function saneYear(iso) {
    const year = Number(String(iso || '').slice(0, 4));
    return year >= 1970 && year <= new Date().getFullYear() + 1;
  }

  function routeRank(e) {
    return (GFN_RANK[e.gfn] ?? 4) * 10 + (SYNC_RANK[e.sync] ?? 3);
  }

  // Data files written before the `sync` field existed: derive it.
  function syncOf(raw) {
    if (raw.sync !== undefined) return raw.sync || null;
    if (raw.gfn !== 'yes') return null;
    const stores = asArray(raw.gfnStores);
    const own = STORE_CODE[raw.store] || 'XBOX';
    if (!stores.includes(own) && stores.includes('EA_APP')) return 'claim+mark';
    if (raw.store === 'Epic') return 'mark';
    return 'auto';
  }

  function buildMerged(library, gamePass) {
    const groups = new Map();

    // Loose keys of everything in the Game Pass catalogue: a library licence
    // only counts as Game Pass if the title is actually in it.
    const gpKeys = new Set();
    for (const p of gamePass) {
      const k = gpKey(p.name);
      if (k) gpKeys.add(k);
    }

    const add = (raw, kind) => {
      if (!raw) return;
      // Editions and store suffixes (™, "(PC)", "Gold Edition", "Year 2") must
      // not split one game into two cards; the Playnite name is what is shown.
      // The publisher writes `group` (identity decided once, with groups.json
      // pins); gpKey keeps data written before that field existed working.
      const key = raw.group || gpKey(raw.name || '');
      if (!key) return;

      let group = groups.get(key);
      if (!group) {
        group = { key, name: raw.name, names: new Set(), entries: [] };
        groups.set(key, group);
      }
      if (raw.name) group.names.add(raw.name);

      const rawStore = raw.store || (kind === 'gp' ? 'Xbox' : '');
      group.entries.push({
        kind,
        name: raw.name || null,
        store: rawStore === 'Xbox Game Pass' ? 'Xbox' : rawStore,
        launcher: launcherOf(raw, kind),
        access: raw.access || (kind === 'gp' ? 'gamepass' : 'unknown'),
        gfn: raw.gfn || 'na',
        gfnStores: asArray(raw.gfnStores),
        gfnTitle: raw.gfnTitle || null,
        sync: syncOf(raw),
        genres: asArray(raw.genres),
        installed: !!raw.installed,
        favorite: !!raw.favorite,
        hidden: !!raw.hidden,
        critic: raw.criticScore ?? null,
        community: raw.communityScore ?? null,
        links: asArray(raw.links),
        releaseDate: raw.releaseDate || null,
        publisher: raw.publisher || null,
        categories: asArray(raw.genres),
        gameId: raw.gameId || null,
        id: raw.id
      });
    };

    library.forEach(g => add(g, 'lib'));
    gamePass.forEach(g => add(g, 'gp'));

    for (const group of groups.values()) {
      // entitlement flags, before losing routes get dropped
      group.hasGP = group.entries.some(e => e.kind === 'gp');
      // "On Game Pass" is a fact about the catalogue, not about the source name
      // or the access field: only a title in the catalogue gets the label.
      group.onGP = group.hasGP || gpKeys.has(gpKey(group.name));

      // "Mine" = a licence in one of your accounts that is NOT a Game Pass
      // entitlement. A Ubisoft Connect or EA app row whose access is "gamepass"
      // and whose title is in the catalogue is Game Pass, not ownership - that is
      // the whole reason it is in the library. The same row for a title that is
      // *not* in the catalogue is a licence you hold some other way (bought, or
      // another subscription), so it counts as yours: there is no third state,
      // and Everything always equals mine + Game Pass.
      group.mine = group.entries.some(e =>
        e.kind === 'lib' && !(e.access === 'gamepass' && group.onGP));

      // One chip per launcher, not per store name: a Steam copy and a Game
      // Pass copy of the same title run in different launchers, but an EA app
      // copy and its Game Pass twin run in the same one.
      const byLauncher = new Map();
      for (const e of group.entries) {
        const prev = byLauncher.get(e.launcher);
        if (!prev || routeRank(e) < routeRank(prev)) byLauncher.set(e.launcher, e);
      }

      // A Game Pass entry only counts as a route if it beats what you own.
      const candidates = [...byLauncher.values()];
      const libRoutes = candidates.filter(e => e.kind === 'lib').sort((a, b) => routeRank(a) - routeRank(b));
      const gpRoutes = candidates.filter(e => e.kind === 'gp').sort((a, b) => routeRank(a) - routeRank(b));
      const bestLib = libRoutes[0] || null;
      const keep = libRoutes.slice();
      for (const gp of gpRoutes) {
        if (!bestLib || routeRank(gp) < routeRank(bestLib)) keep.push(gp);
      }

      group.entries = keep.sort((a, b) => routeRank(a) - routeRank(b));
      group.best = group.entries[0];
      group.gfn = group.best.gfn;
      group.sync = group.best.gfn === 'yes' ? group.best.sync : null;
      group.genres = [...new Set(group.entries
        .flatMap(e => [...e.genres, ...e.categories])
        .map(genreOf)
        .filter(Boolean))];
      group.installed = group.entries.some(e => e.installed);
      group.favorite = group.entries.some(e => e.favorite);
      // Hidden in Playnite means hidden here too: a Game Pass catalogue row
      // must not resurrect a game you hid in your own library.
      const libEntries = group.entries.filter(e => e.kind === 'lib');
      group.hidden = libEntries.length
        ? libEntries.every(e => e.hidden)
        : group.entries.every(e => e.hidden);
      group.critic = group.entries.map(e => e.critic).find(v => v != null) ?? null;
      group.community = group.entries.map(e => e.community).find(v => v != null) ?? null;
      group.publisher = group.entries.map(e => e.publisher).find(Boolean) || null;
      group.releaseDate = group.entries.map(e => e.releaseDate).find(saneYear) || null;
      group.id = group.best.id;
      group.stores = [...new Set(group.entries.map(e => e.launcher))];
      // Every name the title is filed under, including routes that were dropped,
      // so "For Honor Standard" finds "For Honor".
      group.hay = normalize([
        ...group.names,
        ...group.entries.map(e => e.gfnTitle).filter(Boolean)
      ].join(' '));
    }

    return [...groups.values()];
  }

  // ---------------------------------------------------------------- filters

  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

  const SORTS = {
    name: byName,
    critic: (a, b) => (b.critic ?? -1) - (a.critic ?? -1) || byName(a, b),
    community: (a, b) => (b.community ?? -1) - (a.community ?? -1) || byName(a, b),
    year: (a, b) => String(b.releaseDate || '').localeCompare(String(a.releaseDate || '')) || byName(a, b)
  };

  // Every word has to be somewhere in the title: "witcher blood" finds
  // "The Witcher 3: Wild Hunt - Blood and Wine", "elt" finds "Elden Ring".
  function matchesQuery(g) {
    if (!state.q) return true;
    for (const token of state.q.split(' ')) {
      if (token && !g.hay.includes(token)) return false;
    }
    return true;
  }

  function matchesBasics(g, ignore = {}) {
    if (g.hidden) return false;
    if (!ignore.genre && state.genre && !g.genres.includes(state.genre)) return false;
    if (!ignore.stores && state.stores.size && !g.stores.some(s => state.stores.has(s))) return false;
    if (!ignore.access && state.access === 'owned' && !(g.mine && !g.onGP)) return false;
    if (!ignore.access && state.access === 'gp' && !(g.onGP && !g.mine)) return false;
    if (!ignore.q && !matchesQuery(g)) return false;
    return true;
  }

  function matchesGfn(g) {
    if (state.gfn === 'yes') return g.gfn === 'yes';
    if (state.gfn === 'no') return g.gfn !== 'yes';
    return true;
  }

  function filteredRows() {
    const rows = state.games.filter(g => matchesBasics(g) && matchesGfn(g));
    rows.sort(SORTS[state.sort] || SORTS.name);
    return rows;
  }

  function segmentCounts() {
    const base = state.games.filter(g => matchesBasics(g, { q: false }));
    const yes = base.filter(g => g.gfn === 'yes').length;
    return { all: base.length, yes, no: base.length - yes };
  }

  // Three disjoint views: everything, only-what-I-own, only-what-Game-Pass-adds.
  // A game that is both owned and in Game Pass belongs to neither of the narrow
  // two - it is already "mine", and it is not something Game Pass adds.
  const ACCESS_OPTION = { all: 'Everything', owned: 'Owned only', gp: 'Game Pass only' };

  function accessCounts() {
    const base = state.games.filter(g => !g.hidden && matchesBasics(g, { access: true }) && matchesGfn(g));
    return {
      all: base.length,
      owned: base.filter(g => g.mine && !g.onGP).length,
      gp: base.filter(g => g.onGP && !g.mine).length,
      both: base.filter(g => g.mine && g.onGP).length,
      neither: base.filter(g => !g.mine && !g.onGP).length
    };
  }

  // ------------------------------------------------------------------ cards

  // Every game resolves to the same destination, whatever store it came from:
  // MobyGames search - synopsis, screenshot galleries and tech specs (disk
  // space), which no store page gives consistently. The per-store link it
  // replaced opened a different site per licence, or a marketing homepage.
  function infoLink(g) {
    // A few Playnite titles carry invisible characters - the library has a
    // leading zero-width space on one name, and MobyGames finds nothing for it.
    const name = g.name.replace(/[\u200b-\u200f\u2060\ufeff]/g, '').trim();
    return 'https://www.mobygames.com/search/?q=' + encodeURIComponent(name);
  }

  function gfnStatus(g) {
    if (g.gfn === 'yes') return { text: 'On GFN', cls: 'ok' };
    if (g.gfn === 'other') return { text: 'Other store only', cls: 'warn' };
    if (g.gfn === 'na') return { text: 'Not streamable', cls: 'dim' };
    return { text: 'Not on GFN', cls: 'no' };
  }

  const statusChip = (text, cls, title) =>
    `<span class="status ${cls}"${title ? ` title="${esc(title)}"` : ''}><i aria-hidden="true"></i>${text}</span>`;

  function gfnAction(g) {
    if (g.sync === 'claim+mark') return { text: 'EA app first', cls: 'act' };
    if (g.sync === 'mark') return { text: 'mark in GFN', cls: 'act' };
    return null;
  }

  function scoreChip(label, value) {
    if (value == null) return '';
    const band = value >= 85 ? 'good' : value >= 70 ? 'mid' : 'low';
    return `<span class="score ${band}" title="${label} score out of 100"><span class="score-k">${label}</span><b>${value}</b></span>`;
  }

  // Game Pass is a second, independent fact: it says nothing about where the
  // game launches from (EA, Ubisoft, Xbox, ...), only that it is included.
  function accessChip(g) {
    if (g.onGP) {
      const e = g.entries.find(x => x.access === 'gamepass') || g.best;
      const via = !e ? ''
        : e.launcher === 'EA' ? ' \u2014 EA Play title, launches in the EA app'
          : e.launcher === 'Ubisoft' ? ' \u2014 launches in Ubisoft Connect'
            : e.launcher === 'Battle.net' ? ' \u2014 launches in Battle.net'
              : ' \u2014 launches in the Xbox app';
      return `<span class="access gp" title="Included with Game Pass${esc(via)}">Game Pass</span>`;
    }
    // `owned` and `unknown` (the source cannot say why you have it) add nothing.
    const e = g.entries.find(x => x.access && x.access !== 'owned' &&
      x.access !== 'gamepass' && x.access !== 'unknown');
    if (!e) return '';
    const label = ACCESS_LABEL[e.access] || e.access;
    return `<span class="access" title="${esc(label)}">${esc(label)}</span>`;
  }

  function card(g) {
    const status = gfnStatus(g);
    const action = gfnAction(g);
    const href = infoLink(g);

    const stores = g.entries.map(e => {
      const ok = e.gfn === 'yes' ? ' is-ok' : '';
      const title = e.gfn === 'yes' ? `Playable on GFN via ${asArray(e.gfnStores).join(', ')}`
        : e.gfn === 'other' ? 'On GeForce NOW for another store only'
          : e.gfn === 'no' ? 'Not on GeForce NOW' : 'Not streamable';
      return `<span class="store${ok}" title="${esc(title)}">${esc(e.launcher)}</span>`;
    }).join('') + accessChip(g);

    const facts = [];
    if (saneYear(g.releaseDate)) facts.push(String(g.releaseDate).slice(0, 4));

    const scores = [scoreChip('Critics', g.critic), scoreChip('Community', g.community)].join('');

    // Only the title is a link: the card holds chips and scores you may want to
    // select or tap without navigating.
    return `<article class="card">
      <h2 class="title"><a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(g.name)}<span class="sr-only"> - search MobyGames for this game (opens in a new tab)</span></a></h2>

      <div class="row split">
        <div class="stores">${stores}</div>
        ${scores ? `<div class="scores">${scores}</div>` : ''}
      </div>

      <div class="row split">
        <div class="statuses">
          ${statusChip(status.text, status.cls)}
          ${action ? statusChip(action.text, 'act', g.sync === 'claim+mark'
            ? 'Add it in the EA app, then mark it as owned in GeForce NOW'
            : 'Epic has no library sync in GeForce NOW: mark it as owned there') : ''}
        </div>
        <div class="facts">
          ${facts.map(esc).join(' · ')}
          ${g.installed ? '<span class="pill">installed</span>' : ''}
          ${g.favorite ? '<span class="pill fav" title="Favourite">★</span>' : ''}
        </div>
      </div>
    </article>`;
  }

  // ----------------------------------------------------------------- render

  function renderMore() {
    const slice = state.list.slice(state.shown, state.shown + PAGE);
    if (!slice.length) return;
    $('#cards').insertAdjacentHTML('beforeend', slice.map(card).join(''));
    state.shown += slice.length;
    const sentinel = $('#sentinel');
    if (sentinel) sentinel.hidden = state.shown >= state.list.length;
    else $('#cards').insertAdjacentHTML('beforeend', '<div id="sentinel"></div>');
  }

  let observer = null;

  function watchSentinel() {
    if (!('IntersectionObserver' in window)) {
      // no observer: just render everything
      while (state.shown < state.list.length) renderMore();
      return;
    }
    if (!observer) {
      observer = new IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting)) {
          renderMore();
          watchSentinel();
        }
      }, { rootMargin: '600px' });
    }
    const sentinel = $('#sentinel');
    if (sentinel) { observer.disconnect(); observer.observe(sentinel); }
  }

  function render(hashMode = 'replace') {
    const total = state.games.filter(g => !g.hidden).length;
    state.list = filteredRows();
    state.shown = 0;
    $('#cards').innerHTML = '';
    renderMore();
    watchSentinel();

    $('#count').textContent = state.list.length === total
      ? plural(state.list.length, 'game', 'games')
      : `${fmt(state.list.length)} of ${fmt(total)} games`;
    $('#export').disabled = state.list.length === 0;

    const filtering = !!(state.qRaw || state.stores.size || state.genre ||
      state.access !== 'all' || state.gfn !== 'all');
    $('#empty').hidden = state.list.length > 0;
    $('#empty-msg').textContent = filtering
      ? 'Nothing matches these filters.'
      : 'Nothing here yet - the library file is empty.';
    $('#empty-clear').hidden = !filtering;

    const counts = segmentCounts();
    document.querySelectorAll('.seg').forEach(seg => {
      const on = seg.dataset.gfn === state.gfn;
      seg.classList.toggle('is-active', on);
      seg.setAttribute('aria-pressed', String(on));
      seg.querySelector('.n').textContent = fmt(counts[seg.dataset.gfn]);
    });

    const acc = accessCounts();
    document.querySelectorAll('#access option').forEach(opt => {
      opt.textContent = `${ACCESS_OPTION[opt.value] || opt.value} (${fmt(acc[opt.value] ?? 0)})`;
    });
    // Everything = mine + Game Pass, so the only thing the two narrow views leave
    // out is what is both. Say it out loud, with a leading "+", so the arithmetic
    // is visible at a glance (nothing else can be missing).
    const rest = [];
    if (acc.both) rest.push(`+${fmt(acc.both)} you own that ${acc.both === 1 ? 'is' : 'are'} in Game Pass`);
    if (acc.neither) rest.push(`+${fmt(acc.neither)} with no licence and not in Game Pass`);
    const hint = $('#access-note');
    hint.hidden = rest.length === 0;
    hint.textContent = rest.length
      ? `${rest.join(' · ')} \u2014 only under Everything`
      : '';

    // recovery: matches exist, but the filters hide them
    const note = $('#note');
    const hiddenBy = state.q ? state.games.filter(g => matchesBasics(g, { q: false, genre: false, store: false }) && !matchesGfn(g)) : [];
    if (state.list.length === 0 && hiddenBy.length) {
      note.hidden = false;
      note.innerHTML = `${plural(hiddenBy.length, 'match', 'matches')} hidden by the current filter`;
    } else {
      note.hidden = true;
    }

    renderChips();
    writeHash(hashMode);
  }

  function renderControls() {
    const genres = new Map();
    const stores = new Map();
    for (const g of state.games) {
      if (g.hidden) continue;
      for (const genre of g.genres) genres.set(genre, (genres.get(genre) || 0) + 1);
      for (const s of g.stores) stores.set(s, (stores.get(s) || 0) + 1);
    }
    const alpha = (a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' });

    $('#genre').innerHTML = '<option value="">All genres</option>' +
      [...genres.entries()].sort(alpha)
        .map(([n, c]) => `<option value="${esc(n)}"${n === state.genre ? ' selected' : ''}>${esc(n)} (${c})</option>`).join('');

    $('#stores-list').innerHTML = [...stores.entries()].sort(alpha).map(([name, count]) => {
      const on = state.stores.has(name);
      return `<label class="opt">
        <input type="checkbox" value="${esc(name)}" ${on ? 'checked' : ''}>
        <span class="opt-name">${esc(name)}</span>
        <span class="opt-count">${fmt(count)}</span>
      </label>`;
    }).join('');

    syncFilterUI();
  }

  function syncFilterUI() {
    const btn = $('#stores-btn');
    btn.classList.toggle('is-on', state.stores.size > 0);
    btn.querySelector('.menu-count').textContent = state.stores.size ? `(${state.stores.size})` : '';
    $('#access').value = state.access;
    renderChips();
  }

  function renderChips() {
    const chips = [];
    if (state.qRaw) {
      chips.push(`<button class="chip" data-clear-q="1">“${esc(state.qRaw)}” <span aria-hidden="true">×</span></button>`);
    }
    for (const s of [...state.stores].sort((a, b) => a.localeCompare(b))) {
      chips.push(`<button class="chip" data-clear-store="${esc(s)}">${esc(s)} <span aria-hidden="true">×</span></button>`);
    }
    if (state.access !== 'all') {
      chips.push(`<button class="chip" data-clear-access="1">${ACCESS_OPTION[state.access] || state.access} <span aria-hidden="true">×</span></button>`);
    }
    if (state.genre) {
      chips.push(`<button class="chip" data-clear-genre="1">${esc(state.genre)} <span aria-hidden="true">×</span></button>`);
    }
    const el = $('#chips');
    el.hidden = chips.length === 0;
    el.innerHTML = chips.length
      ? chips.join('') + '<button class="chip chip-clear" data-clear-all="1">Clear all</button>'
      : '';
  }

  function clearAll() {
    state.q = '';
    state.qRaw = '';
    state.stores = new Set();
    state.access = 'all';
    state.genre = '';
    $('#q').value = '';
  }

  // Push the state back into the controls (Back/Forward, chips, Clear all).
  function applyStateToInputs() {
    $('#q').value = state.qRaw;
    $('#genre').value = state.genre;
    $('#access').value = state.access;
    $('#sort').value = state.sort;
    for (const box of document.querySelectorAll('#stores-list input[type=checkbox]')) {
      box.checked = state.stores.has(box.value);
    }
    syncFilterUI();
  }

  function bind() {
    $('#q').addEventListener('input', e => {
      state.qRaw = e.target.value;
      state.q = normalize(state.qRaw);
      clearTimeout(bind._t);
      bind._t = setTimeout(() => { render(); if (window.scrollY > 0) window.scrollTo(0, 0); }, 90);
    });

    document.querySelector('.segments').addEventListener('click', e => {
      const seg = e.target.closest('[data-gfn]');
      if (!seg || seg.dataset.gfn === state.gfn) return;
      state.gfn = seg.dataset.gfn;
      render('push');
    });

    $('#genre').addEventListener('change', e => { state.genre = e.target.value; syncFilterUI(); render('push'); });
    $('#access').addEventListener('change', e => { state.access = e.target.value; syncFilterUI(); render('push'); });
    $('#sort').addEventListener('change', e => { state.sort = e.target.value; render('push'); });

    // Copy the names of everything currently listed: every filter applied, in
    // the current sort order, and the whole list rather than the cards rendered
    // so far.
    const exportBtn = $('#export');
    exportBtn.addEventListener('click', async () => {
      const names = state.list.map(g => g.name);
      if (!names.length) return;
      const ok = await copyText(names.join('\n'));
      exportBtn.textContent = ok ? `Copied ${fmt(names.length)}` : 'Copy failed';
      clearTimeout(exportBtn._t);
      exportBtn._t = setTimeout(() => { exportBtn.textContent = 'Copy list'; }, 1500);
    });

    const pop = $('.menu-pop');
    const menuBtn = $('#stores-btn');
    const closeMenu = () => { pop.hidden = true; menuBtn.setAttribute('aria-expanded', 'false'); };

    menuBtn.addEventListener('click', e => {
      e.stopPropagation();
      pop.hidden = !pop.hidden;
      menuBtn.setAttribute('aria-expanded', String(!pop.hidden));
    });

    // The popover is anchored to a control that scrolls away; close it instead
    // of letting it float with no button above it.
    window.addEventListener('scroll', () => { if (!pop.hidden) closeMenu(); }, { passive: true });

    pop.addEventListener('click', e => {
      e.stopPropagation();
      const action = e.target.closest('[data-stores]');
      if (action) {
        const every = [...pop.querySelectorAll('input[type=checkbox]')].map(i => i.value);
        state.stores = new Set(action.dataset.stores === 'all' ? every : []);
        for (const box of pop.querySelectorAll('input[type=checkbox]')) {
          box.checked = state.stores.has(box.value);
        }
        syncFilterUI();
        render('push');
        return;
      }
      const box = e.target.closest('input[type=checkbox]');
      if (box) {
        box.checked ? state.stores.add(box.value) : state.stores.delete(box.value);
        syncFilterUI();
        render('push');
      }
    });

    document.addEventListener('click', closeMenu);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (!pop.hidden) {
        closeMenu();
        menuBtn.focus();
      }
    });

    $('#chips').addEventListener('click', e => {
      const chip = e.target.closest('button');
      if (!chip) return;
      if (chip.dataset.clearStore !== undefined) state.stores.delete(chip.dataset.clearStore);
      else if (chip.dataset.clearAccess) state.access = 'all';
      else if (chip.dataset.clearGenre) state.genre = '';
      else if (chip.dataset.clearQ) { state.q = ''; state.qRaw = ''; $('#q').value = ''; }
      else if (chip.dataset.clearAll) clearAll();
      renderControls();
      render('push');
    });

    $('#empty-clear').addEventListener('click', () => {
      clearAll();
      renderControls();
      render('push');
    });

    // Back/Forward (pushState) and hand-edited hashes both land here.
    const fromHash = () => { readHash(); applyStateToInputs(); render(); };
    window.addEventListener('popstate', fromHash);
    window.addEventListener('hashchange', fromHash);

    document.addEventListener('keydown', e => {
      if (e.key === '/' && document.activeElement !== $('#q')) { e.preventDefault(); $('#q').focus(); }
      if (e.key === 'Escape' && document.activeElement === $('#q')) {
        $('#q').value = ''; state.q = ''; state.qRaw = ''; render(); $('#q').blur();
      }
    });
  }

  // -------------------------------------------------------------------- boot

  async function boot() {
    const res = await fetch('data/games.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`data/games.json: HTTP ${res.status}`);
    const data = await res.json();

    state.meta = data;
    state.gamePass = data.gamePass || [];
    state.games = buildMerged(data.games || [], data.gamePass || []);

    readHash();

    const visible = state.games.filter(g => !g.hidden);
    const tv = visible.filter(g => g.gfn === 'yes').length;
    const never = visible.filter(g => g.gfn === 'na').length;
    $('#summary').textContent = `${fmt(visible.length)} games · ${fmt(tv)} on GeForce NOW`;

    $('#meta').textContent = `Updated ${ago(data.generatedAt)}` +
      (data.catalog ? ` · GeForce NOW ${data.catalog.country}, ${fmt(data.catalog.titles)} titles` : '') +
      (never ? ` · ${fmt(never)} from stores GFN never supports` : '');

    bind();
    renderControls();
    applyStateToInputs();
    render();
  }

  boot().catch(err => {
    $('#summary').textContent = 'Could not load data';
    $('#empty-msg').textContent = `${err.message} - reload to try again.`;
    $('#empty-clear').hidden = true;
    $('#empty').hidden = false;
    console.error(err);
  });
})();
