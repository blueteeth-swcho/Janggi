/*!
 * engine-fairy.js — Fairy-Stockfish 장기 엔진 어댑터 (Web Worker)
 *
 * vendor/stockfish.js (WASM, GPL-3.0) 를 불러 UCI 로 대국한다.
 *   · 이 파일은 Worker 로만 동작한다. 앱(main thread)은 {cmd:'go'} 로 묻고
 *     {cmd:'result'} 로 답을 받는다.
 *   · 좌표는 앱 쪽에서 FEN/UCI 로 변환해 넘긴다. 여기서는 UCI 문자열만 다룬다.
 *
 * WASM 스레드는 SharedArrayBuffer 를 요구하므로 페이지가 cross-origin isolated
 * (COOP same-origin + COEP require-corp) 여야 한다. sw.js 가 그 헤더를 넣는다.
 */
(function () {
  'use strict';

  var BASE = new URL('./vendor/', self.location.href).href;
  var ENGINE_PATH = BASE + 'stockfish.js';

  var engine = null;
  var ready = false;
  var initDone = false;
  var engineName = '';
  var variantLine = '';      // uci 출력의 UCI_Variant 옵션 줄(지원 변형 목록)
  var variant = 'janggi';    // 실제로 고른 변형

  var active = null;     // 진행 중인 탐색
  var queued = null;     // 대기 중인 최신 요청
  var watchdog = null;
  var initWatchdog = null;

  var MULTIPV = 4;
  var HASH_MB = 32;
  var THREADS = 1;

  function send(msg) { self.postMessage(msg); }

  /* ────────────────── 초기화 ────────────────── */

  function fail(message) {
    if (initDone) return;
    initDone = true;
    clearTimeout(initWatchdog);
    send({ cmd: 'init-error', message: String(message || 'unknown') });
  }

  function boot() {
    if (typeof SharedArrayBuffer === 'undefined') {
      fail('SharedArrayBuffer 없음 — 페이지가 cross-origin isolated 상태가 아닙니다');
      return;
    }
    try {
      importScripts('vendor/stockfish.js');
    } catch (e) {
      fail('vendor/stockfish.js 로드 실패: ' + (e && e.message || e));
      return;
    }
    if (typeof Stockfish !== 'function') {
      fail('Stockfish 모듈을 찾을 수 없습니다');
      return;
    }

    initWatchdog = setTimeout(function () {
      fail('엔진 초기화 시간 초과 (uciok 없음)');
    }, 30000);

    Stockfish({
      locateFile: function (f) { return BASE + f; },
      mainScriptUrlOrBlob: ENGINE_PATH
    }).then(function (sf) {
      engine = sf;
      sf.addMessageListener(onLine);
      sf.postMessage('uci');
    }).catch(function (e) {
      fail('WASM 초기화 실패: ' + (e && e.message || e));
    });
  }

  /* ────────────────── UCI 출력 처리 ────────────────── */

  function onLine(line) {
    if (typeof line !== 'string') return;

    // 초기화 단계
    if (!ready) {
      if (line.indexOf('id name ') === 0) {
        engineName = line.slice(8).trim();
        return;
      }
      if (line.indexOf('option name UCI_Variant ') === 0) {
        variantLine = line;          // 지원 변형 목록은 uciok 앞에 온다
        return;
      }
      if (line === 'uciok') { onUciOk(); return; }
      if (line === 'readyok') { onReadyOk(); return; }
      return;
    }

    // 탐색 단계
    if (!active) return;

    if (line.indexOf('info ') === 0) {
      parseInfo(line);
      return;
    }
    if (line.indexOf('bestmove') === 0) {
      onBestMove(line);
      return;
    }
  }

  function onUciOk() {
    if (!engine) return;
    /* 빅장(비장) 처리 — Fairy-Stockfish 의 변형별 차이
     *   janggi          : 대회 규칙. 빅장이 나면 기물 점수로 승부를 가른다(무승부 아님)
     *   janggitraditional: 전통 규칙. 빅장을 그대로 두면 무승부, 기물 점수 계산 없음
     * 우리 앱은 "빅장을 피하지 않으면 무승부"이므로 traditional 을 우선 쓰고,
     * 그 변형이 없는 빌드에서는 janggi 로 떨어진다(수 자체는 둘 다 합법). */
    variant = / var janggitraditional(?!\w)/.test(variantLine) ? 'janggitraditional' : 'janggi';
    engine.postMessage('setoption name UCI_Variant value ' + variant);
    engine.postMessage('setoption name Threads value ' + THREADS);
    engine.postMessage('setoption name Hash value ' + HASH_MB);
    engine.postMessage('setoption name MultiPV value ' + MULTIPV);
    engine.postMessage('setoption name UCI_LimitStrength value false');
    engine.postMessage('setoption name Ponder value false');
    engine.postMessage('ucinewgame');
    engine.postMessage('isready');
  }

  function onReadyOk() {
    if (ready) return;
    ready = true;
    initDone = true;
    clearTimeout(initWatchdog);
    send({ cmd: 'ready', engine: engineName || 'Fairy-Stockfish', multipv: MULTIPV, variant: variant });
  }

  function parseInfo(line) {
    // info depth 12 ... multipv 1 score cp 35 ... pv b1c3 e9e9
    var mp = / multipv (\d+)/.exec(line);
    var pvAt = line.indexOf(' pv ');
    if (pvAt < 0) return;
    var pv = line.slice(pvAt + 4).trim().split(/\s+/);
    if (!pv.length || !pv[0]) return;

    var d = / depth (\d+)/.exec(line);
    var sc = / score (cp|mate) (-?\d+)/.exec(line);

    var entry = {
      move: pv[0],
      pv: pv,
      depth: d ? parseInt(d[1], 10) : 0,
      score: sc ? (sc[1] === 'mate' ? 'mate ' + sc[2] : parseInt(sc[2], 10)) : null
    };
    var k = mp ? parseInt(mp[1], 10) : 1;
    active.lines[k] = entry;
  }

  function onBestMove(line) {
    var a = active;
    if (!a) return;
    clearTimeout(watchdog);
    active = null;

    var bm = line.split(/\s+/)[1] || '';
    var moves = [];
    Object.keys(a.lines).sort(function (x, y) { return x - y; }).forEach(function (k) {
      var e = a.lines[k];
      if (e && e.move && moves.indexOf(e.move) < 0) moves.push(e.move);
    });
    if (bm && bm !== '(none)' && bm !== 'resign' && moves.indexOf(bm) < 0) moves.unshift(bm);

    var top = a.lines[1] || {};

    send({
      cmd: 'result',
      id: a.id,
      bestmove: bm,
      moves: moves,
      /* 1순위 라인의 PV(주요 변화) — 훈수 5수 표시에 쓴다 */
      pv: (top.pv || []).slice(0, 12),
      depth: top.depth || 0,
      score: top.score,
      time: Date.now() - a.startedAt
    });

    if (queued) {
      var q = queued;
      queued = null;
      start(q);
    }
  }

  /* ────────────────── 탐색 ────────────────── */

  function start(req) {
    if (!ready || !engine) {
      send({ cmd: 'error', id: req.id, message: 'engine not ready' });
      return;
    }
    var skill = Math.max(-20, Math.min(20, req.skill === undefined ? 20 : req.skill));
    var depth = Math.max(1, Math.min(40, req.depth || 12));
    var movetime = Math.max(50, Math.min(20000, req.movetime || 800));
    /* 훈수는 최선 1수에만 집중(multipv 1), AI 대국은 기본 MULTIPV(4)로 다양성 유지 */
    var multipv = req.multipv ? Math.max(1, Math.min(10, req.multipv)) : MULTIPV;
    if (engine) {
      engine.postMessage('setoption name UCI_LimitStrength value false');
      engine.postMessage('setoption name Skill Level value ' + skill);
      engine.postMessage('setoption name MultiPV value ' + multipv);
    }

    active = {
      id: req.id,
      lines: {},
      multipv: multipv,
      startedAt: Date.now()
    };

    engine.postMessage('position fen ' + req.fen);
    engine.postMessage('go depth ' + depth + ' movetime ' + movetime);

    clearTimeout(watchdog);
    watchdog = setTimeout(function () {
      if (!active) return;
      var id = active.id;
      active = null;
      try { engine.postMessage('stop'); } catch (e) {}
      send({ cmd: 'error', id: id, message: 'search timeout' });
      if (queued) {
        var q = queued;
        queued = null;
        start(q);
      }
    }, movetime + 8000);
  }

  /* ────────────────── 메시지 ────────────────── */

  self.onmessage = function (e) {
    var d = e.data || {};
    if (d.cmd === 'go') {
      if (!ready) {
        send({ cmd: 'error', id: d.id, message: 'engine not ready' });
        return;
      }
      if (active) {
        queued = d;
        try { engine.postMessage('stop'); } catch (err) {}
        return;
      }
      start(d);
      return;
    }
    if (d.cmd === 'newgame') {
      if (engine && ready) {
        try { engine.postMessage('ucinewgame'); engine.postMessage('isready'); } catch (err) {}
      }
      return;
    }
    if (d.cmd === 'quit') {
      try { if (engine) engine.terminate(); } catch (err) {}
      self.close();
    }
  };

  boot();
})();
