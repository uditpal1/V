/* ==========================================================================
   NovaStream Admin — referral earnings, fully static and serverless.
   Every value on this page (name, link, views, earnings) comes from
   admin.json. Edit that file to update the dashboard — never this file.
   ========================================================================== */
'use strict';

(function () {

  const CONFIG = { dataUrl: 'admin.json' };

  const PERIOD_LABELS = { today: 'today', week: 'this week', total: 'all time' };

  /* ------------------------------ state ------------------------------ */

  const state = {
    referrals: [],
    period: 'today',        // today | week | total — follows the active tab
    fetchFailed: false
  };

  /* ------------------------------ elements ------------------------------ */

  const $id = (id) => document.getElementById(id);

  const els = {
    tabs: $id('tabs'),
    stats: $id('stats'),
    statCount: $id('statCount'),
    statViews: $id('statViews'),
    statEarnings: $id('statEarnings'),
    statViewsCaption: $id('statViewsCaption'),
    statEarningsCaption: $id('statEarningsCaption'),
    updated: $id('updated'),
    colHead: $id('colHead'),
    skeleton: $id('skeleton'),
    errorState: $id('errorState'),
    retryBtn: $id('retryBtn'),
    emptyState: $id('emptyState'),
    refList: $id('refList'),
    toast: $id('toast')
  };

  /* ------------------------------ utilities ------------------------------ */

  let toastTimer = null;

  function toast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 3200);
  }

  function toNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    if (v == null) return 0;
    const n = parseFloat(String(v).replace(/[\s,]/g, ''));   // "1,240" also works
    return isFinite(n) ? n : 0;
  }

  function formatCount(n) {
    return Math.round(n).toLocaleString('en-US');
  }

  function formatMoney(n) {
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /* "2026-12-25" parsed as local (not UTC) so the day never shifts. */
  function formatDate(iso) {
    if (!iso) return '';
    let d = null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      const [y, m, day] = iso.split('-').map(Number);
      d = new Date(y, m - 1, day);
    } else {
      d = new Date(iso);
    }
    if (isNaN(d.getTime())) return String(iso);
    try {
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    } catch (e) {
      return String(iso);
    }
  }

  function hueFromString(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973;
    return h % 360;
  }

  function normalize(r, i) {
    const pick = (period, field) => (r[period] && r[period][field] != null ? toNumber(r[period][field]) : 0);
    return {
      name: String(r.name || '').trim() || 'Referral ' + (i + 1),
      link: String(r.link || '').trim(),
      today: { views: pick('today', 'views'), earning: pick('today', 'earning') },
      week: { views: pick('week', 'views'), earning: pick('week', 'earning') },
      total: { views: pick('total', 'views'), earning: pick('total', 'earning') }
    };
  }

  /* ------------------------------ data loading ------------------------------ */

  async function load() {
    els.skeleton.hidden = false;
    els.refList.hidden = true;
    els.refList.classList.remove('fade-in');
    els.colHead.hidden = true;
    els.errorState.hidden = true;
    els.emptyState.hidden = true;
    els.stats.hidden = true;
    els.updated.hidden = true;

    try {
      const res = await fetch(CONFIG.dataUrl, { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();

      const list = Array.isArray(data.referrals)
        ? data.referrals
        : Array.isArray(data) ? data : null;
      if (!list) throw new Error('admin.json must contain a "referrals" array');

      state.referrals = list.map(normalize);
      state.fetchFailed = false;

      const upd = String((data && data.updated) || '').trim();
      if (upd) {
        els.updated.textContent = 'Last updated: ' + formatDate(upd);
        els.updated.hidden = false;
      }

      if (state.referrals.length === 0) {
        els.emptyState.hidden = false;
      } else {
        els.stats.hidden = false;
        render();
      }
    } catch (err) {
      state.fetchFailed = true;
      state.referrals = [];
      els.errorState.hidden = false;
    } finally {
      els.skeleton.hidden = true;
    }
  }

  /* ------------------------------ rendering ------------------------------ */

  function render() {
    const period = state.period;
    const rows = state.referrals;

    const views = rows.reduce((s, r) => s + r[period].views, 0);
    const money = rows.reduce((s, r) => s + r[period].earning, 0);

    els.statCount.textContent = formatCount(rows.length);
    els.statViews.textContent = formatCount(views);
    els.statEarnings.textContent = formatMoney(money);
    els.statViewsCaption.textContent = 'Views · ' + PERIOD_LABELS[period];
    els.statEarningsCaption.textContent = 'Earnings · ' + PERIOD_LABELS[period];

    els.refList.textContent = '';
    const frag = document.createDocumentFragment();
    rows.forEach((r) => frag.appendChild(createRow(r, period)));
    els.refList.appendChild(frag);

    els.colHead.hidden = false;
    els.refList.hidden = false;

    // restart the fade so a tab switch visibly refreshes the list
    els.refList.classList.remove('fade-in');
    void els.refList.offsetWidth;
    els.refList.classList.add('fade-in');
  }

  function createRow(r, period) {
    const row = document.createElement('article');
    row.className = 'ref-row';
    row.dataset.link = r.link;

    /* avatar + name */
    const who = document.createElement('span');
    who.className = 'who';

    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.textContent = (r.name.charAt(0) || '?').toUpperCase();
    avatar.style.background = 'hsl(' + hueFromString(r.name) + ', 42%, 38%)';
    who.appendChild(avatar);

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = r.name;
    who.appendChild(name);
    row.appendChild(who);

    /* referral link + copy button */
    const linkCell = document.createElement('span');
    linkCell.className = 'link-cell';

    if (r.link) {
      const a = document.createElement('a');
      a.className = 'ref-link';
      a.href = r.link;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = r.link;
      a.title = r.link;
      linkCell.appendChild(a);
    } else {
      const none = document.createElement('span');
      none.className = 'no-link';
      none.textContent = 'no link set';
      linkCell.appendChild(none);
    }

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'copy-btn';
    copyBtn.dataset.copy = '';
    copyBtn.setAttribute('aria-label', 'Copy ' + r.name + "'s referral link");
    copyBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span>Copy</span>';
    linkCell.appendChild(copyBtn);
    row.appendChild(linkCell);

    /* views + earnings for the active period */
    const metrics = [
      { cls: 'metric m-views', label: 'views', value: formatCount(r[period].views) },
      { cls: 'metric m-earning', label: 'earned', value: formatMoney(r[period].earning) }
    ];
    metrics.forEach((m) => {
      const box = document.createElement('span');
      box.className = m.cls;
      const label = document.createElement('span');
      label.className = 'm-label';
      label.textContent = m.label;
      const value = document.createElement('span');
      value.className = 'm-value';
      value.textContent = m.value;
      box.appendChild(label);
      box.appendChild(value);
      row.appendChild(box);
    });

    return row;
  }

  /* ------------------------------ copy to clipboard ------------------------------ */

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        () => true,
        () => legacyCopy(text)
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  /* ------------------------------ events ------------------------------ */

  // Tab switching: Today / This Week / All Time.
  els.tabs.addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (!tab) return;
    const period = tab.dataset.period;
    if (period === state.period) return;

    state.period = period;
    els.tabs.querySelectorAll('.tab').forEach((t) => {
      const active = t === tab;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    render();
  });

  // Copy buttons (delegation across re-renders).
  els.refList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-copy]');
    if (!btn) return;
    const row = btn.closest('.ref-row');
    const link = row && row.dataset.link;
    if (!link) return;
    copyText(link).then((ok) => {
      toast(ok ? 'Referral link copied to clipboard.' : 'Copy failed — select the link text and copy manually.');
    });
  });

  // Retry after admin.json failed to load.
  els.retryBtn.addEventListener('click', load);

  /* ------------------------------ start ------------------------------ */

  load();
})();
