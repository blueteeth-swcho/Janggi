/*!
 * app.js — 장기 · 楚漢 (mobile)
 */
(function () {
  'use strict';

  var J = window.Janggi;
  var $ = function (id) { return document.getElementById(id); };

  /* index.html 의 스크립트 쿼리(?v=N)를 워커 URL에도 그대로 붙여,
     규칙·엔진 스크립트가 브라우저/PWA 캐시에 남은 옛 판으로 뜨는 일을 막는다. */
  var VER = (function () {
    var s = document.currentScript && document.currentScript.src;
    var m = s && s.match(/\?v=[^&]*/);
    return m ? m[0] : '';
  })();

  var VB_W = 950, VB_H = 1050, PAD = 75, CELL = 100;
  var STORE_KEY = 'janggi.mobile.v1';

  /* 난이도 — Fairy-Stockfish 는 Skill Level(0~20)·탐색 깊이·시간으로,
     폴백(내장 엔진)은 자체 탐색 깊이·시간으로 조절한다. */
  var LEVELS = {
    beginner: {
      key: 'beginner', label: '입문', sub: '≈15급',
      skill: 0, depth: 5, movetime: 150,
      js: { movetime: 200, maxDepth: 2, minDepth: 2 }
    },
    easy: {
      key: 'easy', label: '초급', sub: '≈10급',
      skill: 4, depth: 7, movetime: 300,
      js: { movetime: 450, maxDepth: 3, minDepth: 2 }
    },
    medium: {
      key: 'medium', label: '중급', sub: '≈5급',
      skill: 9, depth: 10, movetime: 600,
      js: { movetime: 1000, maxDepth: 4, minDepth: 3 }
    },
    hard: {
      key: 'hard', label: '고수', sub: '≈1급',
      skill: 15, depth: 14, movetime: 1100,
      js: { movetime: 2200, maxDepth: 8, minDepth: 4 }
    },
    master: {
      key: 'master', label: '최고수', sub: '단급',
      skill: 20, depth: 24, movetime: 1800,
      js: { movetime: 3200, maxDepth: 9, minDepth: 5 }
    }
  };

  /* ─────────────── 좌표 변환 (앱 보드 ↔ UCI/FEN) ───────────────
     앱: idx = y*9 + x, y=0 위(한 진영) ~ y=9 아래(초 진영)
     FEN: 1행이 위(한), 10행이 아래(초) — y = 10 - rank, x = file - 'a' */

  var FEN_CHAR = { 1: 'K', 2: 'A', 3: 'B', 4: 'N', 5: 'R', 6: 'C', 7: 'P' };

  function fenOf(b, turn) {
    var rows = [];
    for (var y = 0; y < 10; y++) {
      var s = '', empty = 0;
      for (var x = 0; x < 9; x++) {
        var p = b[y * 9 + x];
        if (p === 0) { empty++; continue; }
        if (empty) { s += empty; empty = 0; }
        var ch = FEN_CHAR[Math.abs(p)];
        s += p > 0 ? ch : ch.toLowerCase();
      }
      if (empty) s += empty;
      rows.push(s);
    }
    return rows.join('/') + ' ' + (turn === J.CHO ? 'w' : 'b') + ' - - 0 1';
  }

  var UCI_RE = /^([a-i])(10|[1-9])([a-i])(10|[1-9])$/;

  function uciToMove(str) {
    var m = UCI_RE.exec(String(str || ''));
    if (!m) return -1;
    var x1 = m[1].charCodeAt(0) - 97, y1 = 10 - parseInt(m[2], 10);
    var x2 = m[3].charCodeAt(0) - 97, y2 = 10 - parseInt(m[4], 10);
    if (y1 < 0 || y1 > 9 || y2 < 0 || y2 > 9) return -1;
    return (y1 * 9 + x1) * 100 + (y2 * 9 + x2);
  }

  /* ─────────────── AI 엔진 (Fairy-Stockfish WASM + 폴백) ─────────────── */

  var Fairy = (function () {
    var worker = null;
    var status = 'idle';          // idle | loading | ready | failed
    var name = '';
    var seq = 0;
    var pending = {};
    var waiters = [];

    function boot() {
      if (status === 'loading' || status === 'ready') return;
      status = 'loading';
      try {
        worker = new Worker('engine-fairy.js' + VER);
      } catch (e) {
        status = 'failed';
        drain();
        return;
      }
      worker.onmessage = function (e) { onMessage(e.data || {}); };
      worker.onerror = function (e) { fail(e && e.message ? e.message : 'worker error'); };
    }

    function fail(reason) {
      if (status === 'failed') return;
      status = 'failed';
      try { console.warn('Fairy-Stockfish 사용 불가:', reason); } catch (e) {}
      drain();
    }

    function onMessage(d) {
      if (d.cmd === 'ready') {
        name = d.engine || 'Fairy-Stockfish';
        status = 'ready';
        drain();
        return;
      }
      if (d.cmd === 'init-error') { fail(d.message); return; }
      if (d.cmd === 'result' || d.cmd === 'error') {
        var cb = pending[d.id];
        if (cb) { delete pending[d.id]; cb(d.cmd === 'result' ? d : null); }
      }
    }

    function drain() {
      var list = waiters;
      waiters = [];
      for (var i = 0; i < list.length; i++) {
        clearTimeout(list[i].timer);
        if (status === 'ready') list[i].start();
        else list[i].resolve(null);
      }
      if (!state.over) renderStatus();
    }

    function start(req, resolve) {
      var id = ++seq;
      pending[id] = resolve;
      worker.postMessage({
        cmd: 'go', id: id, fen: req.fen,
        skill: req.skill, depth: req.depth, movetime: req.movetime
      });
      setTimeout(function () {
        if (!pending[id]) return;
        var cb = pending[id];
        delete pending[id];
        cb(null);
      }, (req.movetime || 800) + 15000);
    }

    function think(req) {
      return new Promise(function (resolve) {
        if (status === 'ready') { start(req, resolve); return; }
        if (status === 'failed') { resolve(null); return; }
        if (status === 'idle') boot();
        var w = { resolve: resolve, timer: 0 };
        w.start = function () { start(req, resolve); };
        w.timer = setTimeout(function () {
          var i = waiters.indexOf(w);
          if (i >= 0) waiters.splice(i, 1);
          resolve(null);
        }, 20000);
        waiters.push(w);
      });
    }

    return {
      boot: boot,
      think: think,
      newGame: function () { if (worker && status === 'ready') worker.postMessage({ cmd: 'newgame' }); },
      status: function () { return status; },
      ready: function () { return status === 'ready'; },
      label: function () {
        if (status === 'ready') return 'Fairy-Stockfish (WASM)';
        if (status === 'loading') return '엔진 준비 중…';
        return '내장 엔진 (폴백)';
      }
    };
  })();

  /* ─────────────── 훈수 (최선 5수) ─────────────── */

  var HINT_PLIES = 5;

  var hint = {
    on: false,
    busy: false,
    line: [],
    reqId: 0,
    depth: 0,
    engine: '',
    turn: 0
  };

  function fmt(v) { return Math.round(v * 10) / 10; }

  /* 요약 칩용 짧은 좌표 표기: (1,7)→(1,6) → 1,7→1,6 */
  function hintCoord(m) {
    return (J.xOf((m / 100) | 0) + 1) + ',' + (J.yOf((m / 100) | 0) + 1) + '→' +
      (J.xOf(m % 100) + 1) + ',' + (J.yOf(m % 100) + 1);
  }

  /* 판 좌표(좌상단 원점)로 변환 — 판이 뒤집혀 있으면 180도 회전 */
  function hintPoint(sq) {
    var x = PAD + (sq % 9) * CELL;
    var y = PAD + ((sq / 9) | 0) * CELL;
    if (state.flipped) { x = VB_W - x; y = VB_H - y; }
    return { x: x, y: y };
  }

  function clearHint() {
    hint.on = false;
    hint.busy = false;
    hint.line = [];
    hint.reqId++;
    state.hintPending = null;
    var svg = $('hintLayer');
    if (svg && svg.innerHTML) svg.innerHTML = '';
    var bar = $('hintBar');
    if (bar) bar.hidden = true;
    var txt = $('hintText');
    if (txt) txt.innerHTML = '';
    updateHintBtn();
  }

  function updateHintBtn() {
    var b = $('btnHint');
    if (!b) return;
    var g = state.game;
    var can = !g.over && !state.thinking && g.turn === state.userSide;
    /* 훈수가 켜져 있으면 다시 눌러 끌 수 있도록 항상 활성 */
    b.disabled = !hint.on && !can;
    b.classList.toggle('on', hint.on);
    b.classList.toggle('busy', hint.busy);
    b.setAttribute('aria-pressed', hint.on ? 'true' : 'false');
  }

  /* 엔진이 준 수열을 우리 규칙으로 하나씩 검증해 5수 라인을 만든다 */
  function buildHintLine(g, moves) {
    var b = new Int8Array(g.b.length);
    b.set(g.b);
    var side = g.turn;
    var out = [];
    for (var i = 0; i < moves.length && out.length < HINT_PLIES; i++) {
      var m = moves[i];
      if (!m || m < 0) break;
      var from = (m / 100) | 0, to = m % 100;
      if (from === to) break;                       // 한수 쉼 — 수순 끝
      var p = b[from];
      if (!p || J.signOf(p) !== side) break;
      var cap = J.doMove(b, m);
      if (J.inCheck(b, side) || J.typeOf(cap) === J.KING) { J.undoMoveRaw(b, m, cap); break; }
      out.push({
        m: m, from: from, to: to, side: side, cap: cap,
        glyph: J.GLYPH[side + ':' + J.typeOf(b[to])]
      });
      side = -side;
    }
    return out;
  }

  function renderHint() {
    var svg = $('hintLayer');
    if (!svg) return;
    if (!hint.on || !hint.line.length) {
      if (svg.innerHTML) svg.innerHTML = '';
      return;
    }

    var out = [];
    for (var i = 0; i < hint.line.length; i++) {
      var e = hint.line[i];
      var mine = e.side === state.userSide;
      var p1 = hintPoint(e.from), p2 = hintPoint(e.to);
      var color = mine ? '#17a878' : '#ef8f2c';
      var w = i === 0 ? 10.5 : (i === 2 ? 8 : 6.6);
      var op = i === 0 ? 1 : (i === 4 ? 0.82 : 0.92);
      var dash = mine ? '' : ' stroke-dasharray="18 12"';

      var dx = p2.x - p1.x, dy = p2.y - p1.y;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1) continue;
      var ux = dx / len, uy = dy / len;
      var nx = -uy, ny = ux;                        // 진행 방향의 법선
      var sx, sy, ex, ey, cx, cy;
      var short = len < 170;

      if (short) {
        /* 한 칸짜리 짧은 수는 기물 사이로 화살이 보이지 않는다.
           기물 위로 크게 휘어 넘기되, 판 밖으로 나가지 않는 쪽(가능하면 위쪽)을 고른다. */
        var midX = (p1.x + p2.x) / 2, midY = (p1.y + p2.y) / 2;
        var pick = null, best = -1e9;
        for (var sd = 0; sd < 2; sd++) {
          var vx = sd ? -nx : nx, vy = sd ? -ny : ny;
          var qx = midX + vx * 70, qy = midY + vy * 70;
          var room = Math.min(qx - 30, 920 - qx, qy - 30, 1020 - qy);
          var score = room + (vy < 0 ? 16 : 0);
          if (score > best) { best = score; pick = { x: vx, y: vy }; }
        }
        nx = pick.x; ny = pick.y;
        sx = p1.x + nx * 40; sy = p1.y + ny * 40;
        ex = p2.x + nx * 26; ey = p2.y + ny * 26;
        cx = midX + nx * 108; cy = midY + ny * 108;
      } else {
        sx = p1.x + ux * 30; sy = p1.y + uy * 30;
        ex = p2.x - ux * 44; ey = p2.y - uy * 44;
        cx = (sx + ex) / 2; cy = (sy + ey) / 2;     // 곧은 화살
      }

      var shaft = Math.sqrt((ex - sx) * (ex - sx) + (ey - sy) * (ey - sy));
      if (shaft < 10) continue;
      var head = Math.max(13, Math.min(24, shaft * 0.42));
      var hw = head * 0.55;
      var tx = ex - cx, ty = ey - cy;
      var tl = Math.sqrt(tx * tx + ty * ty) || 1;
      tx /= tl; ty /= tl;
      if (short) { tx = -nx; ty = -ny; }            // 짧은 수는 목적 칸을 향해 꽂히게
      var hx = ex - tx * head, hy = ey - ty * head;
      var d = 'M' + fmt(sx) + ' ' + fmt(sy) + ' Q' + fmt(cx) + ' ' + fmt(cy) + ' ' + fmt(hx) + ' ' + fmt(hy);

      out.push('<path class="h-ar" d="' + d + '" fill="none" stroke="rgba(28,16,6,.34)" stroke-width="' +
        (w + 5) + '" stroke-linecap="round" opacity="' + fmt(op * 0.5) + '"' + dash + '/>');
      out.push('<path class="h-ar" d="' + d + '" fill="none" stroke="' + color + '" stroke-width="' + w +
        '" stroke-linecap="round" opacity="' + op + '"' + dash + '/>');
      out.push('<polygon class="h-ar" points="' +
        fmt(ex) + ',' + fmt(ey) + ' ' +
        fmt(hx + ty * hw) + ',' + fmt(hy - tx * hw) + ' ' +
        fmt(hx - ty * hw) + ',' + fmt(hy + tx * hw) +
        '" fill="' + color + '" opacity="' + op + '"/>');

      /* 번호 배지 ①②③④⑤ — 화살이 휘는 쪽 반대편, 수의 출발점 옆에 붙인다 */
      var r = i === 0 ? 19 : 16.5;
      var bx = p1.x + ux * 30 - nx * 30;
      var by = p1.y + uy * 30 - ny * 30;
      bx = Math.max(26, Math.min(VB_W - 26, bx));
      by = Math.max(26, Math.min(VB_H - 26, by));
      out.push('<g class="h-badge">' +
        '<circle cx="' + fmt(bx) + '" cy="' + fmt(by) + '" r="' + r + '" fill="' + (mine ? '#0e6d4f' : '#a85a10') +
        '" stroke="rgba(255,246,224,.92)" stroke-width="2.4"/>' +
        '<text x="' + fmt(bx) + '" y="' + fmt(by + 1) + '" text-anchor="middle" dominant-baseline="central"' +
        ' font-size="' + (i === 0 ? 21 : 18) + '" font-weight="800" fill="#fff9ea"' +
        ' font-family="-apple-system, system-ui, sans-serif">' + (i + 1) + '</text></g>');
    }
    svg.innerHTML = out.join('');
  }

  function renderHintBar() {
    var bar = $('hintBar'), txt = $('hintText'), tag = $('hintTag');
    if (!bar || !txt) return;
    if (!hint.on) { bar.hidden = true; txt.innerHTML = ''; return; }
    bar.hidden = false;
    if (hint.busy) {
      txt.innerHTML = '<span class="hint-loading">최선의 5수를 계산하는 중</span>';
      return;
    }
    if (!hint.line.length) { bar.hidden = true; return; }
    var parts = [];
    for (var i = 0; i < hint.line.length; i++) {
      var e = hint.line[i];
      var mine = e.side === state.userSide;
      parts.push('<span class="hint-mv ' + (mine ? 'my' : 'op') + '"><b>' + (i + 1) + '</b>' +
        e.glyph + ' ' + hintCoord(e.m) + '</span>');
    }
    txt.innerHTML = parts.join('');
    if (tag) {
      tag.textContent = '💡 훈수';
      tag.title = (hint.engine === 'fairy' ? 'Fairy-Stockfish' : '내장 엔진') +
        (hint.depth ? ' d' + hint.depth : '');
    }
  }

  function askJsHint(g, id, done) {
    var payload = {
      cmd: 'pv', id: id,
      board: Array.from(g.b), side: g.turn,
      opts: { length: HINT_PLIES, movetime: 1200, depth: 4, dumSide: -state.firstSide }
    };
    var handle = function (res) {
      if (id !== hint.reqId || !hint.on) return;
      var line = res && res.line ? buildHintLine(g, res.line) : null;
      done(line, { engine: 'js', depth: (res && res.depth) || 0 });
    };
    if (state.worker) {
      var req = { id: id, handle: null };
      var guard = setTimeout(function () {
        if (state.hintPending === req) {
          state.hintPending = null;
          handle(null);
        }
      }, 9000);
      req.handle = function (res) { clearTimeout(guard); handle(res); };
      state.hintPending = req;
      state.worker.postMessage(payload);
      return;
    }
    if (window.JanggiEngine && window.JanggiEngine.pvLine) {
      setTimeout(function () {
        if (id !== hint.reqId || !hint.on) return;
        var res = null;
        try { res = window.JanggiEngine.pvLine(payload.board, payload.side, payload.opts); }
        catch (e) { console.warn('훈수 계산 오류', e); }
        handle(res);
      }, 30);
      return;
    }
    handle(null);
  }

  function computeHint() {
    var g = state.game;
    var id = ++hint.reqId;
    hint.on = true;
    hint.busy = true;
    hint.line = [];
    hint.turn = g.turn;
    hint.depth = 0;
    hint.engine = '';
    updateHintBtn();
    renderHint();
    renderHintBar();
    Sound.select();

    var fen = fenOf(g.b, g.turn);

    var settled = false;
    var guard = 0;
    var done = function (line, meta) {
      if (id !== hint.reqId || !hint.on || settled) return;
      settled = true;
      clearTimeout(guard);
      hint.busy = false;
      if (!line || !line.length) {
        clearHint();
        showBanner('훈수를 찾지 못했습니다', 1200);
        return;
      }
      hint.line = line;
      hint.engine = (meta && meta.engine) || '';
      hint.depth = (meta && meta.depth) || 0;
      updateHintBtn();
      renderHint();
      renderHintBar();
    };

    var tryJs = function () {
      if (id !== hint.reqId || !hint.on || settled) return;
      askJsHint(g, id, done);
    };

    /* WASM 엔진이 준비 중이라 늦어지면 4.2초 뒤 내장 엔진 결과로 먼저 보여 준다 */
    guard = setTimeout(tryJs, 4200);

    /* 난이도와 무관하게 충분히 강하게(전력) — 6~10수급 주요 변화 */
    Fairy.think({ fen: fen, skill: 20, depth: 14, movetime: 1400 })
      .then(function (res) {
        if (id !== hint.reqId || !hint.on || settled) return;
        if (res && res.pv && res.pv.length) {
          var moves = [];
          for (var i = 0; i < res.pv.length; i++) moves.push(uciToMove(res.pv[i]));
          var line = buildHintLine(g, moves);
          if (line.length) { done(line, { engine: 'fairy', depth: res.depth || 0 }); return; }
        }
        tryJs();
      })
      .catch(tryJs);
  }

  function toggleHint() {
    if (hint.on) { clearHint(); return; }        // 다시 눌러 끄기
    var g = state.game;
    if (g.over) { showBanner('대국이 끝났습니다', 1000); return; }
    if (state.thinking || g.turn !== state.userSide) {
      showBanner('AI가 두는 중엔 훈수를 볼 수 없어요', 1200);
      Sound.invalid();
      return;
    }
    computeHint();
  }

  var FORM_INFO = [
    ['masangmasang', '마상마상', '왼귀마'],
    ['sangmamasang', '상마마상', '오른귀마'],
    ['masangsangma', '마상상마', '원앙마'],
    ['sangmasangma', '상마상마', '양귀마']
  ];

  /* ─────────────── 상태 ─────────────── */

  var state = {
    game: new J.Game(),
    userSide: J.CHO,
    firstSide: J.CHO,
    level: 'medium',
    choForm: 'masangmasang',
    hanForm: 'masangmasang',
    userForm: 'masangmasang',
    aiForm: 'masangmasang',
    sound: true,
    selected: null,
    legal: [],
    thinking: false,
    reqId: 0,
    worker: null,
    flipped: false,
    over: false,
    lastEngine: null,
    lastDepth: 0,
    hintPending: null
  };

  /* ─────────────── 효과음 ─────────────── */

  var Sound = (function () {
    var ctx = null, master = null, muted = false;

    function ac() {
      if (muted) return null;
      try {
        if (!ctx) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          ctx = new AC();
          master = ctx.createGain();
          master.gain.value = 0.85;
          master.connect(ctx.destination);
        }
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
      } catch (e) { return null; }
    }

    function wood(freq, dur, vol) {
      var c = ac(); if (!c) return;
      var t = c.currentTime;

      var o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.45), t + dur);
      var g = c.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + dur + 0.02);

      var len = Math.max(1, Math.floor(c.sampleRate * 0.045));
      var buf = c.createBuffer(1, len, c.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      var src = c.createBufferSource();
      src.buffer = buf;
      var bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq * 3.4;
      bp.Q.value = 1.1;
      var ng = c.createGain();
      ng.gain.value = vol * 1.15;
      src.connect(bp); bp.connect(ng); ng.connect(master);
      src.start(t);
    }

    function bell(freq, dur, vol, delay) {
      var c = ac(); if (!c) return;
      var t = c.currentTime + (delay || 0);
      var o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, t);
      var g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + dur + 0.02);
    }

    return {
      setMuted: function (m) { muted = !m; },
      unlock: function () { ac(); },
      move: function () { wood(340, 0.085, 0.34); },
      capture: function () { wood(180, 0.15, 0.42); bell(520, 0.12, 0.08, 0.01); },
      select: function () { wood(620, 0.035, 0.1); },
      check: function () { bell(1046, 0.28, 0.16); bell(784, 0.42, 0.12, 0.09); },
      win: function () { bell(784, 0.3, 0.16); bell(1046, 0.3, 0.16, 0.13); bell(1318, 0.5, 0.16, 0.27); },
      lose: function () { bell(392, 0.4, 0.15); bell(311, 0.55, 0.13, 0.16); },
      invalid: function () { wood(120, 0.09, 0.22); }
    };
  })();

  /* ─────────────── 판 그리기 ─────────────── */

  function buildGrid() {
    var p = [];
    var topMark = state.flipped ? '楚' : '漢';
    var botMark = state.flipped ? '漢' : '楚';
    p.push('<rect class="frame" x="12" y="12" width="926" height="1026" rx="12" stroke-width="6"/>');
    p.push('<rect class="frame" x="34" y="34" width="882" height="982" rx="5" stroke-width="1.7" opacity=".55"/>');

    for (var i = 0; i < 9; i++) {
      var x = PAD + i * CELL;
      p.push('<line class="ln' + (i === 0 || i === 8 ? ' b' : '') + '" x1="' + x + '" y1="' + PAD +
        '" x2="' + x + '" y2="' + (PAD + 900) + '"/>');
    }
    for (var j = 0; j < 10; j++) {
      var y = PAD + j * CELL;
      p.push('<line class="ln' + (j === 0 || j === 9 ? ' b' : '') + '" x1="' + PAD + '" y1="' + y +
        '" x2="' + (PAD + 800) + '" y2="' + y + '"/>');
    }

    [0, 7].forEach(function (row) {
      var y0 = PAD + row * CELL;
      var x0 = PAD + 300, x1 = PAD + 500;
      p.push('<rect class="pal" x="' + x0 + '" y="' + y0 + '" width="200" height="200" fill="none"/>');
      p.push('<line class="pal" x1="' + x0 + '" y1="' + y0 + '" x2="' + x1 + '" y2="' + (y0 + 200) + '"/>');
      p.push('<line class="pal" x1="' + x1 + '" y1="' + y0 + '" x2="' + x0 + '" y2="' + (y0 + 200) + '"/>');
    });

    p.push('<text class="wm" x="475" y="' + (PAD + 148) + '" font-size="132">' + topMark + '</text>');
    p.push('<text class="wm" x="475" y="' + (PAD + 848) + '" font-size="132">' + botMark + '</text>');

    $('grid').innerHTML = p.join('');
  }

  function pctLeft(x) { return ((PAD + x * CELL) / VB_W * 100) + '%'; }
  function pctTop(y) { return ((PAD + y * CELL) / VB_H * 100) + '%'; }

  function pieceEl(sq, p) {
    var el = document.createElement('div');
    el.className = 'piece ' + (p > 0 ? 'cho' : 'han');
    el.dataset.sq = String(sq);
    el.style.left = pctLeft(sq % 9);
    el.style.top = pctTop((sq / 9) | 0);
    var g = document.createElement('div');
    g.className = 'pc-body';
    var s = document.createElement('span');
    s.className = 'pc-glyph';
    s.textContent = J.GLYPH[(p > 0 ? 1 : -1) + ':' + Math.abs(p)];
    g.appendChild(s);
    el.appendChild(g);
    return el;
  }

  function renderPieces(anim) {
    var layer = $('pieces');
    var b = state.game.b;
    var ghost = null;

    if (anim && anim.cap && !anim.pass) {
      var old = layer.querySelector('[data-sq="' + anim.to + '"]');
      if (old) {
        ghost = old.cloneNode(true);
        ghost.classList.add('dying');
        ghost.style.left = pctLeft(anim.to % 9);
        ghost.style.top = pctTop((anim.to / 9) | 0);
      }
    }

    layer.innerHTML = '';
    for (var i = 0; i < 90; i++) {
      if (b[i] !== 0) layer.appendChild(pieceEl(i, b[i]));
    }

    if (ghost) {
      layer.appendChild(ghost);
      setTimeout(function () { if (ghost.parentNode) ghost.parentNode.removeChild(ghost); }, 280);
    }

    if (anim && !anim.pass && anim.from >= 0) {
      var el = layer.querySelector('[data-sq="' + anim.to + '"]');
      if (el) {
        var fl = pctLeft(anim.from % 9), ft = pctTop((anim.from / 9) | 0);
        el.style.transition = 'none';
        el.style.left = fl;
        el.style.top = ft;
        void el.offsetWidth;
        el.style.transition = '';
        el.style.left = pctLeft(anim.to % 9);
        el.style.top = pctTop((anim.to / 9) | 0);
      }
    }
  }

  function markEl(cls, x, y) {
    var d = document.createElement('div');
    d.className = 'mark ' + cls;
    d.style.left = pctLeft(x);
    d.style.top = pctTop(y);
    return d;
  }

  function renderMarks() {
    var layer = $('marks');
    var g = state.game;
    layer.innerHTML = '';

    if (g.lastMove && !g.lastMove.pass && g.lastMove.from >= 0) {
      layer.appendChild(markEl('last', g.lastMove.from % 9, (g.lastMove.from / 9) | 0));
      layer.appendChild(markEl('last', g.lastMove.to % 9, (g.lastMove.to / 9) | 0));
    }

    for (var i = 0; i < state.legal.length; i++) {
      var to = state.legal[i];
      var tx = to % 9, ty = (to / 9) | 0;
      layer.appendChild(markEl(g.b[to] !== 0 ? 'ring' : 'dot', tx, ty));
    }

    if (state.selected) layer.appendChild(markEl('sel', state.selected.x, state.selected.y));

    if (!g.over && g.inCheck(g.turn)) {
      var k = J.findKing(g.b, g.turn);
      if (k >= 0) layer.appendChild(markEl('check', k % 9, (k / 9) | 0));
    }
  }

  /* ─────────────── 정보 바 ─────────────── */

  function sideLabel(side) { return side === J.CHO ? '초' : '한'; }
  function sideSeal(side) { return side === J.CHO ? '楚' : '漢'; }
  function isUser(side) { return side === state.userSide; }

  function renderHud() {
    var g = state.game;
    var topSide = state.flipped ? J.CHO : J.HAN;
    var botSide = -topSide;
    var dumSide = -state.firstSide;

    [['Top', topSide], ['Bottom', botSide]].forEach(function (pair) {
      var tag = pair[0], side = pair[1];
      var seal = $('seal' + tag);
      seal.textContent = sideSeal(side);
      seal.className = 'seal ' + (side === J.CHO ? 'cho' : 'han');
      $('name' + tag).textContent = sideLabel(side);
      var pts = g.points(side) + (side === dumSide ? 1.5 : 0);
      $('score' + tag).textContent = pts.toFixed(1);

      var caps = $('caps' + tag);
      caps.innerHTML = '';
      var taken = g.capturedBy(side);
      Object.keys(taken).sort(function (a, b) { return b - a; }).forEach(function (t) {
        var chip = document.createElement('span');
        chip.className = 'cap-chip ' + (side === J.CHO ? 'cho' : 'han');
        chip.innerHTML = (J.GLYPH[(side === J.CHO ? -1 : 1) + ':' + t] || '') +
          '<span class="n">' + taken[t] + '</span>';
        chip.title = J.TYPE_NAME[t] + ' ' + taken[t] + '개';
        caps.appendChild(chip);
      });

      var flag = $('flag' + tag);
      if (g.over && g.result && g.result.winner === side) {
        flag.textContent = '승';
        flag.className = 'hud-flag on';
      } else if (!g.over && g.turn === side) {
        flag.textContent = state.thinking && side !== state.userSide ? '…' : '차례';
        flag.className = 'hud-flag on';
      } else {
        flag.textContent = isUser(side) ? '나' : 'AI';
        flag.className = 'hud-flag';
      }
    });
  }

  function renderStatus() {
    var g = state.game;
    var st = $('statusText'), sub = $('statusSub');

    if (g.over && g.result) {
      var w = g.result.winner;
      st.textContent = w === 0 ? '무승부' : (isUser(w) ? '승리!' : '패배');
      sub.textContent = g.result.reason + ' · ' + (g.result.detail || '');
      return;
    }

    if (g.turn === state.userSide) {
      st.textContent = sideLabel(g.turn) + ' 차례 · 나';
      sub.textContent = state.legal.length ? '이동할 곳을 고르세요' : '기물을 눌러 이동';
      if (g.inCheck(g.turn)) sub.textContent = '장군! 궁을 지켜야 합니다';
    } else {
      st.textContent = sideLabel(g.turn) + ' 차례 · AI';
      sub.textContent = state.thinking ? '생각 중…' : 'AI가 둘 차례';
    }
  }

  function render(anim) {
    renderPieces(anim);
    renderMarks();
    renderHud();
    renderStatus();
    updateHintBtn();
    renderHint();
    syncPieceSize();
    save();
  }

  var bannerTimer = null;
  function showBanner(text, ms) {
    var el = $('banner');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 1100);
  }

  function syncPieceSize() {
    var rect = $('board').getBoundingClientRect();
    if (!rect.width) return;
    document.documentElement.style.setProperty('--pc', (rect.width * 92 / 950).toFixed(2) + 'px');
  }

  /* ─────────────── 대국 진행 ─────────────── */

  function startGame(cfg) {
    cfg = cfg || {};
    state.userSide = cfg.userSide || state.userSide || J.CHO;
    state.firstSide = cfg.firstSide || state.firstSide || J.CHO;
    state.level = cfg.level || state.level;
    state.userForm = cfg.userForm || state.userForm;
    state.aiForm = cfg.aiForm || state.aiForm;

    state.choForm = state.userSide === J.CHO ? state.userForm : state.aiForm;
    state.hanForm = state.userSide === J.HAN ? state.userForm : state.aiForm;

    state.game = new J.Game();
    state.game.setup(state.choForm, state.hanForm, state.firstSide);
    Fairy.newGame();
    state.selected = null;
    state.legal = [];
    state.thinking = false;
    state.over = false;
    state.reqId++;
    state.flipped = state.userSide === J.HAN;
    $('board').classList.toggle('flip', state.flipped);
    buildGrid();
    clearHint();

    render();
    syncPieceSize();
    if (state.game.turn !== state.userSide) scheduleAI();
  }

  function scheduleAI() {
    var g = state.game;
    if (g.over) return;
    if (g.turn === state.userSide) return;

    state.thinking = true;
    renderStatus();

    var id = ++state.reqId;
    var lvl = LEVELS[state.level] || LEVELS.medium;
    var t0 = Date.now();

    var apply = function (res) {
      if (id !== state.reqId) return;
      var wait = Math.max(0, 240 - (Date.now() - t0));
      setTimeout(function () {
        if (id !== state.reqId) return;
        applyAI(res);
      }, wait);
    };

    var fen = fenOf(g.b, g.turn);

    Fairy.think({ fen: fen, skill: lvl.skill, depth: lvl.depth, movetime: lvl.movetime })
      .then(function (res) {
        if (id !== state.reqId) return;
        var m = res ? pickMove(res) : null;
        if (m !== null) {
          state.lastEngine = 'fairy';
          state.lastDepth = res.depth || 0;
          apply({ move: m });
          return;
        }
        // WASM 엔진이 없거나 합법수를 못 내면 내장 엔진으로
        fallbackThink(id, apply);
      })
      .catch(function () { fallbackThink(id, apply); });
  }

  /* 엔진 후보 수 중 우리 규칙으로도 합법인 수를 고른다(교차 검증) */
  function pickMove(res) {
    var g = state.game;
    var cands = [];
    if (res.bestmove) cands.push(res.bestmove);
    (res.moves || []).forEach(function (s) { if (cands.indexOf(s) < 0) cands.push(s); });

    var passSeen = false;
    for (var i = 0; i < cands.length; i++) {
      var m = uciToMove(cands[i]);
      if (m < 0) continue;
      var from = (m / 100) | 0, to = m % 100;
      if (from === to) { passSeen = true; continue; }
      if (g.isLegal(m)) return m;
    }
    // 실제 수가 없고 엔진도 쉼을 제시했을 때만 한수 쉼
    if (passSeen && !g.inCheck(g.turn)) return -1;
    return null;
  }

  function fallbackThink(id, apply) {
    var g = state.game;
    state.lastEngine = 'js';
    var lvl = (LEVELS[state.level] || LEVELS.medium).js;
    var opts = { movetime: lvl.movetime, maxDepth: lvl.maxDepth, minDepth: lvl.minDepth, dumSide: -state.firstSide };
    var payload = { cmd: 'go', id: id, board: Array.from(g.b), side: g.turn, opts: opts };

    if (state.worker) {
      state.pending = { id: id, apply: apply };
      state.worker.postMessage(payload);
    } else {
      setTimeout(function () {
        try {
          apply(window.JanggiEngine.think(payload.board, payload.side, opts));
        } catch (e) {
          console.error('AI 오류', e);
          apply(null);
        }
      }, 40);
    }
  }

  function applyAI(res) {
    var g = state.game;
    state.thinking = false;
    clearHint();

    if (g.over) { render(); return; }

    // 둘 수 있는 수가 없으면 외통수/막힘으로 정리
    if (g.legalMoves(g.turn).length === 0) {
      g._updateStatus();
      finishGame();
      return;
    }

    var move = res ? res.move : 0;
    if (!res || move === -1 || move === 0) {
      // 엔진이 수를 못 냈다 — 한수 쉼으로 넘긴다
      var rec = g.pass();
      if (rec) {
        render(rec);
        afterMove(rec);
        return;
      }
      render();
      return;
    }

    var played = g.play(move);
    if (!played) {
      // 엔진이 둘 수 없는 수를 돌려준 경우
      state.thinking = false;
      finishGame();
      render();
      return;
    }
    if (played.cap) Sound.capture(); else Sound.move();
    render(played);
    afterMove(played);
  }

  function afterMove(rec) {
    if (rec && rec.check && !state.game.over) {
      showBanner('장군', 1200);
      Sound.check();
    }
    if (state.game.over) { finishGame(); return; }
    if (state.game.turn !== state.userSide) scheduleAI();
  }

  function playUserMove(fromSq, toSq) {
    var g = state.game;
    var m = fromSq * 100 + toSq;
    var rec = g.play(m);
    if (!rec) {
      Sound.invalid();
      state.selected = null;
      state.legal = [];
      renderMarks();
      return false;
    }
    state.selected = null;
    state.legal = [];
    clearHint();
    if (rec.cap) Sound.capture(); else Sound.move();
    render(rec);
    afterMove(rec);
    return true;
  }

  function finishGame() {
    var g = state.game;
    state.over = true;
    state.thinking = false;
    clearHint();
    render();
    if (!g.result) return;
    var w = g.result.winner;
    if (w === 0) {
      showBanner('무승부', 2000);
    } else if (isUser(w)) {
      Sound.win();
      showBanner('승리!', 2200);
    } else {
      Sound.lose();
      showBanner(g.result.reason, 2200);
    }
    setTimeout(openResult, 600);
  }

  function undoMove() {
    var g = state.game;
    state.reqId++;            // 진행 중인 AI 결과 무시
    state.thinking = false;
    clearHint();

    if (!g.history.length) {
      showBanner('무를 수 없음', 900);
      Sound.invalid();
      return;
    }

    var popped = 0;
    while (g.history.length && popped < 2) { g.unmake(); popped++; }
    while (g.history.length && g.turn !== state.userSide) { g.unmake(); }

    state.over = false;
    state.selected = null;
    state.legal = [];
    render();
    if (g.turn !== state.userSide) scheduleAI();
  }

  function passTurn() {
    var g = state.game;
    if (g.over || state.thinking) return;
    if (g.turn !== state.userSide) return;
    var rec = g.pass();
    if (!rec) {
      showBanner(g.inCheck(g.turn) ? '장군 중엔 쉴 수 없음' : '지금은 쉴 수 없음', 1200);
      Sound.invalid();
      return;
    }
    state.selected = null;
    state.legal = [];
    clearHint();
    Sound.move();
    render(rec);
    afterMove(rec);
  }

  /* ─────────────── 입력 ─────────────── */

  function pointToSquare(clientX, clientY) {
    var rect = $('board').getBoundingClientRect();
    var vx = (clientX - rect.left) / rect.width * VB_W;
    var vy = (clientY - rect.top) / rect.height * VB_H;
    var x = Math.round((vx - PAD) / CELL);
    var y = Math.round((vy - PAD) / CELL);
    if (x < 0 || x > 8 || y < 0 || y > 9) return null;
    if (Math.abs(vx - (PAD + x * CELL)) > CELL * 0.66) return null;
    if (Math.abs(vy - (PAD + y * CELL)) > CELL * 0.66) return null;
    if (state.flipped) { x = 8 - x; y = 9 - y; }
    return { x: x, y: y };
  }

  function tapSquare(x, y) {
    var g = state.game;
    if (!g || g.over || state.thinking) return false;
    if (g.turn !== state.userSide) return false;

    var idx = y * 9 + x;
    var p = g.b[idx];

    if (state.selected) {
      var sel = state.selected.y * 9 + state.selected.x;
      if (state.legal.indexOf(idx) >= 0) {
        return playUserMove(sel, idx);
      }
      if (idx === sel) {
        state.selected = null; state.legal = []; renderMarks(); renderStatus();
        return true;
      }
    }

    if (p !== 0 && J.signOf(p) === state.userSide) {
      state.selected = { x: x, y: y };
      state.legal = g.movesFrom(x, y);
      Sound.select();
      renderMarks();
      renderStatus();
      return true;
    }

    if (state.selected) {
      state.selected = null; state.legal = []; renderMarks(); renderStatus();
    }
    return false;
  }

  /* ─────────────── 시트 ─────────────── */

  function openSheet(title, html, mount) {
    $('sheetTitle').textContent = title;
    $('sheetBody').innerHTML = html;
    $('backdrop').hidden = false;
    if (mount) mount($('sheetBody'));
  }
  function closeSheet() { $('backdrop').hidden = true; }

  function segBtn(value, label, sub, on, group) {
    return '<button type="button" data-group="' + group + '" data-value="' + value + '"' +
      (on ? ' class="on"' : '') + '>' + label + (sub ? '<small>' + sub + '</small>' : '') + '</button>';
  }

  function openSetup() {
    var userForm = state.userForm;
    var aiForm = state.aiForm;
    var userSide = state.userSide;
    var firstSide = state.firstSide;
    var level = state.level;

    function formButtons(sel, group) {
      return FORM_INFO.map(function (f) {
        var g = J.FORMATIONS[f[0]].map(function (t) { return t === J.ELEPHANT ? '象' : '馬'; }).join('');
        return '<button type="button" data-group="' + group + '" data-value="' + f[0] + '" data-form="' + f[0] + '"' +
          (f[0] === sel ? ' class="on"' : '') + '>' +
          '<span class="h">' + g + '</span><span class="t">' + f[1] + ' · ' + f[2] + '</span></button>';
      }).join('');
    }

    var html =
      '<div class="field"><label>내 진영</label><div class="seg" data-group="userSide">' +
      segBtn('cho', '초 楚', '아래 · 청록', userSide === J.CHO, 'userSide') +
      segBtn('han', '한 漢', '위 · 적색', userSide === J.HAN, 'userSide') +
      '</div></div>' +
      '<div class="field"><label>선공</label><div class="seg" data-group="first">' +
      segBtn('me', '내가 먼저', '선수', firstSide === userSide, 'first') +
      segBtn('ai', 'AI가 먼저', '후수', firstSide !== userSide, 'first') +
      '</div></div>' +
      '<div class="field"><label>난이도</label><div class="seg level" data-group="level">' +
      Object.keys(LEVELS).map(function (k) {
        return segBtn(k, LEVELS[k].label, LEVELS[k].sub, level === k, 'level');
      }).join('') +
      '</div></div>' +
      '<div class="field"><label>내 포진</label><div class="form-grid">' + formButtons(userForm, 'userForm') + '</div></div>' +
      '<div class="field"><label>상대 포진</label><div class="form-grid">' + formButtons(aiForm, 'aiForm') + '</div></div>' +
      '<button class="primary" id="startBtn">대국 시작</button>' +
      '<div class="note">포진은 마·상 배치를 뜻합니다. 왼귀마·오른귀마·원앙마·양귀마 네 가지를 쓸 수 있습니다.</div>';

    openSheet('새 대국', html, function (body) {
      body.querySelectorAll('button[data-group]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var group = btn.dataset.group, value = btn.dataset.value;
          if (group === 'userSide') userSide = value === 'cho' ? J.CHO : J.HAN;
          if (group === 'first') {
            firstSide = value === 'me' ? userSide : -userSide;
          }
          if (group === 'level') level = value;
          if (group === 'userForm') userForm = value;
          if (group === 'aiForm') aiForm = value;
          // 같은 그룹의 선택 표시 갱신
          body.querySelectorAll('button[data-group="' + group + '"]').forEach(function (b) {
            b.classList.toggle('on', b === btn);
          });
          // 진영을 바꾸면 선공 표시도 다시 계산
          if (group === 'userSide') {
            body.querySelectorAll('button[data-group="first"]').forEach(function (b) {
              var isMe = b.dataset.value === 'me';
              b.classList.toggle('on', isMe ? firstSide === userSide : firstSide !== userSide);
            });
          }
        });
      });
      $('startBtn').addEventListener('click', function () {
        closeSheet();
        startGame({
          userSide: userSide,
          firstSide: firstSide,
          level: level,
          userForm: userForm,
          aiForm: aiForm
        });
      });
    });
  }

  function openMenu(tab) {
    tab = tab || 'settings';
    var html =
      '<div class="tabs"><button data-tab="settings"' + (tab === 'settings' ? ' class="on"' : '') + '>설정</button>' +
      '<button data-tab="log"' + (tab === 'log' ? ' class="on"' : '') + '>기보</button></div>' +
      '<div id="tabBody"></div>';
    openSheet('설정 · 기보', html, function (body) {
      body.querySelectorAll('[data-tab]').forEach(function (b) {
        b.addEventListener('click', function () {
          body.querySelectorAll('[data-tab]').forEach(function (x) { x.classList.toggle('on', x === b); });
          renderTab(b.dataset.tab);
        });
      });
      function renderTab(t) {
        var tb = $('tabBody');
        if (t === 'log') {
          tb.innerHTML = renderLog();
        } else {
          tb.innerHTML =
            '<div class="field"><label>난이도 (다음 수부터 적용)</label><div class="seg level" data-group="level">' +
            Object.keys(LEVELS).map(function (k) {
              return segBtn(k, LEVELS[k].label, LEVELS[k].sub, state.level === k, 'level');
            }).join('') + '</div></div>' +
            '<div class="rowline"><span>AI 엔진</span><span style="opacity:.6">' + Fairy.label() + '</span></div>' +
            '<div class="rowline"><span>효과음</span><button class="switch ' + (state.sound ? 'on' : '') + '" id="swSound"></button></div>' +
            '<div class="rowline"><span>내 진영</span><span style="opacity:.6">' + sideLabel(state.userSide) + ' · ' + (state.userSide === J.CHO ? '아래' : '위') + '</span></div>' +
            '<div class="rowline"><span>포진</span><span style="opacity:.6">' + state.choForm + ' / ' + state.hanForm + '</span></div>' +
            '<div class="note">차·포의 궁성 대각선, 포의 넘기 규칙, 졸의 궁성 대각선 전진까지 한국 장기 정식 규칙으로 둡니다. ' +
            '빅장(두 궁이 마주 보는 자리)은 둘 수 없는 수로 처리합니다.</div>' +
            '<button class="ghost" id="btnRules">처음부터 다시 보기 (새 대국)</button>';
          tb.querySelectorAll('button[data-group="level"]').forEach(function (b) {
            b.addEventListener('click', function () {
              state.level = b.dataset.value;
              tb.querySelectorAll('button[data-group="level"]').forEach(function (x) { x.classList.toggle('on', x === b); });
              renderStatus();
            });
          });
          $('swSound').addEventListener('click', function () {
            state.sound = !state.sound;
            Sound.setMuted(!state.sound);
            this.classList.toggle('on', state.sound);
            updateMuteBtn();
            save();
          });
          $('btnRules').addEventListener('click', function () { closeSheet(); openSetup(); });
        }
      }
      renderTab(tab);
    });
  }

  function renderLog() {
    var h = state.game.history;
    if (!h.length) return '<div class="empty">아직 둔 수가 없습니다</div>';
    var rows = '';
    for (var i = 0; i < h.length; i++) {
      var r = h[i];
      var cls = r.side === J.CHO ? 'cho' : 'han';
      var desc = r.pass ? '한수 쉼' : (r.glyph || '') + ' ' + J.moveText(r.m);
      rows += '<div class="row"><span class="no">' + (i + 1) + '</span>' +
        '<span class="who ' + cls + '">' + (r.side === J.CHO ? '楚' : '漢') + '</span>' +
        '<span class="mv">' + desc + (r.check ? ' +' : '') + '</span></div>';
    }
    return '<div class="movelog">' + rows + '</div>' +
      '<div class="note">+ 는 장군을 뜻합니다. 좌표는 (열,행) 1부터 시작합니다.</div>';
  }

  function openResult() {
    var g = state.game;
    if (!g.result) return;
    var w = g.result.winner;
    var title = w === 0 ? '무승부' : (isUser(w) ? '승리' : '패배');
    var html =
      '<div class="result-line">' + title + (w === 0 ? '' : ' · ' + sideLabel(w)) + '</div>' +
      '<div class="result-sub">' + g.result.reason + (g.result.detail ? ' — ' + g.result.detail : '') + '</div>' +
      '<div class="rowline"><span>총 수</span><span>' + g.history.length + '수</span></div>' +
      '<div class="rowline"><span>점수</span><span>초 ' + g.points(J.CHO).toFixed(1) + ' · 한 ' + (g.points(J.HAN) + 1.5).toFixed(1) + '</span></div>' +
      '<button class="primary" id="againBtn">새 대국</button>' +
      '<button class="ghost" id="logBtn">기보 보기</button>';
    openSheet('대국 종료', html, function (body) {
      $('againBtn').addEventListener('click', function () { closeSheet(); openSetup(); });
      $('logBtn').addEventListener('click', function () { openMenu('log'); });
    });
  }

  /* ─────────────── 저장 ─────────────── */

  function save() {
    try {
      var g = state.game;
      localStorage.setItem(STORE_KEY, JSON.stringify({
        v: 1,
        userSide: state.userSide,
        firstSide: state.firstSide,
        level: state.level,
        userForm: state.userForm,
        aiForm: state.aiForm,
        sound: state.sound,
        moves: g.history.map(function (r) { return r.pass ? -1 : r.m; })
      }));
    } catch (e) { /* 저장 실패는 무시 */ }
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return false;
      var d = JSON.parse(raw);
      if (!d || !Array.isArray(d.moves)) return false;

      state.userSide = d.userSide === -1 ? J.HAN : J.CHO;
      state.firstSide = d.firstSide === -1 ? J.HAN : J.CHO;
      state.level = LEVELS[d.level] ? d.level : 'medium';
      state.userForm = d.userForm || 'masangmasang';
      state.aiForm = d.aiForm || 'masangmasang';
      state.sound = d.sound !== false;

      state.choForm = state.userSide === J.CHO ? state.userForm : state.aiForm;
      state.hanForm = state.userSide === J.HAN ? state.userForm : state.aiForm;

      var g = new J.Game();
      g.setup(state.choForm, state.hanForm, state.firstSide);
      for (var i = 0; i < d.moves.length; i++) {
        var m = d.moves[i];
        if (m === -1) { if (!g.pass()) return false; }
        else if (!g.play(m)) return false;
      }
      state.game = g;
      state.flipped = state.userSide === J.HAN;
      $('board').classList.toggle('flip', state.flipped);
      buildGrid();
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ─────────────── 초기화 ─────────────── */

  function updateMuteBtn() {
    var b = $('btnSound');
    b.classList.toggle('off', !state.sound);
    b.setAttribute('aria-pressed', state.sound ? 'true' : 'false');
  }

  function bindUI() {
    $('btnNew').addEventListener('click', openSetup);
    $('btnUndo').addEventListener('click', undoMove);
    $('btnHint').addEventListener('click', toggleHint);
    $('btnPass').addEventListener('click', passTurn);
    $('btnMenu').addEventListener('click', function () { openMenu('settings'); });
    $('sheetClose').addEventListener('click', closeSheet);
    $('hintClose').addEventListener('click', clearHint);
    $('backdrop').addEventListener('click', function (e) {
      if (e.target === $('backdrop')) closeSheet();
    });
    $('btnSound').addEventListener('click', function () {
      state.sound = !state.sound;
      Sound.setMuted(!state.sound);
      updateMuteBtn();
      if (state.sound) Sound.select();
      save();
    });

    var board = $('board');
    board.addEventListener('pointerdown', function (e) {
      Sound.unlock();
      var sq = pointToSquare(e.clientX, e.clientY);
      if (sq) tapSquare(sq.x, sq.y);
    });

    window.addEventListener('resize', syncPieceSize);
    window.addEventListener('orientationchange', function () { setTimeout(syncPieceSize, 120); });
    if (window.ResizeObserver) new ResizeObserver(syncPieceSize).observe($('board'));
  }

  function initWorker() {
    try {
      var w = new Worker('engine.js' + VER);
      w.onmessage = function (e) {
        var d = e.data || {};
        if (d.cmd === 'result') {
          if (state.pending && state.pending.id === d.id) {
            state.pending.apply(d);
            state.pending = null;
          }
        } else if (d.cmd === 'pv') {
          var hp = state.hintPending;
          if (hp && hp.id === d.id) {
            state.hintPending = null;
            hp.handle(d);
          }
        } else if (d.cmd === 'error') {
          console.error('AI 엔진 오류:', d.message);
          if (state.pending) { state.pending.apply(null); state.pending = null; }
        }
      };
      w.onerror = function (err) {
        console.error('Worker 오류', err);
        state.worker = null;
        if (state.pending) { state.pending.apply(null); state.pending = null; }
      };
      state.worker = w;
    } catch (e) {
      console.warn('Web Worker를 쓸 수 없어 메인 스레드에서 계산합니다.', e);
      state.worker = null;
    }
  }

  function init() {
    buildGrid();
    bindUI();
    Sound.setMuted(!state.sound);
    updateMuteBtn();
    Fairy.boot();

    var restored = load();
    if (!restored) {
      state.game.setup(state.choForm, state.hanForm, state.firstSide);
      state.flipped = state.userSide === J.HAN;
      $('board').classList.toggle('flip', state.flipped);
      buildGrid();
    }

    render();
    initWorker();

    if (state.game.turn !== state.userSide && !state.game.over) {
      setTimeout(scheduleAI, 500);
    }

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { /* 오프라인 미지원 */ });
      });
    }
  }

  /* 테스트용 훅 */
  window.__janggi = {
    rules: J,
    state: state,
    game: function () { return state.game; },
    board: function () { return Array.from(state.game.b); },
    fen: function () { return fenOf(state.game.b, state.game.turn); },
    fenOf: fenOf,
    uciToMove: uciToMove,
    engine: Fairy,
    start: startGame,
    tap: tapSquare,
    play: playUserMove,
    legalFrom: function (x, y) { return state.game.movesFrom(x, y); },
    undo: undoMove,
    pass: passTurn,
    idle: function () {
      return new Promise(function (res) {
        var t = setInterval(function () {
          if (!state.thinking) { clearInterval(t); setTimeout(res, 60); }
        }, 40);
      });
    },
    render: render,
    hint: hint,
    hintToggle: toggleHint,
    hintClear: clearHint,
    hintLine: buildHintLine,
    PAD: PAD, CELL: CELL
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
