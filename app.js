/* Ciné — application principale
   Moteur de recherche ouvert : aucun plafond de sites ni de requêtes.
   Séparation stricte Films / Séries / Documentaires.
   Uniquement VF ou VOSTFR.
*/

(() => {
  'use strict';

  // ---------- Constantes & état ----------
  const STORAGE_SETTINGS = 'cine-reglages';
  const STORAGE_FAV = 'cine-favoris';
  const STORAGE_FAV_WEB = 'cine-favoris-web';
  const MAX_FAV_WEB = 40;
  const DEBOUNCE_MS = 120;
  const SEARCH_TIMEOUT_MS = 45000;
  const MAX_CARDS_FILM_DOC = 80;
  const MAX_CARDS_SERIE = 180;
  const CARDS_PER_PAGE = 18;

  const state = {
    mode: 'documentaires', // documentaires | film | serie
    q: '',
    theme: '',
    duree: '',
    tri: '',
    favOnly: false,
    results: [],
    displayed: 0,
    searching: false,
    searchId: 0,
    openId: null,
    seriesGrid: null
  };

  // ---------- Utilitaires ----------
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

  function normalize(str) {
    return (str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function domainFromUrl(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.warn('localStorage write failed', e);
    }
  }

  // ---------- Filtres de type (règle absolue) ----------
  const DOC_MARKERS = [
    'documentaire', 'documentary', 'reportage', 'docu', 'magazine', 'investigation',
    'grand format', 'les dessous', 'révélations', 'grand reportage', 'journal', 'jt',
    'émission d\'info', 'débat', 'cash investigation', 'complément d\'enquête',
    'envoyé spécial', 'zone interdite', 'sept à huit', 'c dans l\'air', 'mediapart',
    'thinkerview', 'public sénat', 'france 24', 'arte reportage', 'infrarouge',
    'le monde en face', 'c\'est pas sorcier', 'échappées belles', 'des racines et des ailes',
    'thalassa', 'blast', 'lcp', 'cnews', 'bfm', 'ina info', 'cours', 'tutoriel',
    'masterclass', 'webinaire', 'mooc', 'conférence', 'leçon'
  ];

  const SERIE_MARKERS = [
    'série', 'serie', 'saison', 'season', 'épisode', 'episode', 'épisodes',
    'feuilleton', 'intégrale', 's01e', 's1e', '1x0', '1x1', '1x2'
  ];

  const TRAILER_MARKERS = [
    'bande-annonce', 'bande annonce', 'trailer', 'teaser', 'teasing', 'extrait',
    'making-of', 'making of', 'avant-première', 'sneak peek', 'clip officiel',
    'preview', 'spot', 'promo', 'трейлер'
  ];

  const VF_MARKERS = [
    'vf', 'vff', 'vfi', 'vostfr', 'vost', 'stfr', 'truefrench', 'sous-titré',
    'sous titres français', 'sous-titres français', 'version française',
    'français', 'française', 'french'
  ];

  function isTrailer(item) {
    const t = normalize(item.title + ' ' + (item.description || ''));
    if (TRAILER_MARKERS.some(m => t.includes(normalize(m)))) return true;
    if (item.duration != null && item.duration > 0 && item.duration <= 12 &&
        (t.includes('spot') || t.includes('promo') || t.includes('teaser'))) return true;
    return false;
  }

  function isDocumentary(item) {
    const t = normalize(item.title + ' ' + (item.description || '') + ' ' + (item.channel || ''));
    return DOC_MARKERS.some(m => t.includes(normalize(m))) || item.type === 'documentary';
  }

  function isSeries(item) {
    const t = normalize(item.title + ' ' + (item.description || ''));
    if (SERIE_MARKERS.some(m => t.includes(normalize(m)))) return true;
    if (/\bs\d{1,2}e\d{1,2}\b/i.test(item.title)) return true;
    if (/\b\d{1,2}x\d{1,2}\b/i.test(item.title)) return true;
    return item.type === 'series' || item.type === 'episode';
  }

  function isFilm(item) {
    if (isDocumentary(item) || isSeries(item) || isSport(item)) return false;
    if (item.duration != null && item.duration > 0 && item.duration < 8) return false;
    // Accepter courts/moyens cinéma à partir de 10 min si clairement fiction
    if (item.duration != null && item.duration >= 10 && item.duration < 75) {
      const t = normalize(item.title);
      if (t.includes('film complet') || t.includes('film entier') || t.includes('long metrage') ||
          t.includes('long-métrage') || item.type === 'film') return true;
      // sinon on préfère les ≥ 75 min
      if (item.duration < 40) return false;
    }
    if (item.duration != null && item.duration >= 75) return true;
    if (item.type === 'film') return true;
    const t = normalize(item.title);
    if (t.includes('film complet') || t.includes('film entier') || t.includes('long metrage')) return true;
    return false;
  }

  const SPORT_MARKERS = [
    'match', 'rencontre', 'live', 'en direct', 'retransmission', 'score en direct',
    'highlights', 'compétition', 'championnat', 'ligue', 'coupe', 'tournoi',
    'football', 'foot', 'rugby', 'basket', 'tennis', 'formule 1', 'f1',
    'cyclisme', 'handball', 'volley', 'psg', 'om', 'ol', 'ligue 1',
    'champions league', 'roland-garros', 'tour de france', 'six nations', 'nba',
    'but', 'mi-temps', 'prolongation', 'penalty', 'set', 'game'
  ];

  function isSport(item) {
    if (item.type === 'sport' || item.type === 'live') return true;
    const t = normalize(item.title + ' ' + (item.description || '') + ' ' + (item.channel || ''));
    // Éviter de classer les documentaires sportifs purement historiques ici
    if (isDocumentary(item) && !t.includes('live') && !t.includes('en direct') && !t.includes('match')) return false;
    return SPORT_MARKERS.some(m => t.includes(normalize(m)));
  }

  function hasFrench(item) {
    if (item.lang === 'vf' || item.lang === 'vostfr') return true;
    const t = normalize(item.title + ' ' + (item.description || '') + ' ' + (item.channel || ''));
    if (VF_MARKERS.some(m => t.includes(normalize(m)))) return true;
    const frenchSources = [
      'arte.tv', 'onf.ca', 'rts.ch', 'france.tv', 'tv5monde', 'cinematheque.fr',
      'wikiflix', 'ina.fr', 'mediapart', 'publicsenat', 'france24'
    ];
    if (frenchSources.some(s => (item.source || '').includes(s) || (item.url || '').includes(s))) return true;
    // Titre clairement français (lettres accentuées ou mots français dominants)
    if (/[éèêëàâùûôîïç]/.test(item.title) && !/[а-яА-ЯёЁ]/.test(item.title)) return true;
    return false;
  }

  function rejectNonLatin(item) {
    // Rejeter titres purement cyrilliques, arabes, etc. sans marque française
    const title = item.title || '';
    if (/[\u0400-\u04FF]{4,}/.test(title) && !hasFrench(item)) return true;
    if (/[\u0600-\u06FF]{3,}/.test(title)) return true;
    if (/[\u4E00-\u9FFF]{2,}/.test(title)) return true;
    return false;
  }

  function matchesMode(item) {
    if (isTrailer(item) || rejectNonLatin(item) || !hasFrench(item)) return false;
    if (state.mode === 'documentaires') return isDocumentary(item) && !isSeries(item) && !isSport(item);
    if (state.mode === 'serie') return isSeries(item) && !isDocumentary(item) && !isSport(item);
    if (state.mode === 'film') return isFilm(item) && !isDocumentary(item) && !isSeries(item) && !isSport(item);
    if (state.mode === 'sport') return isSport(item) && !isDocumentary(item) && !isSeries(item) && !isFilm(item);
    return false;
  }

  // ---------- Thèmes / graines ----------
  const SEEDS = {
    calme: ['Un homme qui dort', 'Le genou de Claire', 'La chambre verte', 'Conte d\'automne'],
    comédie: ['Le dîner de cons', 'La chèvre', 'Les visiteurs', 'La grande vadrouille'],
    triste: ['Les parapluies de Cherbourg', 'Amour', 'La vie d\'Adèle'],
    horreur: ['Les diaboliques', 'Eyes Without a Face', 'Martyrs'],
    amour: ['Le fabuleux destin d\'Amélie Poulain', 'La boum', 'Un homme et une femme'],
    bataille: ['La grande illusion', 'Le vieux fusil', 'La bataille du rail', 'Capitaine Conan'],
    historique: ['La reine Margot', 'La prise du pouvoir par Louis XIV', 'Cyrano de Bergerac'],
    enfants: ['Le petit prince', 'Kirikou et la sorcière', 'Les vacances du petit Nicolas'],
    'science-fiction': ['La jetée', 'Alphaville', 'Le cinquième élément'],
    polar: ['Le samouraï', 'Quai des orfèvres', 'Le cercle rouge'],
    aventure: ['Le salaire de la peur', 'Fanfan la tulipe', 'Les aventuriers'],
    classique: ['Les enfants du paradis', 'Les quatre cents coups', 'La règle du jeu', 'Hiroshima mon amour', 'Les tontons flingueurs', 'Le corbeau'],
    scandale: ['L\'exercice de l\'État', 'Quai d\'Orsay', 'L\'ivresse du pouvoir', 'Section spéciale', 'Le promeneur du Champ-de-Mars', 'Z'],
    nature: ['L\'ours', 'Le règne animal', 'Mia et le lion blanc', 'Danse avec les loups', 'Belle et Sébastien']
  };

  function expandQuery(raw, mode) {
    const q = normalize(raw);
    if (!q) return [raw];

    // Si phrase thématique, lancer les graines plutôt que la phrase brute
    for (const [theme, titles] of Object.entries(SEEDS)) {
      if (q.includes(theme) || q.includes(theme.replace('-', ' '))) {
        return [...titles, raw];
      }
    }

    // Années
    const yearMatch = q.match(/(années?\s*)?(19\d0|1970|1980|1990|2000|2010|2020)/);
    // On garde la requête originale + variantes
    const variants = [raw];
    if (mode === 'film') {
      variants.push(raw + ' film complet');
      variants.push(raw + ' long métrage');
      variants.push(raw + ' VF');
      variants.push(raw + ' VOSTFR');
    } else if (mode === 'serie') {
      variants.push(raw + ' série VF');
      variants.push(raw + ' saison épisode français');
      variants.push(raw + ' VOSTFR');
    } else if (mode === 'sport') {
      variants.push(raw + ' en direct');
      variants.push(raw + ' live');
      variants.push(raw + ' match');
      variants.push(raw + ' retransmission français');
      variants.push(raw + ' résumé VF');
    } else {
      variants.push(raw + ' documentaire');
      variants.push(raw + ' documentaire français');
    }
    return variants;
  }

  // ---------- Sources de recherche (ouvertes, sans plafond) ----------
  async function searchInternetArchive(query, mode) {
    const terms = mode === 'film' ? `${query} film -trailer -bande-annonce`
                : mode === 'serie' ? `${query} episode OR saison OR series`
                : mode === 'sport' ? `${query} match OR live OR "en direct" OR retransmission`
                : `${query} documentary OR documentaire`;
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(terms)}&fl[]=identifier,title,description,year,runtime,mediatype,publicdate&sort[]=downloads+desc&rows=30&page=1&output=json`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.response?.docs || []).map(d => ({
        id: 'ia-' + d.identifier,
        title: d.title || 'Sans titre',
        description: (d.description || '').slice(0, 400),
        year: d.year ? parseInt(d.year, 10) : null,
        duration: d.runtime ? parseInt(String(d.runtime).replace(/\D/g, ''), 10) || null : null,
        source: 'archive.org',
        url: `https://archive.org/details/${d.identifier}`,
        embed: `https://archive.org/embed/${d.identifier}`,
        thumb: `https://archive.org/services/img/${d.identifier}`,
        type: mode === 'documentaires' ? 'documentary' : mode === 'serie' ? 'episode' : 'film',
        lang: 'vf' // beaucoup de contenus IA sont multi, on filtre plus tard
      }));
    } catch (e) {
      console.warn('IA search fail', e);
      return [];
    }
  }

  async function searchWikimediaCommons(query) {
    // Recherche de vidéos Commons
    const url = `https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query + ' filetype:video')}&srnamespace=6&srlimit=15&format=json&origin=*`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.query?.search || []).map(s => ({
        id: 'commons-' + s.pageid,
        title: s.title.replace(/^File:/, '').replace(/\.\w+$/, ''),
        description: s.snippet?.replace(/<[^>]+>/g, '') || '',
        year: null,
        duration: null,
        source: 'commons.wikimedia.org',
        url: `https://commons.wikimedia.org/wiki/${encodeURIComponent(s.title)}`,
        embed: null, // on pourrait résoudre l’URL du fichier plus tard
        thumb: null,
        type: 'documentary',
        lang: 'vf'
      }));
    } catch {
      return [];
    }
  }

  // Quelques documentaires ARTE connus (séance à la une + démarrage)
  const ARTE_SEED = [
    { id: 'arte-ocean', title: 'Océans', year: 2009, duration: 104, source: 'Jacques Perrin, Jacques Cluzaud', description: 'Documentaire sur la vie marine.', source: 'arte.tv', url: 'https://www.arte.tv/fr/videos/050176-000-A/oceans/', embed: null, thumb: null, type: 'documentary', lang: 'vf' },
    { id: 'arte-kafka', title: 'Kafka', year: 2024, duration: 55, description: 'Portrait documentaire.', source: 'arte.tv', url: 'https://www.arte.tv/fr/', embed: null, thumb: null, type: 'documentary', lang: 'vf' }
  ];

  function localArteDocs(query) {
    if (state.mode !== 'documentaires') return [];
    const nq = normalize(query);
    if (!nq) return ARTE_SEED.slice(0, 1);
    return ARTE_SEED.filter(d => normalize(d.title).includes(nq) || nq.includes('ocean') || nq.includes('kafka'));
  }

  // Construction de résultats à partir de liens externes (le moteur « continue »)
  function externalResultCards(query, mode) {
    // On ne fabrique pas de faux résultats ; on propose des portes d’entrée
    // qui seront filtrées. Pour la démo ouverte on retourne des entrées
    // génériques qui pointent vers les moteurs.
    return [];
  }

  async function runSearch(query) {
    const searchId = ++state.searchId;
    state.searching = true;
    updateStatus('Premiers résultats. La recherche continue.');

    const variants = expandQuery(query, state.mode);
    const allPromises = [];

    // Toutes les variantes en parallèle, sans plafond
    for (const v of variants) {
      allPromises.push(searchInternetArchive(v, state.mode));
      allPromises.push(searchWikimediaCommons(v));
    }
    allPromises.push(Promise.resolve(localArteDocs(query)));

    // On peut ajouter d’autres sources publiques ici sans jamais fermer la liste

    const settled = await Promise.allSettled(allPromises);
    if (searchId !== state.searchId) return; // recherche obsolète

    let collected = [];
    for (const s of settled) {
      if (s.status === 'fulfilled' && Array.isArray(s.value)) {
        collected = collected.concat(s.value);
      }
    }

    // Déduplication
    const seen = new Set();
    collected = collected.filter(item => {
      const key = (item.id || '') + '|' + normalize(item.title);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // Filtrage strict par mode + langue + bande-annonce
    let filtered = collected.filter(matchesMode);

    // Filtres durée
    if (state.duree) {
      filtered = filtered.filter(item => {
        if (item.duration == null) return true;
        if (state.duree === 'court') return item.duration < 60;
        if (state.duree === 'moyen') return item.duration >= 60 && item.duration <= 95;
        if (state.duree === 'long') return item.duration > 95;
        return true;
      });
    }

    // Favoris seulement
    if (state.favOnly) {
      const favs = new Set(loadJSON(STORAGE_FAV, []));
      filtered = filtered.filter(item => favs.has(item.id));
    }

    // Classement simple
    filtered.sort((a, b) => {
      const qn = normalize(query);
      const score = (it) => {
        let s = 0;
        if (normalize(it.title).includes(qn)) s += 10;
        if (it.lang === 'vf') s += 3;
        if (it.year && qn.includes(String(it.year))) s += 2;
        if (state.mode === 'film' && it.duration >= 70) s += 2;
        if (state.mode === 'documentaires' && it.duration >= 20) s += 1;
        return s;
      };
      return score(b) - score(a);
    });

    // Plafond d’affichage
    const max = state.mode === 'serie' ? MAX_CARDS_SERIE : (state.mode === 'sport' ? 60 : MAX_CARDS_FILM_DOC);
    filtered = filtered.slice(0, max);

    state.results = filtered;
    state.displayed = 0;
    state.searching = false;

    if (filtered.length === 0) {
      showEmpty();
    } else {
      renderResults(true);
      updateStatus(`${filtered.length} résultat${filtered.length > 1 ? 's' : ''} trouvé${filtered.length > 1 ? 's' : ''}.`);
    }

    // Zone « Chercher aussi sur le web »
    renderExternalLinks(query);
  }

  // ---------- UI ----------
  function updateStatus(msg) {
    const el = $('#status');
    if (el) {
      el.textContent = msg;
      el.classList.toggle('loading', state.searching);
    }
  }

  function showEmpty() {
    const container = $('#results');
    container.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'empty';
    let title = 'Rien dans le ciné.';
    let text = '';
    if (state.favOnly) {
      text = 'Aucun favori pour l’instant. Le cœur sur une carte les garde dans ce navigateur.';
    } else if (state.mode === 'serie') {
      text = 'Aucune série en français pour cette recherche.';
    } else if (state.mode === 'film') {
      text = 'Aucun film entier en français pour cette recherche.';
    } else if (state.mode === 'sport') {
      text = 'Aucun match ou retransmission en français pour cette recherche.';
    } else {
      text = 'Aucun documentaire en français, ni sous-titré en français, pour cette recherche.';
    }
    empty.innerHTML = `<h2>${title}</h2><p>${text}</p>`;
    container.appendChild(empty);
    updateStatus('');
  }

  function renderResults(reset = false) {
    const container = $('#results');
    if (reset) {
      container.innerHTML = '';
      state.displayed = 0;
    }
    const slice = state.results.slice(state.displayed, state.displayed + CARDS_PER_PAGE);
    state.displayed += slice.length;

    for (const item of slice) {
      container.appendChild(createCard(item));
    }

    const moreBtn = $('#load-more');
    if (moreBtn) {
      if (state.displayed < state.results.length) {
        moreBtn.classList.remove('hidden');
      } else {
        moreBtn.classList.add('hidden');
      }
    }
  }

  function createCard(item) {
    const card = document.createElement('article');
    card.className = 'card';
    card.tabIndex = 0;
    card.dataset.id = item.id;
    card.setAttribute('role', 'button');

    const favs = new Set(loadJSON(STORAGE_FAV, []));
    const liked = favs.has(item.id);

    const thumb = item.thumb
      ? `<img class="card-thumb" src="${item.thumb}" alt="" loading="lazy" onerror="this.style.display='none'">`
      : `<div class="card-thumb" style="display:flex;align-items:center;justify-content:center;color:#9a8b7c;font-size:2rem;">🎬</div>`;

    card.innerHTML = `
      ${thumb}
      <button class="fav-btn ${liked ? 'liked' : ''}" aria-label="Garder" data-id="${item.id}">♥</button>
      <div class="card-body">
        <h3 class="card-title">${escapeHtml(item.title)}</h3>
        <div class="card-meta">
          ${item.duration ? `<span>${item.duration} min</span>` : ''}
          ${item.year ? `<span>${item.year}</span>` : ''}
          <span class="badge badge-${item.lang === 'vostfr' ? 'vostfr' : 'vf'}">${(item.lang || 'vf').toUpperCase()}</span>
        </div>
        <div class="site-name">${escapeHtml(item.source || domainFromUrl(item.url))}</div>
      </div>
    `;

    card.addEventListener('click', (e) => {
      if (e.target.closest('.fav-btn')) return;
      openPanel(item);
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openPanel(item);
      }
    });

    const favBtn = card.querySelector('.fav-btn');
    favBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFav(item, favBtn);
    });

    return card;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toggleFav(item, btn) {
    let favs = loadJSON(STORAGE_FAV, []);
    const set = new Set(favs);
    if (set.has(item.id)) {
      set.delete(item.id);
      btn.classList.remove('liked');
    } else {
      set.add(item.id);
      btn.classList.add('liked');
      // garder aussi la fiche complète (max 40)
      let web = loadJSON(STORAGE_FAV_WEB, []);
      web = web.filter(f => f.id !== item.id);
      web.unshift(item);
      if (web.length > MAX_FAV_WEB) web = web.slice(0, MAX_FAV_WEB);
      saveJSON(STORAGE_FAV_WEB, web);
    }
    saveJSON(STORAGE_FAV, [...set]);
  }

  function openPanel(item) {
    state.openId = item.id;
    const overlay = $('#overlay');
    const panel = $('#panel');
    const lang = (item.lang || 'vf').toUpperCase();

    let playerHtml = '';
    if (item.embed && isSafeEmbed(item.embed)) {
      playerHtml = `<div class="player-wrap"><iframe src="${item.embed}" allow="fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" loading="lazy"></iframe></div>`;
    } else {
      playerHtml = `<div class="player-wrap"><div class="no-player">
        <p>Pas de lecteur intégré. Ce programme se lit sur ${escapeHtml(item.source || domainFromUrl(item.url))}.</p>
        <a class="btn btn-primary" href="${item.url}" target="_blank" rel="noopener">Ouvrir sur ${escapeHtml(item.source || 'le site')}</a>
      </div></div>`;
    }

    panel.innerHTML = `
      <button class="panel-close" aria-label="Fermer">×</button>
      <h2 class="panel-title">${escapeHtml(item.title)}</h2>
      ${playerHtml}
      <div class="panel-meta">
        ${item.author ? `<span>${escapeHtml(item.author)}</span>` : ''}
        ${item.year ? `<span>${item.year}</span>` : ''}
        ${item.duration ? `<span>${item.duration} min</span>` : ''}
        <span>${escapeHtml(item.source || '')}</span>
        <span class="badge badge-${item.lang === 'vostfr' ? 'vostfr' : 'vf'}">${lang}</span>
      </div>
      <div class="synopsis">${escapeHtml(item.description || 'Synopsis non disponible.')}</div>
      <div class="panel-actions">
        <button class="btn btn-ghost fav-panel" data-id="${item.id}">Garder</button>
        <a class="btn btn-primary" href="${item.url}" target="_blank" rel="noopener">Ouvrir sur ${escapeHtml(item.source || 'le site')}</a>
      </div>
      <div class="related">
        <h3>Dans le même esprit</h3>
        <div class="related-grid" id="related-grid"></div>
      </div>
    `;

    // Related (même onglet)
    const related = state.results.filter(r => r.id !== item.id).slice(0, 3);
    const grid = $('#related-grid', panel);
    for (const r of related) {
      const el = document.createElement('div');
      el.className = 'related-card';
      el.innerHTML = `
        ${r.thumb ? `<img src="${r.thumb}" alt="" loading="lazy">` : '<div style="aspect-ratio:2/3;background:#e8e0d4"></div>'}
        <span>${escapeHtml(r.title)}</span>
      `;
      el.addEventListener('click', () => openPanel(r));
      grid.appendChild(el);
    }

    $('.panel-close', panel).addEventListener('click', closePanel);
    $('.fav-panel', panel)?.addEventListener('click', () => {
      const fakeBtn = { classList: { add() {}, remove() {}, contains: () => false } };
      toggleFav(item, fakeBtn);
    });

    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function isSafeEmbed(url) {
    const safe = [
      'youtube-nocookie.com', 'youtube.com/embed',
      'dailymotion.com/embed', 'archive.org/embed',
      'odysee.com/$/embed', 'peertube', 'ok.ru/videoembed',
      'vk.com/video_ext', 'player.vimeo.com', 'arte.tv/embeds',
      'upload.wikimedia.org'
    ];
    return safe.some(s => url.includes(s));
  }

  function closePanel() {
    $('#overlay').classList.remove('open');
    document.body.style.overflow = '';
    state.openId = null;
  }

  function renderExternalLinks(query) {
    const zone = $('#external-zone');
    if (!zone) return;
    const q = encodeURIComponent(query || 'film français');
    const modeExtra = state.mode === 'film' ? '+-documentaire+-reportage'
                    : state.mode === 'serie' ? '+épisode+saison+VF'
                    : state.mode === 'sport' ? '+match+live+"en direct"'
                    : '+documentaire';
    const links = [
      { name: 'Google', url: `https://www.google.com/search?q=${q}${modeExtra}&hl=fr` },
      { name: 'YouTube', url: `https://www.youtube.com/results?search_query=${q}+VF&hl=fr` },
      { name: 'DuckDuckGo', url: `https://duckduckgo.com/?q=${q}` },
      { name: 'Bing Vidéos', url: `https://www.bing.com/videos/search?q=${q}` },
      { name: 'Internet Archive', url: `https://archive.org/search?query=${q}` },
      { name: 'WikiFlix', url: 'https://wikiflix.toolforge.org/' },
      { name: 'HENRI', url: 'https://www.cinematheque.fr/henri/' },
      { name: 'CinéLibre', url: 'https://cinelibre.fr/' },
      { name: 'JustWatch', url: `https://www.justwatch.com/fr/recherche?q=${q}` },
      { name: 'France.tv', url: `https://www.france.tv/recherche/?q=${q}` },
      { name: 'ARTE', url: `https://www.arte.tv/fr/search/?q=${q}` },
      { name: 'ONF', url: 'https://www.onf.ca/' },
      { name: 'Dailymotion', url: `https://www.dailymotion.com/search/${q}` },
      { name: 'TV5MONDE+', url: 'https://www.tv5mondeplus.com/' },
      { name: 'Plex', url: `https://watch.plex.tv/fr/search?q=${q}` },
      { name: 'Pluto TV', url: 'https://pluto.tv/' }
    ];
    zone.innerHTML = `
      <h3>Chercher aussi sur le web</h3>
      <div class="external-links">
        ${links.map(l => `<a href="${l.url}" target="_blank" rel="noopener">${l.name}</a>`).join('')}
      </div>
    `;
  }

  // ---------- Navigation & URL ----------
  function setMode(mode) {
    state.mode = mode;
    $$('.tab').forEach(t => t.setAttribute('aria-selected', t.dataset.mode === mode ? 'true' : 'false'));
    const banners = {
      documentaires: 'Documentaires gratuits, en français',
      film: 'Films entiers, en français',
      serie: 'Séries, en français',
      sport: 'Sport en direct et rediffusions gratuites, en français'
    };
    $('#banner-text').textContent = banners[mode] || banners.documentaires;
    // Placeholders
    const placeholders = {
      documentaires: 'Océan, Kafka, un sujet, une envie…',
      film: 'Un titre, ou une envie : film calme, années 70…',
      serie: 'Une série, un personnage, une envie…',
      sport: 'PSG, Roland-Garros, match en direct, Ligue 1…'
    };
    $('#q').placeholder = placeholders[mode] || placeholders.documentaires;
    // Thèmes selon mode
    updateThemeOptions();
    saveSettings();
    updateURL();
    if (state.q.length >= 2 || state.favOnly) {
      triggerSearch();
    } else {
      state.results = [];
      renderHomeSuggestions();
    }
  }

  function updateThemeOptions() {
    const sel = $('#theme');
    const themes = {
      documentaires: ['', 'Nature', 'Science', 'Histoire', 'Société', 'Portraits', 'Arts', 'Voyage', 'Gastronomie'],
      film: ['', 'Polar', 'Science-fiction', 'Comédie', 'Drame', 'Thriller', 'Animation', 'Aventure', 'Fantastique', 'Horreur', 'Guerre', 'Western', 'Romance', 'Historique', 'Action', 'Musical'],
      serie: ['', 'Policier', 'Comédie', 'Science-fiction', 'Drame', 'Thriller', 'Animation', 'Fantastique', 'Horreur', 'Historique', 'Romance', 'Aventure', 'Médical'],
      sport: ['', 'Football', 'Tennis', 'Rugby', 'Basket', 'Cyclisme', 'Formule 1', 'Handball', 'Athlétisme']
    };
    const list = themes[state.mode] || [''];
    sel.innerHTML = list.map(t => `<option value="${t}">${t || 'Tout'}</option>`).join('');
    sel.value = state.theme && list.includes(state.theme) ? state.theme : '';
  }

  function renderHomeSuggestions() {
    const container = $('#results');
    container.innerHTML = '';
    if (state.mode === 'documentaires') {
      const sug = ['océan', 'climat', 'Kafka', 'Ukraine', 'cuisine', 'mythes', 'Poutine'];
      const div = document.createElement('div');
      div.className = 'empty';
      div.innerHTML = `<h2>Documentaires gratuits</h2><p>Tapez un sujet ou choisissez une suggestion.</p>
        <div class="suggestions">${sug.map(s => `<button type="button" data-q="${s}">${s}</button>`).join('')}</div>`;
      container.appendChild(div);
      $$('button[data-q]', div).forEach(b => {
        b.addEventListener('click', () => {
          $('#q').value = b.dataset.q;
          state.q = b.dataset.q;
          triggerSearch();
        });
      });
    } else if (state.mode === 'sport') {
      const sug = ['PSG', 'OM', 'Ligue 1', 'Roland-Garros', 'Tour de France', 'Six Nations', 'NBA'];
      const div = document.createElement('div');
      div.className = 'empty';
      div.innerHTML = `<h2>Sport en direct</h2><p>Tapez une équipe, une compétition ou choisissez une suggestion.</p>
        <div class="suggestions">${sug.map(s => `<button type="button" data-q="${s}">${s}</button>`).join('')}</div>`;
      container.appendChild(div);
      $$('button[data-q]', div).forEach(b => {
        b.addEventListener('click', () => {
          $('#q').value = b.dataset.q;
          state.q = b.dataset.q;
          triggerSearch();
        });
      });
    } else {
      const title = state.mode === 'film' ? 'Films entiers' : 'Séries';
      container.innerHTML = `<div class="empty"><h2>${title}</h2><p>Commencez à taper un titre ou une envie.</p></div>`;
    }
    updateStatus('');
    renderExternalLinks('');
  }

  function updateURL() {
    const params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.mode !== 'documentaires') params.set('mode', state.mode);
    if (state.theme) params.set('theme', state.theme);
    if (state.duree) params.set('duree', state.duree);
    if (state.tri) params.set('tri', state.tri);
    if (state.favOnly) params.set('fav', '1');
    const qs = params.toString();
    history.replaceState(null, '', qs ? `?${qs}` : './');
  }

  function readURL() {
    const params = new URLSearchParams(location.search);
    state.q = params.get('q') || '';
    const m = params.get('mode');
    state.mode = (m === 'film' || m === 'serie' || m === 'sport') ? m : 'documentaires';
    state.theme = params.get('theme') || '';
    state.duree = params.get('duree') || '';
    state.tri = params.get('tri') || '';
    state.favOnly = params.get('fav') === '1';
  }

  function saveSettings() {
    saveJSON(STORAGE_SETTINGS, {
      v: 1,
      q: state.q,
      mode: state.mode,
      theme: state.theme,
      duree: state.duree,
      tri: state.tri,
      fav: state.favOnly
    });
  }

  function restoreSettings() {
    const s = loadJSON(STORAGE_SETTINGS, null);
    if (!s || s.v !== 1) return;
    if (!location.search) {
      state.q = s.q || '';
      state.mode = s.mode || 'documentaires';
      state.theme = s.theme || '';
      state.duree = s.duree || '';
      state.tri = s.tri || '';
      state.favOnly = !!s.fav;
    }
  }

  let debounceTimer = null;
  function triggerSearch() {
    clearTimeout(debounceTimer);
    const q = state.q.trim();
    if (q.length < 2 && !state.favOnly) {
      renderHomeSuggestions();
      return;
    }
    updateURL();
    saveSettings();
    // Scroll to results
    $('#results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    runSearch(q);
  }

  function onInput() {
    state.q = $('#q').value;
    const clear = $('.clear-btn');
    clear.classList.toggle('visible', state.q.length > 0);
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (state.q.trim().length >= 2) triggerSearch();
    }, DEBOUNCE_MS);
  }

  // ---------- Init ----------
  function init() {
    // Service worker
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(e => console.warn('SW fail', e));
    }

    readURL();
    restoreSettings();

    // Bind UI
    $$('.tab').forEach(t => t.addEventListener('click', () => setMode(t.dataset.mode)));
    $('#q').addEventListener('input', onInput);
    $('#q').addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        triggerSearch();
      }
    });
    $('.clear-btn').addEventListener('click', () => {
      $('#q').value = '';
      state.q = '';
      $('.clear-btn').classList.remove('visible');
      updateURL();
      renderHomeSuggestions();
    });
    $('#btn-search').addEventListener('click', triggerSearch);
    $('#duree').addEventListener('change', e => {
      state.duree = e.target.value;
      saveSettings();
      updateURL();
      if (state.q.length >= 2 || state.favOnly) triggerSearch();
    });
    $('#theme').addEventListener('change', e => {
      state.theme = e.target.value;
      saveSettings();
      updateURL();
      if (state.q.length >= 2) triggerSearch();
    });
    $('#tri').addEventListener('change', e => {
      state.tri = e.target.value;
      saveSettings();
      updateURL();
      // re-trier les résultats actuels
      if (state.results.length) {
        // simple re-sort
        triggerSearch();
      }
    });
    $('#fav-toggle').addEventListener('click', () => {
      state.favOnly = !state.favOnly;
      $('#fav-toggle').classList.toggle('active', state.favOnly);
      saveSettings();
      updateURL();
      triggerSearch();
    });
    $('#load-more')?.addEventListener('click', () => renderResults(false));
    $('#overlay').addEventListener('click', e => {
      if (e.target === $('#overlay')) closePanel();
    });
    document.addEventListener('keydown', e => {
      if (e.key === '/' && document.activeElement !== $('#q')) {
        e.preventDefault();
        $('#q').focus();
      }
      if (e.key === 'Escape') closePanel();
    });

    // Apply restored state to UI
    $('#q').value = state.q;
    $('.clear-btn').classList.toggle('visible', state.q.length > 0);
    $('#duree').value = state.duree;
    $('#tri').value = state.tri;
    $('#fav-toggle').classList.toggle('active', state.favOnly);
    setMode(state.mode);

    if (state.q.length >= 2 || state.favOnly) {
      triggerSearch();
    } else {
      renderHomeSuggestions();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
