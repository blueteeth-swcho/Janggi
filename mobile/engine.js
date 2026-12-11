/*!
 * engine.js — 장기 AI (Web Worker)
 * 반복 심화 + PVS(주변 변형 탐색) + Zobrist TT + MVV-LVA/Killer/History 정렬
 * + 정지 탐색(Quiescence) + Null-move + LMR + 장군 확장
 *
 * 메인 스레드에서도 그대로 쓸 수 있다(Worker 생성 실패 시 폴백).
 */
(function (global) {
  'use strict';

  if (typeof importScripts === 'function' && !global.Janggi) {
    // 워커 URL 의 쿼리(?v=N)를 규칙 스크립트에도 붙여 캐시된 옛 규칙을 피한다
    var Q = (global.location && global.location.search) ? global.location.search : '';
    importScripts('janggi-rules.js' + Q);   // Web Worker: 규칙 엔진을 먼저 읽는다
  }

  var R = global.Janggi;
  if (!R) throw new Error('janggi-rules.js 를 먼저 불러와야 합니다');

  var N = 90;
  var MATE = 30000;
  var INF = 1 << 24;
  var TIMEOUT = { timeout: true };

  var EXACT = 1, LOWER = 2, UPPER = 3;

  var b = new Int8Array(N);
  var side = 1;
  var hash = 0;
  var dumSide = -1;              // 덤을 받는 진영 (기본: 후공인 한)

  var nodes = 0;
  var deadline = 0;
  var startedAt = 0;
  var searchDepthMax = 6;

  /* 두 궁의 위치 — 빅장(마주 봄) 판정을 싸게 하려고 doM/undoM 에서 계속 따라간다 */
  var ckSq = -1, hkSq = -1;

  /* ── TT: 2^19 슬롯 ── */
  var TT_BITS = 19;
  var TT_SIZE = 1 << TT_BITS;
  var TT_MASK = TT_SIZE - 1;
  var ttKey = new Int32Array(TT_SIZE);
  var ttMove = new Int32Array(TT_SIZE);
  var ttScore = new Int32Array(TT_SIZE);
  var ttDepth = new Int8Array(TT_SIZE);
  var ttFlag = new Int8Array(TT_SIZE);
  var ttGen = 0;

  /* ── killer / history ── */
  var MAX_PLY = 64;
  var killer1 = new Int32Array(MAX_PLY);
  var killer2 = new Int32Array(MAX_PLY);
  var history = new Int32Array(90 * 90);

  /* ── 국면 반복 ── */
  var pathHashes = new Int32Array(MAX_PLY + 128);
  var pathLen = 0;

  /* ── 수 버퍼 ── */
  var BUFS = [], SCORES = [];
  for (var i = 0; i < MAX_PLY + 8; i++) {
    BUFS.push(new Int32Array(128));
    SCORES.push(new Int32Array(128));
  }

  function now() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  /* ── make / unmake (해시·차례·궁 위치 유지) ── */
  function doM(m) {
    var from = (m / 100) | 0, to = m % 100;
    var p = b[from], cap = b[to];
    b[to] = p; b[from] = 0;
    if (p === R.KING) ckSq = to; else if (p === -R.KING) hkSq = to;
    hash ^= R.ZOB[p + 7][from] ^ R.ZOB[p + 7][to];
    if (cap !== 0) hash ^= R.ZOB[cap + 7][to];
    hash ^= R.ZTURN;
    side = -side;
    return cap;
  }
  function undoM(m, cap) {
    var from = (m / 100) | 0, to = m % 100;
    var p = b[to];
    b[from] = p; b[to] = cap;
    if (p === R.KING) ckSq = from; else if (p === -R.KING) hkSq = from;
    hash ^= R.ZOB[p + 7][from] ^ R.ZOB[p + 7][to];
    if (cap !== 0) hash ^= R.ZOB[cap + 7][to];
    hash ^= R.ZTURN;
    side = -side;
  }

  function syncKings() {
    ckSq = -1; hkSq = -1;
    for (var i = 0; i < N; i++) {
      if (b[i] === R.KING) ckSq = i; else if (b[i] === -R.KING) hkSq = i;
    }
  }

  /* 지금 국면이 빅장(두 궁이 사이 기물 없이 마주 봄)인가 — kingSq 캐시를 쓴다 */
  function facingNow() {
    if (ckSq < 0 || hkSq < 0) return false;
    if (ckSq % 9 !== hkSq % 9) return false;
    var x = ckSq % 9;
    var y1 = ckSq < hkSq ? ckSq : hkSq, y2 = ckSq < hkSq ? hkSq : ckSq;
    for (var i = y1 + 9; i < y2; i += 9) if (b[i] !== 0) return false;
    return true;
  }

  function evalForSide() {
    // R.evaluate 는 초 관점. 덤 보정 후 현재 차례 관점으로.
    var raw = R.evaluate(b);
    raw += (dumSide === R.CHO ? 150 : -150);
    return side === R.CHO ? raw : -raw;
  }

  function checkTime() {
    if ((nodes & 1023) === 0 && (now() > deadline || nodes > 4000000)) throw TIMEOUT;
  }

  /* ── TT ── */
  function ttProbe(h) {
    var i = (h >>> 0) & TT_MASK;
    if (ttKey[i] !== h || ttFlag[i] === 0) return null;
    return { move: ttMove[i], score: ttScore[i], depth: ttDepth[i], flag: ttFlag[i], idx: i };
  }
  function ttStore(h, m, score, depth, flag) {
    var i = (h >>> 0) & TT_MASK;
    var oldDepth = ttDepth[i];
    if (ttKey[i] === h && ttFlag[i] !== 0 && oldDepth > depth) return;
    ttKey[i] = h; ttMove[i] = m; ttScore[i] = score; ttDepth[i] = depth; ttFlag[i] = flag;
  }
  function ttClear() {
    ttKey.fill(0); ttMove.fill(0); ttScore.fill(0); ttDepth.fill(0); ttFlag.fill(0);
  }

  /* ── 정지 탐색 ── */
  function qsearch(alpha, beta, ply, chain) {
    nodes++;
    checkTime();
    if (ply >= MAX_PLY - 2) return evalForSide();

    var checked = R.inCheck(b, side);
    // 연속 장군이 너무 깊어지면 평가로 끊는다(무한 장군 수열 폭발 방지)
    if (checked && chain >= 3) return evalForSide();

    var facing0 = facingNow();

    if (!checked) {
      var stand = evalForSide();
      if (stand >= beta) return beta;
      if (stand > alpha) alpha = stand;
    }

    var buf = BUFS[ply], sc = SCORES[ply];
    var n = R.genMoves(b, side, buf, 0);
    for (var i = 0; i < n; i++) {
      var m = buf[i], to = m % 100;
      var cap = b[to];
      var s;
      if (cap !== 0) s = 1000000 + R.VALUE[R.typeOf(cap)] * 8 - R.VALUE[R.typeOf(b[(m / 100) | 0])];
      else s = checked ? 0 : -1;
      sc[i] = s;
    }
    // 선택 정렬
    for (var a = 1; a < n; a++) {
      var mv = buf[a], sv = sc[a], j = a - 1;
      while (j >= 0 && sc[j] < sv) { buf[j + 1] = buf[j]; sc[j + 1] = sc[j]; j--; }
      buf[j + 1] = mv; sc[j + 1] = sv;
    }

    var legal = 0;
    var best = -INF;
    var nextChain = checked ? chain + 1 : 0;
    for (var k = 0; k < n; k++) {
      var mm = buf[k];
      if (!checked && b[mm % 100] === 0) continue;
      var c = doM(mm);
      if (R.typeOf(c) === R.KING) { undoM(mm, c); return MATE - ply; }
      legal++;
      /* 빅장을 피하지 않고 그대로 둔 수는 무승부(0) — 탐색 대신 그대로 정한다 */
      var val = (facing0 && facingNow()) ? 0 : -qsearch(-beta, -alpha, ply + 1, nextChain);
      undoM(mm, c);
      if (val > best) best = val;
      if (val > alpha) alpha = val;
      if (alpha >= beta) break;
    }
    if (checked && legal === 0) return -MATE + ply;
    return alpha > best ? alpha : best;
  }

  /* ── 본 탐색 ── */
  function pvs(depth, alpha, beta, ply, allowNull) {
    nodes++;
    checkTime();
    pathHashes[pathLen++] = hash;
    try {
      return pvsInner(depth, alpha, beta, ply, allowNull);
    } finally {
      pathLen--;
    }
  }

  function pvsInner(depth, alpha, beta, ply, allowNull) {
    // 반복(같은 국면) → 무승부 처리
    for (var r = pathLen - 2; r >= 0; r -= 2) {
      if (pathHashes[r] === hash) return 0;
    }

    if (ply >= MAX_PLY - 4) return evalForSide();
    if (depth <= 0) return qsearch(alpha, beta, ply, 0);

    var checked = R.inCheck(b, side);
    var facing0 = facingNow();
    var probe = ttProbe(hash);
    var ttBest = 0;
    if (probe) {
      ttBest = probe.move;
      if (probe.depth >= depth && ply > 0) {
        if (probe.flag === EXACT) return probe.score;
        if (probe.flag === LOWER && probe.score > alpha) alpha = probe.score;
        else if (probe.flag === UPPER && probe.score < beta) beta = probe.score;
        if (alpha >= beta) return probe.score;
      }
    }

    var extension = (checked && ply < 6) ? 1 : 0;
    var newDepth = depth - 1 + extension;

    // Null move (장기에서는 한수 쉼이 합법이므로 안전하게 쓸 수 있다)
    //  빅장 상태의 쉼은 무승부이므로 그 자리에서는 쓰지 않는다
    if (allowNull && !checked && !facing0 && depth >= 3 && ply > 0 && hasNonPawn()) {
      hash ^= R.ZTURN; side = -side;
      var nullScore = -pvs(depth - 3, -beta, -beta + 1, ply + 1, false);
      side = -side; hash ^= R.ZTURN;
      if (nullScore >= beta) return beta > -MATE + 100 ? beta : nullScore;
    }

    var buf = BUFS[ply], sc = SCORES[ply];
    var n = R.genMoves(b, side, buf, 0);
    var k1 = killer1[ply], k2 = killer2[ply];
    for (var i = 0; i < n; i++) {
      var m = buf[i], to = m % 100;
      var capPiece = b[to];
      var s;
      if (m === ttBest) s = 2000000;
      else if (capPiece !== 0) {
        s = 1000000 + R.VALUE[R.typeOf(capPiece)] * 8 - R.VALUE[R.typeOf(b[(m / 100) | 0])];
      } else if (m === k1) s = 900000;
      else if (m === k2) s = 800000;
      else s = history[((m / 100) | 0) * 90 + to];
      sc[i] = s;
    }
    for (var a = 1; a < n; a++) {
      var mv = buf[a], sv = sc[a], j = a - 1;
      while (j >= 0 && sc[j] < sv) { buf[j + 1] = buf[j]; sc[j + 1] = sc[j]; j--; }
      buf[j + 1] = mv; sc[j + 1] = sv;
    }

    var originalAlpha = alpha;
    var bestScore = -INF, bestMove = 0, legal = 0;

    for (var k = 0; k < n; k++) {
      var mm = buf[k];
      var fromSq = (mm / 100) | 0;
      var toSq = mm % 100;

      // 자살수 방지: 둔 뒤 내 궁이 잡히는 수는 상대가 잡을 수 있으므로 탐색에서 큰 손해로 반영됨.
      var c = doM(mm);
      if (R.typeOf(c) === R.KING) { undoM(mm, c); return MATE - ply; }
      legal++;

      var score;
      if (facing0 && facingNow()) {
        score = 0;                       // 빅장을 피하지 않았다 → 빅장 무승부
      } else if (legal === 1) {
        score = -pvs(newDepth, -beta, -alpha, ply + 1, true);
      } else {
        var red = 0;
        if (newDepth >= 3 && legal > 3 && c === 0 && !checked) red = 1;
        score = -pvs(newDepth - red, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && red > 0) score = -pvs(newDepth, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && score < beta) score = -pvs(newDepth, -beta, -alpha, ply + 1, true);
      }
      undoM(mm, c);

      if (score > bestScore) {
        bestScore = score;
        bestMove = mm;
        if (score > alpha) {
          alpha = score;
          if (alpha >= beta) {
            if (c === 0) {
              if (killer1[ply] !== mm) { killer2[ply] = killer1[ply]; killer1[ply] = mm; }
              history[fromSq * 90 + toSq] += depth * depth;
              if (history[fromSq * 90 + toSq] > 500000) {
                for (var q = 0; q < history.length; q++) history[q] >>= 1;
              }
            }
            break;
          }
        }
      }
    }

    if (legal === 0) return -MATE + ply;   // 외통수·막힘 모두 패배

    var flag = bestScore <= originalAlpha ? UPPER : (bestScore >= beta ? LOWER : EXACT);
    ttStore(hash, bestMove, bestScore, depth, flag);
    return bestScore;
  }

  function hasNonPawn() {
    for (var i = 0; i < N; i++) {
      var p = b[i];
      if (p === 0) continue;
      var t = R.typeOf(p);
      if (t !== R.KING && t !== R.SOLDIER && t !== R.GUARD) return true;
    }
    return false;
  }

  /* ── 루트 ── */
  function rootMoves() {
    var buf = new Int32Array(256);
    var n = R.genMoves(b, side, buf, 0);
    var res = [];
    for (var i = 0; i < n; i++) {
      var m = buf[i];
      var c = doM(m);
      var legal = !R.inCheck(b, -side);
      undoM(m, c);
      if (legal) res.push(m);
    }
    return res;
  }

  function rootSearch(depth, alpha, beta, prevBest) {
    var moves = rootMoves();
    if (!moves.length) return { move: 0, score: -MATE, nodes: nodes };
    var facing0 = facingNow();

    var sc = new Int32Array(moves.length);
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i], to = m % 100, cap = b[to];
      if (m === prevBest) sc[i] = 2000000;
      else if (cap !== 0) sc[i] = 1000000 + R.VALUE[R.typeOf(cap)] * 8 - R.VALUE[R.typeOf(b[(m / 100) | 0])];
      else sc[i] = 0;
    }
    for (var a = 1; a < moves.length; a++) {
      var mv = moves[a], sv = sc[a], j = a - 1;
      while (j >= 0 && sc[j] < sv) { moves[j + 1] = moves[j]; sc[j + 1] = sc[j]; j--; }
      moves[j + 1] = mv; sc[j + 1] = sv;
    }

    var bestMove = 0, bestScore = -INF;
    for (var k = 0; k < moves.length; k++) {
      var mm = moves[k];
      var c = doM(mm);
      var score;
      if (facing0 && facingNow()) {
        score = 0;                       // 빅장 유지 = 무승부 (지고 있을 때는 이것을 고른다)
      } else if (k === 0) score = -pvs(depth - 1, -beta, -alpha, 1, true);
      else {
        score = -pvs(depth - 1, -alpha - 1, -alpha, 1, true);
        if (score > alpha && score < beta) score = -pvs(depth - 1, -beta, -alpha, 1, true);
      }
      undoM(mm, c);
      if (score > bestScore) {
        bestScore = score; bestMove = mm;
        if (score > alpha) alpha = score;
      }
    }
    return { move: bestMove, score: bestScore, nodes: nodes, count: moves.length };
  }

  /* ── 대외 API ── */
  function think(boardArr, toMove, opts) {
    opts = opts || {};
    var budget = opts.movetime || 1000;
    searchDepthMax = opts.maxDepth || 8;
    var minDepth = opts.minDepth || 2;
    dumSide = opts.dumSide || -1;

    b.set(boardArr);
    side = toMove;
    syncKings();
    hash = R.hashBoard(b, side);
    nodes = 0;
    pathLen = 0;
    ttGen++;
    killer1.fill(0); killer2.fill(0); history.fill(0);

    startedAt = now();
    deadline = startedAt + budget;

    var best = 0, bestScore = 0, bestDepth = 0, pv = [];

    for (var d = minDepth; d <= searchDepthMax; d++) {
      var alpha = -INF, beta = INF;
      if (d >= 4 && best) {
        alpha = bestScore - 80; beta = bestScore + 80;
      }
      var res;
      try {
        while (true) {
          res = rootSearch(d, alpha, beta, best);
          if (res.score <= alpha && alpha > -INF) { alpha -= 500; continue; }
          if (res.score >= beta && beta < INF) { beta += 500; continue; }
          break;
        }
      } catch (e) {
        if (e !== TIMEOUT) throw e;
        break;
      }
      if (res.move) {
        best = res.move; bestScore = res.score; bestDepth = d;
      }
      if (Math.abs(res.score) > MATE - 1000) break;
      // 남은 시간이 다음 반복을 감당하기 어려우면 중단
      var spent = now() - startedAt;
      if (spent > budget * 0.5 || spent > deadline - startedAt) break;
    }

    // 시간 초과로 중단되면 탐색 도중 둔 수가 남아 있을 수 있으니 국면을 되돌린다
    b.set(boardArr);
    side = toMove;
    syncKings();
    hash = R.hashBoard(b, side);
    pathLen = 0;

    // 안전장치: 루트 합법수 재확인
    var legal = rootMoves();
    if (legal.indexOf(best) < 0 && legal.length) best = legal[0];

    return {
      move: best,
      from: (best / 100) | 0,
      to: best % 100,
      score: bestScore,
      depth: bestDepth,
      nodes: nodes,
      time: Math.round(now() - startedAt)
    };
  }

  /* ── 훈수용 주요 변화(PV) ──
     think() 를 한 수씩 이어 붙여 최대 length 수의 최선 수순을 만든다.
     각 수는 depth 남짓의 탐색 결과라 WASM 이 없는 환경에서도 참고할 만하다. */
  function pvLine(boardArr, toMove, opts) {
    opts = opts || {};
    var maxLen = Math.max(1, Math.min(5, opts.length || 5));
    var depth = Math.max(1, Math.min(6, opts.depth || 3));
    var budget = Math.max(80, Math.min(8000, opts.movetime || 1200));
    var dum = opts.dumSide || -1;
    var started = now();
    var arr = new Int8Array(N);
    arr.set(boardArr);
    var turn = toMove;
    var line = [];
    var depths = [];

    for (var i = 0; i < maxLen; i++) {
      var remain = budget - (now() - started);
      var left = maxLen - i;
      if (remain < 60) break;
      /* 남은 시간을 남은 수에 나눠 배분 → 5수를 빠짐없이 채운다 */
      var slice = Math.max(90, Math.min(420, Math.floor(remain / left)));
      var res;
      try {
        res = think(arr, turn, {
          movetime: slice,
          maxDepth: depth,
          minDepth: Math.max(1, depth - 1),
          dumSide: dum
        });
      } catch (e) {
        break;
      }
      if (!res || !res.move) break;
      var from = (res.move / 100) | 0, to = res.move % 100;
      if (from === to) break;
      var p = arr[from];
      if (!p || R.signOf(p) !== turn) break;
      var wasFacing = R.kingsFacing(arr);
      line.push(res.move);
      depths.push(res.depth || 0);
      R.doMove(arr, res.move);
      if (wasFacing && R.kingsFacing(arr)) break;   // 빅장 무승부로 끝나는 수 — 수순 끝
      turn = -turn;
    }

    return {
      line: line,
      depth: depths.length ? Math.max.apply(null, depths) : 0,
      time: Math.round(now() - started)
    };
  }

  var Engine = { think: think, pvLine: pvLine, clear: ttClear, MATE: MATE };

  global.JanggiEngine = Engine;

  if (typeof importScripts === 'function') {
    global.onmessage = function (e) {
      var d = e.data || {};
      if (d.cmd !== 'go' && d.cmd !== 'pv') return;
      try {
        if (d.cmd === 'pv') {
          var pv = pvLine(d.board, d.side, d.opts || {});
          pv.cmd = 'pv';
          pv.id = d.id;
          global.postMessage(pv);
          return;
        }
        var out = think(d.board, d.side, d.opts || {});
        out.cmd = 'result';
        out.id = d.id;
        global.postMessage(out);
      } catch (err) {
        global.postMessage({ cmd: 'error', id: d.id, message: String(err && err.message || err) });
      }
    };
    global.postMessage({ cmd: 'ready' });
  }
})(typeof self !== 'undefined' ? self : this);
