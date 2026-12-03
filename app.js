/* 토실이 성장 앨범 · 첫돌 — 엄마 · 아빠 · 토실이
   출생 2027. 4. 12 · 50일 2027. 5. 31 · 100일 2027. 7. 20 · 첫돌 2028. 4. 12
   기존 토실이네 사이트와 같은 Firebase 프로젝트(tosil-family)의 실시간 DB를 써요.
   경로는 가족 사이트가 함께 쓰는 열린 영역 tosil_story/home/muse_album/ 이고,
   on('value') 로 구독해서 어느 폰·어느 브라우저에서 올린 사진도 바로 보여요.
   사진은 올릴 때 canvas로 가로 최대 800px까지 줄여요. 그래도 사진이 많으면
   동기화가 느려질 수 있으니, 원본은 따로 백업해 두세요. */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const dayMs = 86400000;
  const dstr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const fmtDate = (s) => { if (!s) return ''; const d = new Date(s + 'T00:00:00'); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
  const won = (n) => (Number(n) || 0).toLocaleString('ko-KR') + '원';

  /* ── 기준일 ── */
  const BIRTH = new Date(2027, 3, 12);          // 2027-04-12
  const FIRST_BD = new Date(2028, 3, 12);       // 2028-04-12
  const DAY50 = new Date(2027, 4, 31);           // 50일
  const DAY100 = new Date(2027, 6, 20);         // 100일

  /* ── 저장소 ── */
  const LS_KEY = 'tosil.album_muse.v1';
  const FB_CONFIG = {
    apiKey: 'AIzaSyCvKMCwlJ-C0hgNQU_9mdWckhWciYa49js',
    authDomain: 'tosil-family.firebaseapp.com',
    databaseURL: 'https://tosil-family-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'tosil-family',
    storageBucket: 'tosil-family.firebasestorage.app',
    messagingSenderId: '1017568368990',
    appId: '1:1017568368990:web:f6a30f86556847b01957cf'
  };
  const FB_ROOT = 'tosil_story/home/muse_album';
  const SYNC_ON = '실시간 동기화 중 · 두 폰 함께 써요';
  const SYNC_ERR = '동기화 안 됨 · 지금은 이 기기에만 저장돼요';
  let db = null;
  const fbTimers = {};
  const fbRef = (path) => db.ref(FB_ROOT + (path ? '/' + path : ''));
  const PHOTO_SECTIONS = ['growth', 'firsts', 'prep', 'letters'];

  const store = {
    get(fb) { try { const v = localStorage.getItem(LS_KEY); return v == null ? fb : JSON.parse(v); } catch (e) { return fb; } },
    set(v) { try { localStorage.setItem(LS_KEY, JSON.stringify(v)); return true; } catch (e) { return false; } }
  };

  const emptyState = () => ({
    photos: {},        // { "0": [{id, data, cap, date}], ... "12": [...] }
    growth: [],        // [{id, date, height, weight, head}]
    firsts: {},        // { key: {date, note, done} }
    customFirsts: [],  // [{id, label, date, note, done}]
    prep: {},          // { key: {done, cost} }
    fifty: {}, hundred: {},
    letters: {},       // { "0": {text, updatedAt}, ... }
    photosUpdatedAt: 0, growthUpdatedAt: 0, firstsUpdatedAt: 0,
    prepUpdatedAt: 0, lettersUpdatedAt: 0
  });

  let state = store.get(null) || emptyState();
  for (const k of Object.keys(emptyState())) if (state[k] == null) state[k] = emptyState()[k];

  function saveLocal() { store.set(state); }
  function touch(section) { state[section + 'UpdatedAt'] = Date.now(); saveLocal(); }

  /* ── Firebase 실시간 동기화 ── */
  function paintSync(stateName, text) {
    const el = $('#syncState'); if (!el) return;
    el.dataset.state = stateName;
    const t = $('.sync__text', el); if (t) t.textContent = text;
  }

  function initSync() {
    if (!window.firebase || typeof window.firebase.database !== 'function') { paintSync('err', SYNC_ERR); return; }
    try {
      const app = firebase.apps && firebase.apps.length ? firebase.app() : firebase.initializeApp(FB_CONFIG);
      db = firebase.database(app);
    } catch (e) { paintSync('err', SYNC_ERR); return; }

    db.ref('.info/connected').on('value', (snap) => {
      const on = snap.val() === true;
      paintSync(on ? 'on' : 'off', on ? SYNC_ON : '연결 대기 중 · 곧 다시 연결돼요');
    });

    /* 사진: 처음 한 번만 이 기기에만 있던 사진을 올린 뒤, DB 내용을 그대로 따라가요 */
    fbRef('photos').once('value').then((snap) => {
      const remote = snap.val() || {};
      const pushes = [];
      Object.keys(state.photos || {}).forEach((m) => {
        (state.photos[m] || []).forEach((p) => {
          const r = remote[m] && remote[m][p.id];
          if (!r && p && p.data) pushes.push(fbRef('photos/' + m + '/' + p.id).set(p).catch(() => {}));
        });
      });
      return Promise.all(pushes);
    }).catch(() => {}).then(() => {
      fbRef('photos').on('value', (snap) => {
        const val = snap.val() || {};
        const next = {};
        Object.keys(val).forEach((m) => {
          const list = Object.values(val[m] || {}).filter((p) => p && p.data && p.id);
          if (list.length) next[m] = list.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
        });
        state.photos = next;
        saveLocal();
        renderPhotos(); renderPoster(); renderSlide();
        if (pmOpen) renderModal();
      }, (err) => { console.warn('[album] photos 동기화 실패', err && err.code); paintSync('err', SYNC_ERR); });
    });

    /* 성장 · 처음들 · 첫돌 준비 · 편지 */
    const binds = {
      growth: (v) => { state.growth = Array.isArray(v.data) ? v.data : []; },
      firsts: (v) => { state.firsts = v.firsts || {}; state.customFirsts = v.customFirsts || []; },
      prep: (v) => { state.prep = v.prep || {}; state.fifty = v.fifty || {}; state.hundred = v.hundred || {}; },
      letters: (v) => { state.letters = v.data || {}; }
    };
    PHOTO_SECTIONS.forEach((section) => {
      fbRef(section).on('value', (snap) => {
        const remote = snap.val();
        if (!remote || typeof remote !== 'object') return;
        const rAt = Number(remote.updatedAt) || 0;
        const lAt = Number(state[section + 'UpdatedAt']) || 0;
        if (rAt > lAt) {
          binds[section](remote);
          state[section + 'UpdatedAt'] = rAt;
          saveLocal(); renderAll();
        } else if (lAt > rAt) {
          pushSection(section);
        }
      }, (err) => { console.warn('[album] ' + section + ' 동기화 실패', err && err.code); paintSync('err', SYNC_ERR); });
    });
  }

  function pushSection(section) {
    if (!db) return;
    state[section + 'UpdatedAt'] = Date.now();
    saveLocal();
    const body = section === 'firsts'
      ? { firsts: state.firsts, customFirsts: state.customFirsts, updatedAt: state.firstsUpdatedAt }
      : section === 'prep'
        ? { prep: state.prep, fifty: state.fifty, hundred: state.hundred, updatedAt: state.prepUpdatedAt }
        : section === 'growth'
          ? { data: state.growth, updatedAt: state.growthUpdatedAt }
          : { data: state.letters, updatedAt: state.lettersUpdatedAt };
    fbRef(section).set(body).catch(() => paintSync('err', SYNC_ERR));
  }
  function schedulePush(section) {
    clearTimeout(fbTimers[section]);
    fbTimers[section] = setTimeout(() => pushSection(section), 450);
  }
  function pushPhoto(m, p) {
    if (!db) return;
    fbRef('photos/' + m + '/' + p.id).set(p).catch(() => paintSync('err', SYNC_ERR));
  }
  function deletePhotoRemote(m, id) {
    if (!db) return;
    fbRef('photos/' + m + '/' + id).remove().catch(() => paintSync('err', SYNC_ERR));
  }
  function deleteMonthRemote(m) {
    if (!db) return;
    fbRef('photos/' + m).remove().catch(() => paintSync('err', SYNC_ERR));
  }

  /* ── 월령 계산 ── */
  function monthOf(date) {
    const m = (date.getFullYear() - 2027) * 12 + (date.getMonth() - 3);
    return Math.max(0, Math.min(12, m));
  }
  function monthLabel(m) {
    if (m === 0) return '신생아';
    return m + '개월';
  }
  function monthDate(m) {
    const d = new Date(BIRTH); d.setMonth(d.getMonth() + m); return d;
  }
  function monthOfDateStr(s) {
    if (!s) return monthOf(new Date());
    const d = new Date(s + 'T00:00:00');
    return d < BIRTH ? 0 : monthOf(d);
  }

  /* ── 히어로 ── */
  function renderHero() {
    const now = new Date(); now.setHours(0, 0, 0, 0);
    const dday = $('#heroDday'), sub = $('#heroSub'), fill = $('#heroFill'), prog = $('#heroProg');
    if (now < BIRTH) {
      const n = Math.ceil((BIRTH - now) / dayMs);
      dday.textContent = `출산 예정일 D-${n}`;
      sub.textContent = '출생 2027. 4. 12 · 첫돌 2028. 4. 12';
      fill.style.width = '0%';
      prog.textContent = '태어나면 월령 사진부터 차곡차곡 쌓여요.';
    } else if (now < FIRST_BD) {
      const ageDays = Math.floor((now - BIRTH) / dayMs);
      const m = monthOf(now);
      const n = Math.ceil((FIRST_BD - now) / dayMs);
      dday.textContent = `첫돌까지 D-${n} · 만난 지 ${ageDays}일째`;
      sub.textContent = `지금 ${monthLabel(m)} · 출생 2027. 4. 12 · 첫돌 2028. 4. 12`;
      const pct = Math.min(100, Math.round(ageDays / 365 * 100));
      fill.style.width = pct + '%';
      prog.textContent = `첫 1년 진행률 ${pct}% · 50일 2027. 5. 31 · 100일 2027. 7. 20`;
    } else {
      const ageDays = Math.floor((now - BIRTH) / dayMs);
      dday.textContent = `🎉 첫돌 지났어요 · 만난 지 ${ageDays}일째`;
      sub.textContent = '출생 2027. 4. 12 · 첫돌 2028. 4. 12';
      fill.style.width = '100%';
      prog.textContent = '첫 1년 앨범 완성! 이제 두 돌을 향해 이어가요.';
    }
  }

  /* ── 탭 ── */
  function bindTabs() {
    $$('#tabs button').forEach((b) => {
      b.addEventListener('click', () => {
        $$('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
        $$('.tab').forEach((t) => { t.hidden = t.id !== 'tab-' + b.dataset.tab; });
      });
    });
  }

  /* ── 사진 압축 ── */
  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const max = 800;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(cv.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('이미지를 읽을 수 없어요')); };
      img.src = url;
    });
  }

  /* ── 월령 사진 ── */
  function renderPhotos() {
    const grid = $('#monthGrid');
    grid.innerHTML = '';
    for (let m = 0; m <= 12; m++) {
      const list = state.photos[String(m)] || [];
      const d = monthDate(m);
      const div = document.createElement('div');
      div.className = 'month' + (list.length ? ' month--done' : '');
      const first = list[0];
      div.innerHTML = `
        <h3>${m === 0 ? '🐣 신생아' : '📷 ' + m + '개월'}</h3>
        <p class="month__when">${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}쯤 · ${list.length}/10장</p>
        ${first
          ? `<button class="month__thumbwrap" type="button" data-open-photo="${m}:0" aria-label="${m}개월 사진 크게 보기"><img class="month__thumb" src="${first.data}" alt="${m}개월 사진"></button>`
          : `<div class="month__empty">🍼</div>`}
        <p class="month__cap">${esc(first ? (first.cap || '') : '같은 곳·같은 포즈로 찍어보세요')}</p>
        ${list.length > 1 ? `<div class="month__count">${list.map((p, i) => `<button class="month__miniwrap" type="button" data-open-photo="${m}:${i}" aria-label="${m}개월 사진 ${i + 1} 크게 보기"><img class="month__mini" src="${p.data}" alt=""></button>`).join('')}</div>` : ''}
        <div class="month__row">
          <label class="btn btn--sm btn--ghost">사진 올리기<input type="file" accept="image/*" data-month="${m}"></label>
          ${first ? `<button class="month__save" type="button" data-save-photo="${m}">💾 저장</button>` : ''}
          ${list.length ? `<button class="btn btn--sm btn--danger" data-del-month="${m}">지우기</button>` : ''}
        </div>`;
      grid.appendChild(div);
    }

    $$('input[type="file"][data-month]', grid).forEach((inp) => {
      inp.addEventListener('change', async () => {
        const file = inp.files && inp.files[0]; if (!file) return;
        const m = inp.dataset.month;
        const list = state.photos[m] ? [...state.photos[m]] : [];
        if (list.length >= 10) { alert('한 달에 10장까지만 올릴 수 있어요.'); inp.value = ''; return; }
        try {
          const data = await compressImage(file);
          const photo = { id: uid(), data, cap: '', date: dstr(new Date()) };
          list.push(photo);
          state.photos[m] = list;
          touch('photos');
          saveLocal(); renderPhotos(); renderPoster(); renderSlide();
          pushPhoto(m, photo);
          toast('사진을 올렸어요 · 두 폰에 함께 보여요');
        } catch (e) { alert('사진을 올리지 못했어요. 다른 사진으로 다시 해보세요.'); }
        inp.value = '';
      });
    });

    $$('[data-open-photo]', grid).forEach((b) => {
      b.addEventListener('click', () => {
        const [m, i] = b.dataset.openPhoto.split(':').map(Number);
        openModal(m, i || 0);
      });
    });

    $$('[data-save-photo]', grid).forEach((b) => {
      b.addEventListener('click', () => {
        const m = Number(b.dataset.savePhoto);
        const list = state.photos[String(m)] || [];
        if (list[0]) downloadPhoto(list[0], m);
      });
    });

    $$('[data-del-month]', grid).forEach((b) => {
      b.addEventListener('click', () => {
        const m = b.dataset.delMonth;
        if (!confirm(monthLabel(Number(m)) + ' 사진을 모두 지울까요? 두 폰에서 함께 지워져요.')) return;
        delete state.photos[m];
        touch('photos');
        saveLocal(); renderPhotos(); renderPoster(); renderSlide();
        deleteMonthRemote(m);
        toast('사진을 지웠어요');
      });
    });
  }

  /* ── 사진 크게 보기 · 저장 · 설명 ── */
  let pmOpen = false, pmMonth = 0, pmIndex = 0;

  function toast(msg) {
    let el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('is-on'), 2400);
  }

  function openModal(m, i) {
    pmOpen = true; pmMonth = m; pmIndex = i || 0;
    $('#photoModal').hidden = false;
    document.body.style.overflow = 'hidden';
    renderModal();
  }
  function closeModal() {
    pmOpen = false;
    $('#photoModal').hidden = true;
    document.body.style.overflow = '';
  }
  function renderModal() {
    const list = state.photos[String(pmMonth)] || [];
    if (!list.length) { closeModal(); return; }
    pmIndex = Math.max(0, Math.min(pmIndex, list.length - 1));
    const p = list[pmIndex];
    $('#pmTitle').textContent = (pmMonth === 0 ? '신생아' : pmMonth + '개월') + ` 사진 · ${pmIndex + 1}/${list.length}`;
    $('#pmImg').src = p.data;
    $('#pmMeta').textContent = p.date ? p.date : '';
    $('#pmCap').value = p.cap || '';
    const many = list.length > 1;
    $('#pmPrev').style.visibility = many ? 'visible' : 'hidden';
    $('#pmNext').style.visibility = many ? 'visible' : 'hidden';
  }
  function dataUrlToBlob(dataUrl) {
    const parts = String(dataUrl).split(',');
    const mime = (parts[0].match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
    const bin = atob(parts[1] || '');
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }
  function downloadPhoto(p, m) {
    if (!p || !p.data) return;
    const name = 'tosil-' + (m === 0 ? 'newborn' : m + 'month') + '-' + (p.date || 'photo') + '.jpg';
    try {
      const url = URL.createObjectURL(dataUrlToBlob(p.data));
      const a = document.createElement('a');
      a.href = url; a.download = name; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast('기기에 저장했어요 · ' + name);
    } catch (e) {
      const w = window.open('');
      if (w) {
        w.document.write('<title>' + name + '</title><p style="font:14px sans-serif;text-align:center">사진을 길게 눌러 저장하세요</p><img src="' + p.data + '" style="max-width:100%">');
      }
    }
  }
  function bindModal() {
    const modal = $('#photoModal');
    $$('[data-pm-close]', modal).forEach((b) => b.addEventListener('click', closeModal));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pmOpen) closeModal(); });
    $('#pmPrev').addEventListener('click', () => { pmIndex--; renderModal(); });
    $('#pmNext').addEventListener('click', () => { pmIndex++; renderModal(); });
    $('#pmSave').addEventListener('click', () => {
      const p = (state.photos[String(pmMonth)] || [])[pmIndex];
      if (p) downloadPhoto(p, pmMonth);
    });
    $('#pmDel').addEventListener('click', () => {
      const list = state.photos[String(pmMonth)] || [];
      const p = list[pmIndex];
      if (!p) return;
      if (!confirm('이 사진을 지울까요? 두 폰에서 함께 지워져요.')) return;
      list.splice(pmIndex, 1);
      if (list.length) state.photos[String(pmMonth)] = list; else delete state.photos[String(pmMonth)];
      touch('photos');
      saveLocal(); renderPhotos(); renderPoster(); renderSlide(); renderModal();
      deletePhotoRemote(pmMonth, p.id);
      toast('사진을 지웠어요');
    });
    $('#pmCapSave').addEventListener('click', () => {
      const list = state.photos[String(pmMonth)] || [];
      const p = list[pmIndex];
      if (!p) return;
      p.cap = $('#pmCap').value.trim();
      touch('photos');
      saveLocal(); renderPhotos(); renderPoster(); renderSlide();
      pushPhoto(pmMonth, p);
      toast('사진 설명을 저장했어요');
    });
  }

  function renderPoster() {
    const grid = $('#posterGrid');
    grid.innerHTML = '';
    for (let m = 1; m <= 12; m++) {
      const list = state.photos[String(m)] || [];
      const first = list[0];
      const cell = document.createElement('div');
      cell.className = 'poster__cell';
      cell.innerHTML = first
        ? `<img src="${first.data}" alt="${m}개월"><div>${m}개월</div>`
        : `<div class="ph">🐣</div><div>${m}개월</div>`;
      grid.appendChild(cell);
    }
  }

  function bindPoster() {
    $('#posterBtn').addEventListener('click', () => {
      renderPoster();
      $('#posterView').hidden = false;
      $('#posterView').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    $('#posterClose').addEventListener('click', () => { $('#posterView').hidden = true; });
    $('#posterPrint').addEventListener('click', () => {
      renderPoster();
      $('#posterView').hidden = false;
      setTimeout(() => window.print(), 300);
    });
  }

  /* ── 성장 곡선 ── */
  const REF = [
    { m: 0, h: 50, w: 3.4 }, { m: 3, h: 61, w: 6.4 },
    { m: 6, h: 68, w: 7.9 }, { m: 12, h: 76, w: 9.7 }
  ];
  function svgChart(el, pts, refKey, unit, color) {
    if (!pts.length) { el.innerHTML = '<div class="chart__empty">아직 기록이 없어요. 검진 때 잰 값을 위에 적어보세요.</div>'; return; }
    const W = 560, H = 200, P = 32;
    const xs = pts.map((p) => monthOfDateStr(p.date));
    const ys = pts.map((p) => Number(p[refKey])).filter((v) => !Number.isNaN(v));
    const refYs = REF.map((r) => r[refKey]);
    const allY = ys.concat(refYs);
    const yMin = Math.floor(Math.min(...allY) * 0.9);
    const yMax = Math.ceil(Math.max(...allY) * 1.05);
    const X = (m) => P + (m / 12) * (W - P * 2);
    const Y = (v) => H - P - ((v - yMin) / (yMax - yMin)) * (H - P * 2);
    const refKey2 = refKey === 'height' ? 'h' : 'w';
    const refPath = REF.map((r, i) => `${i ? 'L' : 'M'}${X(r.m).toFixed(1)},${Y(r[refKey2]).toFixed(1)}`).join(' ');
    const dataPts = pts.filter((p) => p[refKey] != null && p[refKey] !== '');
    const dataPath = dataPts.map((p, i) => `${i ? 'L' : 'M'}${X(monthOfDateStr(p.date)).toFixed(1)},${Y(Number(p[refKey])).toFixed(1)}`).join('');
    const dots = dataPts.map((p) =>
      `<circle cx="${X(monthOfDateStr(p.date))}" cy="${Y(Number(p[refKey]))}" r="4" fill="${color}"><title>${p.date} · ${p[refKey]}${unit}</title></circle>`).join('');
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="성장 곡선">
      ${[0, 3, 6, 9, 12].map((m) => `<line x1="${X(m)}" y1="${P}" x2="${X(m)}" y2="${H - P}" stroke="#EFE6DA"/><text x="${X(m)}" y="${H - 10}" font-size="11" fill="#8A7F74" text-anchor="middle">${m}개월</text>`).join('')}
      <path d="${refPath}" fill="none" stroke="#C9BFB2" stroke-width="2" stroke-dasharray="5 4"/>
      <path d="${dataPath}" fill="none" stroke="${color}" stroke-width="2.5"/>
      ${dots}
      <text x="${P}" y="16" font-size="11" fill="#8A7F74">점선 = 일반적인 평균 기준</text>
    </svg>`;
  }
  function renderGrowth() {
    const rows = [...state.growth].sort((a, b) => a.date.localeCompare(b.date));
    svgChart($('#chartHeight'), rows, 'height', 'cm', '#6FAE8E');
    svgChart($('#chartWeight'), rows, 'weight', 'kg', '#E08E9E');
    const list = $('#growthList');
    list.innerHTML = rows.length ? '' : '<p class="card__sub">아직 기록이 없어요.</p>';
    [...rows].reverse().forEach((r) => {
      const div = document.createElement('div');
      div.className = 'row';
      div.innerHTML = `
        <div class="row__main">
          <div class="row__title">${fmtDate(r.date)} · ${monthLabel(monthOfDateStr(r.date))}</div>
          <div class="row__meta">${r.height ? '키 ' + r.height + 'cm · ' : ''}${r.weight ? '몸무게 ' + r.weight + 'kg · ' : ''}${r.head ? '머리둘레 ' + r.head + 'cm' : ''}</div>
        </div>
        <button class="btn btn--sm btn--danger" data-gdel="${r.id}">삭제</button>`;
      list.appendChild(div);
    });
    $$('[data-gdel]', list).forEach((b) => b.addEventListener('click', () => {
      state.growth = state.growth.filter((r) => r.id !== b.dataset.gdel);
      touch('growth'); schedulePush('growth'); renderGrowth();
    }));
  }
  function bindGrowth() {
    const d = $('#gDate');
    if (!d.value) d.value = dstr(new Date());
    $('#growthForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const date = d.value;
      const height = $('#gHeight').value.trim();
      const weight = $('#gWeight').value.trim();
      const head = $('#gHead').value.trim();
      if (!height && !weight && !head) { alert('키·몸무게·머리둘레 중 하나는 적어주세요.'); return; }
      state.growth.push({ id: uid(), date, height, weight, head });
      touch('growth'); schedulePush('growth');
      $('#gHeight').value = ''; $('#gWeight').value = ''; $('#gHead').value = '';
      renderGrowth();
    });
  }

  /* ── 처음들 ── */
  const FIRSTS = [
    { key: 'smile', label: '😊 첫 미소', hint: '보통 6~8주' },
    { key: 'roll', label: '🔄 뒤집기', hint: '보통 4~6개월' },
    { key: 'sit', label: '🪑 혼자 앉기', hint: '보통 6~8개월' },
    { key: 'tooth', label: '🦷 첫 이', hint: '보통 6~10개월' },
    { key: 'crawl', label: '🧸 기기', hint: '보통 7~10개월' },
    { key: 'stand', label: '🧍 붙잡고 서기', hint: '보통 9~12개월' },
    { key: 'wave', label: '👋 손인사', hint: '보통 9~12개월' },
    { key: 'word', label: '🗣️ 첫 말 "맘마/아빠"', hint: '보통 10~12개월' },
    { key: 'step', label: '🚶 첫 걸음', hint: '보통 12~15개월' }
  ];
  function firstRow(item, isCustom) {
    const div = document.createElement('div');
    div.className = 'row' + (item.done ? ' row--done' : '');
    div.innerHTML = `
      <input type="checkbox" ${item.done ? 'checked' : ''} aria-label="완료">
      <div class="row__main">
        <div class="row__title">${esc(item.label)}</div>
        <div class="row__meta">${esc(item.hint || '')}
          <input type="date" value="${esc(item.date || '')}" aria-label="날짜">
        </div>
        <input class="row__note" type="text" placeholder="그날의 한마디 (예: 엄마 보고 활짝 웃었어)" value="${esc(item.note || '')}" maxlength="80">
      </div>
      ${isCustom ? '<button class="btn btn--sm btn--danger">삭제</button>' : ''}`;
    const [cb, dateIn, noteIn] = [div.querySelector('input[type="checkbox"]'), div.querySelector('input[type="date"]'), div.querySelector('.row__note')];
    const save = () => { item.done = cb.checked; item.date = dateIn.value; item.note = noteIn.value;
      div.classList.toggle('row--done', item.done);
      touch('firsts'); schedulePush('firsts'); };
    cb.addEventListener('change', save);
    dateIn.addEventListener('change', save);
    noteIn.addEventListener('change', save);
    const del = div.querySelector('.btn--danger');
    if (del) del.addEventListener('click', () => {
      state.customFirsts = state.customFirsts.filter((c) => c.id !== item.id);
      touch('firsts'); schedulePush('firsts'); renderFirsts();
    });
    return div;
  }
  function renderFirsts() {
    const list = $('#firstsList');
    list.innerHTML = '';
    FIRSTS.forEach((f) => {
      const item = state.firsts[f.key] || { label: f.label, hint: f.hint, date: '', note: '', done: false };
      state.firsts[f.key] = item;
      list.appendChild(firstRow(item, false));
    });
    state.customFirsts.forEach((c) => list.appendChild(firstRow(c, true)));
  }
  function bindFirsts() {
    $('#customFirstForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const label = $('#customFirstLabel').value.trim();
      if (!label) return;
      state.customFirsts.push({ id: uid(), label, date: '', note: '', done: false });
      $('#customFirstLabel').value = '';
      touch('firsts'); schedulePush('firsts'); renderFirsts();
    });
  }

  /* ── 첫돌 준비 ── */
  const PREP = [
    { key: 'p90', when: 'D-90 · 2028. 1. 13쯤', label: '🎂 돌잔치 여부·규모 결정', hint: '가족끼리 소규모 스몰돌? 식당? 홈파티?' },
    { key: 'p90b', when: 'D-90 · 2028. 1. 13쯤', label: '📍 장소 예약', hint: '대관료·식사비·최소 보증 인원 확인' },
    { key: 'p60', when: 'D-60 · 2028. 2. 12쯤', label: '📸 돌스냅 촬영 예약', hint: '스튜디오 or 셀프, 돌복·소품 포함 여부' },
    { key: 'p60b', when: 'D-60 · 2028. 2. 12쯤', label: '👗 아기·부모 의상 준비', hint: '한복 or 드레스·턱시도, 대여도 가능' },
    { key: 'p30', when: 'D-30 · 2028. 3. 13쯤', label: '✉️ 초대장 발송', hint: '참석 인원 확정' },
    { key: 'p30b', when: 'D-30 · 2028. 3. 13쯤', label: '🎀 돌상 소품 준비', hint: '케이크, 오색실, 복주머니, 돌잡이 물품' },
    { key: 'p14', when: 'D-14 · 2028. 3. 29쯤', label: '🎥 성장영상·사진 정리', hint: '신생아~12개월, 월령별로 골라두기' },
    { key: 'p14b', when: 'D-14 · 2028. 3. 29쯤', label: '🎁 답례품 결정', hint: '수량·포장·배송' },
    { key: 'p7', when: 'D-7 · 2028. 4. 5쯤', label: '🛒 장보기 · 답례품 구매', hint: '축하영상 요청도 이때' },
    { key: 'p7b', when: 'D-7 · 2028. 4. 5쯤', label: '👥 참석 인원 최종 확인', hint: '아기 낮잠·이유식 시간과 겹치지 않게' },
    { key: 'p1', when: 'D-1 · 2028. 4. 11', label: '👜 아기용품·의상 미리 챙기기', hint: '기저귀, 여벌 옷, 이유식·간식, 쪽쪽이' },
    { key: 'p0', when: 'D-day · 2028. 4. 12', label: '🎉 당일 — 컨디션 확인 · 진행 순서', hint: '환영 인사 → 돌잡이 → 성장영상 → 케이크' }
  ];
  const FIFTY = [
    { key: 'f1', label: '🎀 50일 사진 찍기', hint: '2027. 5. 31(월)' },
    { key: 'f2', label: '🍲 50일 떡·미역국 준비', hint: '가족 식사' },
    { key: 'f3', label: '🎁 50일 선물 정리', hint: '받은 선물 기록' }
  ];
  const HUNDRED = [
    { key: 'h1', label: '💯 백일상 준비', hint: '2027. 7. 20(화)' },
    { key: 'h2', label: '📸 백일 사진 찍기', hint: '같은 곳·같은 포즈' },
    { key: 'h3', label: '🎁 백일 선물 정리', hint: '받은 선물 기록' },
    { key: 'h4', label: '📝 백일 편지 한 통', hint: '편지 탭에서 3개월 편지로' }
  ];
  function prepRow(item, bucket, key) {
    const st = state[bucket][key] || { done: false, cost: '' };
    state[bucket][key] = st;
    const div = document.createElement('div');
    div.className = 'row' + (st.done ? ' row--done' : '');
    div.innerHTML = `
      <input type="checkbox" ${st.done ? 'checked' : ''} aria-label="완료">
      <div class="row__main">
        <div class="row__title">${esc(item.label)}</div>
        <div class="row__meta">${esc(item.when || item.hint || '')} · 비용
          <input type="number" min="0" step="1000" placeholder="0" value="${esc(st.cost || '')}" aria-label="비용(원)"> 원
        </div>
      </div>`;
    const cb = div.querySelector('input[type="checkbox"]');
    const cost = div.querySelector('input[type="number"]');
    const save = () => { st.done = cb.checked; st.cost = cost.value;
      div.classList.toggle('row--done', st.done);
      touch('prep'); schedulePush('prep'); renderPrepTotal(); };
    cb.addEventListener('change', save);
    cost.addEventListener('change', save);
    return div;
  }
  function renderPrepTotal() {
    let total = 0;
    for (const b of ['prep', 'fifty', 'hundred'])
      for (const k of Object.keys(state[b] || {})) total += Number(state[b][k].cost) || 0;
    $('#prepTotal').textContent = won(total);
  }
  function renderPrep() {
    const list = $('#prepList'); list.innerHTML = '';
    PREP.forEach((p) => list.appendChild(prepRow(p, 'prep', p.key)));
    const fl = $('#fiftyList'); fl.innerHTML = '';
    FIFTY.forEach((p) => fl.appendChild(prepRow(p, 'fifty', p.key)));
    const hl = $('#hundredList'); hl.innerHTML = '';
    HUNDRED.forEach((p) => hl.appendChild(prepRow(p, 'hundred', p.key)));
    renderPrepTotal();
  }

  /* ── 편지 · 슬라이드쇼 ── */
  function monthOptions() {
    const sel = $('#letterMonth');
    sel.innerHTML = '';
    for (let m = 0; m <= 12; m++) {
      const o = document.createElement('option');
      o.value = String(m);
      o.textContent = m === 0 ? '신생아' : m + '개월';
      sel.appendChild(o);
    }
    sel.value = String(monthOf(new Date()));
  }
  function renderLetter() {
    const m = $('#letterMonth').value;
    $('#letterText').value = (state.letters[m] && state.letters[m].text) || '';
  }
  function bindLetters() {
    monthOptions();
    renderLetter();
    $('#letterMonth').addEventListener('change', renderLetter);
    $('#letterSave').addEventListener('click', () => {
      const m = $('#letterMonth').value;
      state.letters[m] = { text: $('#letterText').value, updatedAt: Date.now() };
      touch('letters'); schedulePush('letters');
      alert('편지를 저장했어요. 💌');
    });
  }
  function slideItems() {
    const items = [];
    for (let m = 0; m <= 12; m++) {
      (state.photos[String(m)] || []).forEach((p) => items.push({ m, ...p }));
    }
    return items;
  }
  let slideIdx = 0;
  function renderSlide() {
    const items = slideItems();
    const img = $('#slideImg'), cap = $('#slideCap');
    if (!items.length) { img.hidden = true; cap.textContent = '아직 사진이 없어요. 월령 사진 탭에서 올려보세요.'; return; }
    slideIdx = Math.max(0, Math.min(slideIdx, items.length - 1));
    const it = items[slideIdx];
    img.src = it.data; img.hidden = false;
    cap.textContent = `${monthLabel(it.m)} · ${it.date || ''} ${it.cap ? '· ' + it.cap : ''} (${slideIdx + 1}/${items.length})`;
  }
  function bindSlide() {
    $('#slidePrev').addEventListener('click', () => { slideIdx--; renderSlide(); });
    $('#slideNext').addEventListener('click', () => { slideIdx++; renderSlide(); });
  }

  /* ── 전체 렌더 · 시작 ── */
  function renderAll() {
    renderHero(); renderPhotos(); renderPoster(); renderGrowth(); renderFirsts(); renderPrep(); renderLetter(); renderSlide();
  }
  bindTabs(); bindPoster(); bindModal(); bindGrowth(); bindFirsts(); bindLetters(); bindSlide();
  renderAll();
  initSync();
  setInterval(() => { renderHero(); }, 60000);

  /* ── 맨 위로 버튼 ── */
  const toTop = $('#toTop');
  const onScroll = () => toTop.classList.toggle('is-on', window.scrollY > 320);
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
})();
