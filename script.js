/* ==========================================================================
   NovaStream — fully static, serverless video feed.
   All video data lives in videos.json; this script only renders it.
   To add a video you only edit videos.json — never this file.
   ========================================================================== */
'use strict';

(function () {

  const CONFIG = {
    dataUrl: 'videos.json',
    fallbackThumb: 'assets/fallback.jpg',
    pageSize: 10,          // videos shown per page / per "Load More"
    searchDebounceMs: 220
  };

  /* ------------------------------ state ------------------------------ */

  const state = {
    videos: [],            // normalized video objects from videos.json
    byKey: {},             // key -> video object (fast lookup for clicks)
    filtered: [],          // result of the title search
    query: '',
    page: 1,               // how many pages of pageSize are displayed
    shownCount: 0,         // cards currently in the DOM
    clickStates: {},       // key -> true: the ad was opened, next click plays
    fetchFailed: false
  };

  /* ------------------------------ elements ------------------------------ */

  const $id = (id) => document.getElementById(id);

  const els = {
    feed: $id('feed'),
    skeleton: $id('skeleton'),
    searchInput: $id('searchInput'),
    clearSearch: $id('clearSearch'),
    loadMore: $id('loadMore'),
    loadMoreWrap: $id('loadMoreWrap'),
    feedCount: $id('feedCount'),
    emptyState: $id('emptyState'),
    emptyHint: $id('emptyHint'),
    emptyReset: $id('emptyReset'),
    errorState: $id('errorState'),
    retryBtn: $id('retryBtn'),
    endDivider: $id('endDivider'),
    feedEnd: $id('feedEnd'),
    resetAll: $id('resetAll'),
    toast: $id('toast')
  };

  /* ------------------------------ utilities ------------------------------ */

  let toastTimer = null;

  function toast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 4200);
  }

  function debounce(fn, ms) {
    let id = null;
    return function (...args) {
      clearTimeout(id);
      id = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  function str(v) {
    return typeof v === 'string' ? v.trim() : '';
  }

  /* Views straight from videos.json — edit the number there and the card
     updates after reload. Accepts a number or a numeric string like "15,423".
     1284753 -> "1.3M views", 15423 -> "15.4K views", 354 -> "354 views". */
  function formatViews(v) {
    if (v == null || v === '') return '';
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[\s,]/g, ''));
    if (!isFinite(n)) return String(v).trim();          // not numeric: show it as-is
    if (n < 0) return '0 views';
    if (n < 1000) return Math.round(n) + ' views';
    if (n < 1000000) {
      const k = n / 1000;
      return (k < 100 ? Math.round(k * 10) / 10 : Math.floor(k)) + 'K views';
    }
    const m = n / 1000000;
    return (m < 100 ? Math.round(m * 10) / 10 : Math.floor(m)) + 'M views';
  }

  /* ------------------------------ data loading ------------------------------ */

  async function loadVideos() {
    els.skeleton.hidden = false;
    els.feed.hidden = true;
    els.errorState.hidden = true;
    els.emptyState.hidden = true;

    try {
      const res = await fetch(CONFIG.dataUrl, { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error('videos.json must contain a JSON array');

      state.videos = data.map(normalize);
      state.byKey = {};
      state.videos.forEach((v) => { state.byKey[v.key] = v; });
      state.fetchFailed = false;

      applyFilters();
    } catch (err) {
      state.fetchFailed = true;
      state.videos = [];
      state.filtered = [];
      state.shownCount = 0;
      updateUI();
    } finally {
      els.skeleton.hidden = true;
    }
  }

  function normalize(v, i) {
    return {
      id: v.id,
      key: v.id != null ? String(v.id) : 'item-' + i,
      title: str(v.title),
      thumbnail: str(v.thumbnail),
      duration: str(v.duration),
      views: v.views,
      ad_url: str(v.ad_url),
      video_url: str(v.video_url)
    };
  }

  /* ------------------------------ filtering & rendering ------------------------------ */

  function applyFilters() {
    const q = state.query.toLowerCase();
    state.filtered = state.videos.filter((v) => !q || v.title.toLowerCase().includes(q));
    state.page = 1;
    renderFeed(true);
  }

  function renderFeed(reset) {
    if (reset) {
      els.feed.textContent = '';
      state.shownCount = 0;
    }

    const target = state.page * CONFIG.pageSize;
    const slice = state.filtered.slice(state.shownCount, target);
    const frag = document.createDocumentFragment();

    slice.forEach((video) => frag.appendChild(createCard(video)));
    els.feed.appendChild(frag);
    state.shownCount += slice.length;

    updateUI();
  }

  function createCard(video) {
    const card = document.createElement('article');
    card.className = 'video-card';
    card.dataset.key = video.key;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');

    const viewsText = formatViews(video.views);
    const describedBy = [video.title || 'Untitled video', viewsText, video.duration]
      .filter(Boolean).join(', ');
    card.setAttribute('aria-label', describedBy);

    /* thumbnail with lazy loading and graceful fallback */
    const thumb = document.createElement('div');
    thumb.className = 'thumb';

    const img = document.createElement('img');
    img.alt = (video.title || 'Video') + ' — thumbnail';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = video.thumbnail || CONFIG.fallbackThumb;

    let fellBack = false;
    img.addEventListener('error', function onImgError() {
      if (fellBack) return;                    // the fallback itself failed: stop trying
      fellBack = true;
      img.src = CONFIG.fallbackThumb;
      img.removeEventListener('error', onImgError);
    });
    thumb.appendChild(img);

    if (video.duration) {
      const dur = document.createElement('span');
      dur.className = 'duration-badge';
      dur.textContent = video.duration;
      thumb.appendChild(dur);
    }

    /* hover play-button overlay */
    const hint = document.createElement('span');
    hint.className = 'play-hint';
    const circle = document.createElement('span');
    circle.className = 'play-circle';
    circle.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
    hint.appendChild(circle);
    thumb.appendChild(hint);

    /* title + meta */
    const title = document.createElement('h3');
    title.className = 'video-title';
    title.textContent = video.title || 'Untitled video';
    card.appendChild(title);

    /* views line — the number comes straight from videos.json */
    if (viewsText) {
      const meta = document.createElement('p');
      meta.className = 'video-meta';

      const icon = document.createElement('span');
      icon.className = 'meta-icon';
      icon.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle></svg>';

      const label = document.createElement('span');
      label.textContent = viewsText;

      meta.appendChild(icon);
      meta.appendChild(label);
      card.appendChild(meta);
    }

    /* status pill: shown while this video is between the ad click and the video click */
    const pill = document.createElement('div');
    pill.className = 'pending-pill';
    pill.hidden = true;

    const dot = document.createElement('span');
    dot.className = 'dot';
    pill.appendChild(dot);

    const pillText = document.createElement('span');
    pillText.textContent = 'Ad opened — click again to watch';
    pill.appendChild(pillText);

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'card-reset';
    resetBtn.dataset.reset = '';
    resetBtn.title = 'Reset click state';
    resetBtn.setAttribute('aria-label', 'Reset click state for this video');
    resetBtn.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"></path></svg>';
    pill.appendChild(resetBtn);

    card.appendChild(pill);
    card.prepend(thumb);

    if (state.clickStates[video.key]) setPending(card, true);
    return card;
  }

  function setPending(card, pending) {
    card.classList.toggle('pending', pending);
    const pill = card.querySelector('.pending-pill');
    if (pill) pill.hidden = !pending;
  }

  /* ------------------------------ UI states ------------------------------ */

  function updateUI() {
    const total = state.filtered.length;

    if (state.fetchFailed && state.videos.length === 0) {
      els.feed.hidden = true;
      els.errorState.hidden = false;
      els.emptyState.hidden = true;
      els.loadMoreWrap.hidden = true;
      els.endDivider.hidden = true;
      return;
    }

    if (total === 0) {
      els.feed.hidden = true;
      els.emptyState.hidden = false;
      els.loadMoreWrap.hidden = true;
      els.endDivider.hidden = true;

      if (state.query) {
        els.emptyHint.textContent = 'No videos match "' + state.query + '".';
      } else {
        els.emptyHint.textContent = 'videos.json loaded, but it contains no entries yet.';
      }
      return;
    }

    els.feed.hidden = false;
    els.emptyState.hidden = true;
    els.errorState.hidden = true;

    const remaining = total - state.shownCount;
    els.feedCount.textContent = 'Showing ' + state.shownCount + ' of ' + total + ' videos';
    if (remaining > 0) {
      els.loadMoreWrap.hidden = false;
      els.endDivider.hidden = true;
    } else {
      els.loadMoreWrap.hidden = true;
      // End divider only makes sense when there was more than one page.
      els.endDivider.hidden = !(total > CONFIG.pageSize);
    }
  }

  /* ------------------------------ two-stage click system ------------------------------ */

  function openInNewTab(url) {
    // Called directly from a user gesture, so browsers open it as a normal tab.
    const win = window.open(url, '_blank');
    return !!win;
  }

  function handleVideoClick(key, card) {
    const video = state.byKey[key];
    if (!video) return;

    if (!state.clickStates[key]) {
      /* First click — open the advertisement, stay on the page. */
      if (!video.ad_url) {
        // No ad configured for this video: go straight to the video.
        playVideo(key, card, video);
        return;
      }
      const opened = openInNewTab(video.ad_url);
      if (!opened) {
        toast('Your browser blocked the pop-up. Allow pop-ups for this site, then click the video again.');
        return; // state not advanced — the ad never opened
      }
      state.clickStates[key] = true;
      setPending(card, true);
      toast('Advertisement opened. Click the video again to continue.');
    } else {
      /* Second click — open the actual video and reset this video's state. */
      playVideo(key, card, video);
    }
  }

  function playVideo(key, card, video) {
    if (!video.video_url) {
      toast('This video has no video_url configured in videos.json yet.');
      return;
    }
    const opened = openInNewTab(video.video_url);
    if (!opened) {
      toast('Your browser blocked the pop-up. Allow pop-ups for this site, then try again.');
      return;
    }
    delete state.clickStates[key];   // next time this video starts over at the ad
    setPending(card, false);
    toast('Opening video in a new tab…');
  }

  function resetClickState(key, card) {
    delete state.clickStates[key];
    setPending(card, false);
    toast('Click state reset — the next click opens the advertisement again.');
  }

  /* ------------------------------ pagination ------------------------------ */

  function loadMore() {
    if (state.fetchFailed || state.shownCount >= state.filtered.length) return;
    state.page += 1;
    renderFeed(false);
  }

  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) loadMore();
  }, { rootMargin: '400px 0px' });
  io.observe(els.feedEnd);

  /* ------------------------------ events ------------------------------ */

  // Feed clicks: delegation keeps working across re-renders.
  els.feed.addEventListener('click', (e) => {
    const card = e.target.closest('.video-card');
    if (!card) return;
    const key = card.dataset.key;

    const resetBtn = e.target.closest('.card-reset');
    if (resetBtn && card.contains(resetBtn)) {
      resetClickState(key, card);
      return;
    }
    handleVideoClick(key, card);
  });

  // Keyboard accessibility for cards (Enter / Space).
  els.feed.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('.video-card');
    if (!card || e.target.closest('.card-reset')) return;
    e.preventDefault();
    handleVideoClick(card.dataset.key, card);
  });

  // Search.
  els.searchInput.addEventListener('input', debounce(() => {
    state.query = els.searchInput.value.trim();
    els.clearSearch.hidden = !els.searchInput.value;
    applyFilters();
  }, CONFIG.searchDebounceMs));

  els.clearSearch.addEventListener('click', () => {
    els.searchInput.value = '';
    state.query = '';
    els.clearSearch.hidden = true;
    applyFilters();
    els.searchInput.focus();
  });

  // Load More button (infinite scroll above also calls loadMore()).
  els.loadMore.addEventListener('click', loadMore);

  // Empty state: clear the search.
  els.emptyReset.addEventListener('click', () => {
    els.searchInput.value = '';
    state.query = '';
    els.clearSearch.hidden = true;
    applyFilters();
  });

  // Retry after videos.json failed to load.
  els.retryBtn.addEventListener('click', loadVideos);

  // Global reset of every video's two-stage click state.
  els.resetAll.addEventListener('click', () => {
    const had = Object.keys(state.clickStates).length > 0;
    state.clickStates = {};
    document.querySelectorAll('.video-card.pending').forEach((card) => setPending(card, false));
    toast(had ? 'All click states were reset.' : 'Nothing to reset — no video is mid-sequence.');
  });

  /* ------------------------------ start ------------------------------ */

  loadVideos();
})();
