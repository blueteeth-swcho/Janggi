/*!
 * janggi-rules.js — 한국 장기 규칙 엔진
 * UI(index)와 AI(engine.js Web Worker)가 함께 쓰는 단일 규칙 구현.
 *
 * 좌표: idx = y * 9 + x  (x = 열 0..8 왼쪽→오른쪽, y = 행 0..9 위→아래)
 * 기물: 양수 = 초(楚, 아래 진영), 음수 = 한(漢, 위 진영)
 */
(function (root) {
  'use strict';

  var COLS = 9, ROWS = 10, N = 90;

  var EMPTY = 0, KING = 1, GUARD = 2, ELEPHANT = 3, HORSE = 4, CHARIOT = 5, CANNON = 6, SOLDIER = 7;

  var CHO = 1;    // 초(楚) — 사용자 기본, 아래쪽
  var HAN = -1;   // 한(漢) — AI 기본, 위쪽

  var GLYPH = {
    '1:1': '楚', '1:2': '士', '1:3': '象', '1:4': '馬', '1:5': '車', '1:6': '包', '1:7': '卒',
    '-1:1': '漢', '-1:2': '士', '-1:3': '相', '-1:4': '馬', '-1:5': '車', '-1:6': '砲', '-1:7': '兵'
  };
  var TYPE_NAME = { 1: '궁', 2: '사', 3: '상', 4: '마', 5: '차', 6: '포', 7: '졸' };
  var SIDE_NAME = { '1': '초', '-1': '한' };

  // 기물 가치(센티폰) — 포진 점수(차13·포7·마5·상3·사3·졸2)의 100배
  var VALUE = [0, 0, 300, 300, 500, 1300, 700, 200];
  var POINT = [0, 0, 3, 3, 5, 13, 7, 2];

  /* ────────────────────────── 기본 헬퍼 ────────────────────────── */

  function signOf(p) { return p > 0 ? 1 : (p < 0 ? -1 : 0); }
  function typeOf(p) { return p > 0 ? p : -p; }
  function onBoard(x, y) { return x >= 0 && x < COLS && y >= 0 && y < ROWS; }
  function idx(x, y) { return y * COLS + x; }
  function xOf(i) { return i % COLS; }
  function yOf(i) { return (i / COLS) | 0; }

  function palaceTop(side) { return side === CHO ? 7 : 0; }
  function inPalace(x, y, side) {
    if (x < 3 || x > 5) return false;
    var p0 = palaceTop(side);
    return y >= p0 && y <= p0 + 2;
  }
  function palaceCenter(side) { return side === CHO ? 8 : 1; } // 행
  /* 궁성 대각선: 두 칸이 모두 같은 궁성 안이고, 한쪽이 중심이어야 한다 */
  function palaceDiag(x1, y1, x2, y2, side) {
    if (!inPalace(x1, y1, side) || !inPalace(x2, y2, side)) return false;
    if (Math.abs(x1 - x2) !== 1 || Math.abs(y1 - y2) !== 1) return false;
    var cy = palaceCenter(side);
    return (x1 === 4 && y1 === cy) || (x2 === 4 && y2 === cy);
  }

  /* ────────────────────────── 상태 해시용 Zobrist ────────────────────────── */

  var _seed = 0x1a2b3c4d;
  function rnd32() {
    _seed ^= _seed << 13; _seed |= 0;
    _seed ^= _seed >>> 17;
    _seed ^= _seed << 5; _seed |= 0;
    return _seed;
  }
  var ZOB = []; // ZOB[piece + 7][sq]
  for (var _p = 0; _p < 15; _p++) {
    ZOB[_p] = new Int32Array(N);
    for (var _i = 0; _i < N; _i++) ZOB[_p][_i] = rnd32();
  }
  var ZTURN = rnd32();

  function hashBoard(b, turn) {
    var h = 0;
    for (var i = 0; i < N; i++) {
      var p = b[i];
      if (p !== 0) h ^= ZOB[p + 7][i];
    }
    if (turn === HAN) h ^= ZTURN;
    return h | 0;
  }

  /* ────────────────────────── 수 생성 ────────────────────────── */

  function pushMoves(out, n, from, x, y, side, b) {
    if (x < 0 || x > 8 || y < 0 || y > 9) return n;
    var q = b[y * COLS + x];
    if (q !== 0 && signOf(q) === side) return n;
    out[n++] = from * 100 + (y * COLS + x);
    return n;
  }

  /* 차의 궁성 대각선 이동 */
  function genChariotPalace(b, x, y, side, from, out, n) {
    for (var pi = 0; pi < 2; pi++) {
      var ps = pi === 0 ? CHO : HAN;
      if (!inPalace(x, y, ps)) continue;
      var cy = palaceCenter(ps);
      if (x === 4 && y === cy) {
        // 중심 → 네 모서리 (1칸 대각선)
        for (var k = 0; k < 4; k++) {
          var dx = k < 2 ? 1 : -1, dy = (k % 2 === 0) ? 1 : -1;
          var nx = x + dx, ny = y + dy;
          if (nx < 3 || nx > 5 || ny < cy - 1 || ny > cy + 1) continue;
          n = pushMoves(out, n, from, nx, ny, side, b);
        }
      } else if (y !== cy && (x === 3 || x === 5)) {
        // 모서리 → 중심(1) → 반대 모서리(2)
        var sx = x === 3 ? 1 : -1;
        var sy = y < cy ? 1 : -1;
        var c0 = b[cy * COLS + 4];
        if (c0 === 0) {
          n = pushMoves(out, n, from, 4, cy, side, b);
          n = pushMoves(out, n, from, x + 2 * sx, y + 2 * sy, side, b);
        } else if (signOf(c0) !== side) {
          n = pushMoves(out, n, from, 4, cy, side, b);
        }
      }
    }
    return n;
  }

  /* 포의 궁성 대각선 이동: 모서리 → (중심의 기물을 넘어) 반대 모서리 */
  function genCannonPalace(b, x, y, side, from, out, n) {
    for (var pi = 0; pi < 2; pi++) {
      var ps = pi === 0 ? CHO : HAN;
      if (!inPalace(x, y, ps)) continue;
      var cy = palaceCenter(ps);
      if (y === cy) continue;
      if (x !== 3 && x !== 5) continue;
      var c0 = b[cy * COLS + 4];
      if (c0 === 0 || typeOf(c0) === CANNON) continue;
      var ox = x === 3 ? 5 : 3;
      var oy = y < cy ? cy + 1 : cy - 1;
      var q = b[oy * COLS + ox];
      if (q !== 0 && (signOf(q) === side || typeOf(q) === CANNON)) continue;
      out[n++] = from * 100 + (oy * COLS + ox);
    }
    return n;
  }

  var HORSE_OFF = [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
  var ELE_OFF = [[3, 2], [3, -2], [-3, 2], [-3, -2], [2, 3], [2, -3], [-2, 3], [-2, -3]];

  function genPiece(b, x, y, p, out, n) {
    var side = signOf(p);
    var t = typeOf(p);
    var from = y * COLS + x;
    var i, dx, dy, nx, ny;

    if (t === KING || t === GUARD) {
      var p0 = palaceTop(side), cy = palaceCenter(side);
      var orth = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (i = 0; i < 4; i++) {
        nx = x + orth[i][0]; ny = y + orth[i][1];
        if (nx < 3 || nx > 5 || ny < p0 || ny > p0 + 2) continue;
        n = pushMoves(out, n, from, nx, ny, side, b);
      }
      var diag = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
      for (i = 0; i < 4; i++) {
        nx = x + diag[i][0]; ny = y + diag[i][1];
        if (nx < 3 || nx > 5 || ny < p0 || ny > p0 + 2) continue;
        if (!((x === 4 && y === cy) || (nx === 4 && ny === cy))) continue;
        n = pushMoves(out, n, from, nx, ny, side, b);
      }
      return n;
    }

    if (t === CHARIOT || t === CANNON) {
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (i = 0; i < 4; i++) {
        dx = dirs[i][0]; dy = dirs[i][1];
        nx = x; ny = y;
        var screen = false;
        while (true) {
          nx += dx; ny += dy;
          if (nx < 0 || nx > 8 || ny < 0 || ny > 9) break;
          var q = b[ny * COLS + nx];
          if (t === CHARIOT) {
            if (q === 0) { out[n++] = from * 100 + (ny * COLS + nx); continue; }
            if (signOf(q) !== side) out[n++] = from * 100 + (ny * COLS + nx);
            break;
          } else {
            if (!screen) {
              if (q !== 0) {
                if (typeOf(q) === CANNON) break;   // 포는 포를 넘을 수 없다
                screen = true;
              }
              continue;
            }
            if (q === 0) { out[n++] = from * 100 + (ny * COLS + nx); continue; }
            if (signOf(q) !== side && typeOf(q) !== CANNON) out[n++] = from * 100 + (ny * COLS + nx);
            break;
          }
        }
      }
      if (t === CHARIOT) n = genChariotPalace(b, x, y, side, from, out, n);
      else n = genCannonPalace(b, x, y, side, from, out, n);
      return n;
    }

    if (t === HORSE) {
      for (i = 0; i < 8; i++) {
        dx = HORSE_OFF[i][0]; dy = HORSE_OFF[i][1];
        nx = x + dx; ny = y + dy;
        if (nx < 0 || nx > 8 || ny < 0 || ny > 9) continue;
        var lx = (dx === 2 || dx === -2) ? x + (dx > 0 ? 1 : -1) : x;
        var ly = (dx === 2 || dx === -2) ? y : y + (dy > 0 ? 1 : -1);
        if (b[ly * COLS + lx] !== 0) continue;   // 멱
        n = pushMoves(out, n, from, nx, ny, side, b);
      }
      return n;
    }

    if (t === ELEPHANT) {
      for (i = 0; i < 8; i++) {
        dx = ELE_OFF[i][0]; dy = ELE_OFF[i][1];
        nx = x + dx; ny = y + dy;
        if (nx < 0 || nx > 8 || ny < 0 || ny > 9) continue;
        var sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
        var l1x, l1y, mx, my;
        if (dx === 3 || dx === -3) {
          l1x = x + sx; l1y = y; mx = x + 2 * sx; my = y + sy;
        } else {
          l1x = x; l1y = y + sy; mx = x + sx; my = y + 2 * sy;
        }
        if (b[l1y * COLS + l1x] !== 0 || b[my * COLS + mx] !== 0) continue;
        n = pushMoves(out, n, from, nx, ny, side, b);
      }
      return n;
    }

    if (t === SOLDIER) {
      var fy = side === CHO ? -1 : 1;
      n = pushMoves(out, n, from, x, y + fy, side, b);
      n = pushMoves(out, n, from, x - 1, y, side, b);
      n = pushMoves(out, n, from, x + 1, y, side, b);
      // 상대 궁성 안에서는 대각선 전진 가능
      var ep0 = side === CHO ? 0 : 7;
      if (x >= 3 && x <= 5 && y >= ep0 && y <= ep0 + 2) {
        var ecy = ep0 + 1;
        for (i = -1; i <= 1; i += 2) {
          nx = x + i; ny = y + fy;
          if (nx < 3 || nx > 5 || ny < ep0 || ny > ep0 + 2) continue;
          if (!((x === 4 && y === ecy) || (nx === 4 && ny === ecy))) continue;
          n = pushMoves(out, n, from, nx, ny, side, b);
        }
      }
      return n;
    }

    return n;
  }

  function genMoves(b, side, out, n) {
    for (var y = 0; y < ROWS; y++) {
      for (var x = 0; x < COLS; x++) {
        var p = b[y * COLS + x];
        if (p === 0 || signOf(p) !== side) continue;
        n = genPiece(b, x, y, p, out, n);
      }
    }
    return n;
  }

  /* ────────────────────────── 공격/장군 판정 ────────────────────────── */

  function isAttacked(b, x, y, S) {
    var i, dx, dy, nx, ny, ax, ay, q, q2;

    // 졸/병
    if (S === CHO) { if (y + 1 < ROWS && b[(y + 1) * COLS + x] === SOLDIER) return true; }
    else { if (y - 1 >= 0 && b[(y - 1) * COLS + x] === -SOLDIER) return true; }
    if (x - 1 >= 0 && b[y * COLS + x - 1] === S * SOLDIER) return true;
    if (x + 1 < COLS && b[y * COLS + x + 1] === S * SOLDIER) return true;

    // 졸의 궁성 대각선 공격 (공격받는 쪽 궁성 안에서만)
    var def = -S, p0 = palaceTop(def), ecy = p0 + 1;
    if (x >= 3 && x <= 5 && y >= p0 && y <= p0 + 2) {
      var fy = S === CHO ? 1 : -1;
      for (i = -1; i <= 1; i += 2) {
        ax = x + i; ay = y + fy;
        if (ax < 3 || ax > 5 || ay < p0 || ay > p0 + 2) continue;
        if (!((x === 4 && y === ecy) || (ax === 4 && ay === ecy))) continue;
        if (b[ay * COLS + ax] === S * SOLDIER) return true;
      }
    }

    // 궁/사 — 직선 1칸 (사·궁은 궁성 밖으로 나갈 수 없으므로 공격자도 궁성 안)
    var orth = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (i = 0; i < 4; i++) {
      ax = x + orth[i][0]; ay = y + orth[i][1];
      if (!onBoard(ax, ay)) continue;
      q = b[ay * COLS + ax];
      if (q !== S * KING && q !== S * GUARD) continue;
      var apo = palaceTop(S);
      if (ax < 3 || ax > 5 || ay < apo || ay > apo + 2) continue;
      return true;
    }
    // 궁/사 — 궁성 대각선 1칸
    var diag = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (i = 0; i < 4; i++) {
      ax = x + diag[i][0]; ay = y + diag[i][1];
      if (!onBoard(ax, ay)) continue;
      q = b[ay * COLS + ax];
      if (q !== S * KING && q !== S * GUARD) continue;
      for (var pi = 0; pi < 2; pi++) {
        if (palaceDiag(x, y, ax, ay, pi === 0 ? CHO : HAN)) return true;
      }
    }

    // 차 / 포 — 직선 광선
    var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (i = 0; i < 4; i++) {
      dx = dirs[i][0]; dy = dirs[i][1];
      nx = x + dx; ny = y + dy;
      var scr = null;
      while (onBoard(nx, ny)) {
        q = b[ny * COLS + nx];
        if (q !== 0) { scr = [nx, ny, q]; break; }
        nx += dx; ny += dy;
      }
      if (!scr) continue;
      if (scr[2] === S * CHARIOT) return true;
      if (typeOf(scr[2]) !== CANNON) {
        nx = scr[0] + dx; ny = scr[1] + dy;
        while (onBoard(nx, ny)) {
          q2 = b[ny * COLS + nx];
          if (q2 !== 0) { if (q2 === S * CANNON) return true; break; }
          nx += dx; ny += dy;
        }
      }
    }
    // 차 — 궁성 대각선 (중심 ↔ 모서리, 그리고 중심을 지나 반대 모서리)
    for (var pc = 0; pc < 2; pc++) {
      var cps = pc === 0 ? CHO : HAN;
      var pcy = palaceCenter(cps);
      if (!inPalace(x, y, cps)) continue;
      if (x === 4 && y === pcy) {
        // 중심 ← 네 모서리의 차
        if (b[(pcy - 1) * COLS + 3] === S * CHARIOT) return true;
        if (b[(pcy - 1) * COLS + 5] === S * CHARIOT) return true;
        if (b[(pcy + 1) * COLS + 3] === S * CHARIOT) return true;
        if (b[(pcy + 1) * COLS + 5] === S * CHARIOT) return true;
      } else if (y !== pcy && (x === 3 || x === 5)) {
        // 모서리 ← 중심의 차, 또는 (중심이 비었을 때) 반대편 모서리의 차
        var ccen = b[pcy * COLS + 4];
        if (ccen === S * CHARIOT) return true;
        if (ccen === 0) {
          var cox = x === 3 ? 5 : 3;
          var coy = y < pcy ? pcy + 1 : pcy - 1;
          if (b[coy * COLS + cox] === S * CHARIOT) return true;
        }
      }
    }
    // 포 — 궁성 대각선 (모서리 ← 반대 모서리의 포)
    for (var pj = 0; pj < 2; pj++) {
      var ps = pj === 0 ? CHO : HAN;
      var ccy = palaceCenter(ps);
      if (!inPalace(x, y, ps)) continue;
      if (y === ccy) continue;
      if (x !== 3 && x !== 5) continue;
      var ox = x === 3 ? 5 : 3;
      var oy = y < ccy ? ccy + 1 : ccy - 1;
      var c0 = b[ccy * COLS + 4];
      if (c0 !== 0 && typeOf(c0) !== CANNON && b[oy * COLS + ox] === S * CANNON) return true;
    }

    // 마
    for (i = 0; i < 8; i++) {
      dx = HORSE_OFF[i][0]; dy = HORSE_OFF[i][1];
      ax = x + dx; ay = y + dy;
      if (!onBoard(ax, ay)) continue;
      if (b[ay * COLS + ax] !== S * HORSE) continue;
      var lx = (dx === 2 || dx === -2) ? ax - (dx > 0 ? 1 : -1) : ax;
      var ly = (dx === 2 || dx === -2) ? ay : ay - (dy > 0 ? 1 : -1);
      if (b[ly * COLS + lx] === 0) return true;
    }

    // 상
    for (i = 0; i < 8; i++) {
      dx = ELE_OFF[i][0]; dy = ELE_OFF[i][1];
      ax = x + dx; ay = y + dy;
      if (!onBoard(ax, ay)) continue;
      if (b[ay * COLS + ax] !== S * ELEPHANT) continue;
      var sdx = -dx, sdy = -dy;
      var l1x, l1y, mx, my;
      if (dx === 3 || dx === -3) {
        l1x = ax + (sdx > 0 ? 1 : -1); l1y = ay;
        mx = ax + 2 * (sdx > 0 ? 1 : -1); my = ay + (sdy > 0 ? 1 : -1);
      } else {
        l1x = ax; l1y = ay + (sdy > 0 ? 1 : -1);
        mx = ax + (sdx > 0 ? 1 : -1); my = ay + 2 * (sdy > 0 ? 1 : -1);
      }
      if (b[l1y * COLS + l1x] === 0 && b[my * COLS + mx] === 0) return true;
    }

    return false;
  }

  function findKing(b, side) {
    var target = side * KING;
    for (var i = 0; i < N; i++) if (b[i] === target) return i;
    return -1;
  }

  /* 빅장(비장): 두 궁이 같은 열에서 사이에 아무 기물 없이 마주 보는 상태.
     한국 정식 규칙에서는 이런 수가 합법이고, 상대가 피하지 않고 그대로 두면 무승부가 된다.
     (장군 판정과는 별개 — 궁은 한 칸만 움직이므로 마주 봐도 서로를 공격하지 않는다.) */
  function kingsFacing(b) {
    var ck = -1, hk = -1;
    for (var i = 0; i < N; i++) {
      var p = b[i];
      if (p === KING) ck = i; else if (p === -KING) hk = i;
    }
    if (ck < 0 || hk < 0) return false;
    if (ck % COLS !== hk % COLS) return false;
    var x = ck % COLS;
    var cy = yOf(ck), hy = yOf(hk);
    var y1 = cy < hy ? cy : hy, y2 = cy < hy ? hy : cy;
    for (var y = y1 + 1; y < y2; y++) if (b[y * COLS + x] !== 0) return false;
    return true; // 빅장
  }

  /* 장군 판정 — 순수하게 공격받는지만 본다. 빅장은 장군이 아니다. */
  function inCheck(b, side) {
    var k = findKing(b, side);
    if (k < 0) return true;
    return isAttacked(b, k % COLS, yOf(k), -side);
  }

  /* ────────────────────────── make / unmake ────────────────────────── */

  function doMove(b, m) {
    var from = (m / 100) | 0, to = m % 100;
    var cap = b[to];
    b[to] = b[from];
    b[from] = 0;
    return cap;
  }
  function undoMoveRaw(b, m, cap) {
    var from = (m / 100) | 0, to = m % 100;
    b[from] = b[to];
    b[to] = cap;
  }

  /* ────────────────────────── 평가 함수 ────────────────────────── */

  var PST = null;

  function buildPST() {
    PST = {};
    PST[SOLDIER] = new Int16Array(N);
    PST[CHARIOT] = new Int16Array(N);
    PST[CANNON] = new Int16Array(N);
    PST[HORSE] = new Int16Array(N);
    PST[ELEPHANT] = new Int16Array(N);
    PST[GUARD] = new Int16Array(N);
    PST[KING] = new Int16Array(N);

    var colCenter = [0, 5, 9, 13, 15, 13, 9, 5, 0];

    for (var y = 0; y < ROWS; y++) {
      for (var x = 0; x < COLS; x++) {
        var i = y * COLS + x;
        // 초 기준 (y=6 시작, 위로 전진)
        var prog = 6 - y;                        // 0(진영) ~ 6(적진)
        var sRow = [26, 55, 66, 52, 34, 16, 0, -10, 0, 0]; // y=0..6 대응
        PST[SOLDIER][i] = (y <= 6 ? sRow[y] : 0) + colCenter[x] * 0.55;

        PST[CHARIOT][i] = colCenter[x] * 0.9 + (y >= 2 && y <= 7 ? 8 : 0) + (y === 0 || y === 9 ? -6 : 0);
        PST[CANNON][i] = colCenter[x] * 0.7 + (y >= 2 && y <= 6 ? 6 : 0);
        PST[HORSE][i] = colCenter[x] * 1.1 + (x === 0 || x === 8 ? -12 : 0) + (y >= 2 && y <= 7 ? 4 : 0);
        PST[ELEPHANT][i] = (y >= 7 ? 10 : (y <= 2 ? -4 : -8)) + (x === 2 || x === 6 ? 6 : 0);
        PST[GUARD][i] = (y >= 7 && x >= 3 && x <= 5) ? 12 : -25;
        PST[KING][i] = (y >= 8) ? 10 : (y === 7 ? 0 : -30);
        void prog;
      }
    }
  }

  function pstOf(t, side, i) {
    return PST[t][side === CHO ? i : idx(xOf(i), 9 - yOf(i))];
  }

  /* 초 관점 점수 */
  function evaluate(b) {
    if (!PST) buildPST();
    var score = 0;
    var choCan = 0, hanCan = 0, choGuard = 0, hanGuard = 0;
    for (var i = 0; i < N; i++) {
      var p = b[i];
      if (p === 0) continue;
      var t = typeOf(p), side = signOf(p);
      if (t === KING) continue;
      var v = VALUE[t] + pstOf(t, side, i);
      if (side === CHO) {
        score += v;
        if (t === CANNON) choCan++;
        if (t === GUARD) choGuard++;
      } else {
        score -= v;
        if (t === CANNON) hanCan++;
        if (t === GUARD) hanGuard++;
      }
    }
    // 포 2개 이상일 때의 시너지
    if (choCan >= 2) score += 30;
    if (hanCan >= 2) score -= 30;
    // 궁 안전도: 사가 없으면 위험
    if (choGuard === 0) score -= 45;
    if (hanGuard === 0) score += 45;

    // 차의 열린 길(간단 기동성): 차 위치에서 상하좌우 3칸 이내 빈 칸 수
    score += chariotOpen(b, CHO) - chariotOpen(b, HAN);

    return score | 0;
  }

  function chariotOpen(b, side) {
    var total = 0;
    for (var i = 0; i < N; i++) {
      if (b[i] !== side * CHARIOT) continue;
      var x = xOf(i), y = yOf(i);
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var d = 0; d < 4; d++) {
        var nx = x, ny = y;
        for (var s = 0; s < 3; s++) {
          nx += dirs[d][0]; ny += dirs[d][1];
          if (!onBoard(nx, ny)) break;
          if (b[ny * COLS + nx] !== 0) break;
          total += 3;
        }
      }
    }
    return total;
  }

  /* ────────────────────────── 표기 ────────────────────────── */

  function moveText(m) {
    var from = (m / 100) | 0, to = m % 100;
    return '(' + (xOf(from) + 1) + ',' + (yOf(from) + 1) + ')→(' + (xOf(to) + 1) + ',' + (yOf(to) + 1) + ')';
  }

  /* ────────────────────────── Game ────────────────────────── */

  var FORMATIONS = {
    'masangmasang': [HORSE, ELEPHANT, HORSE, ELEPHANT],   // 마상마상 · 왼귀마
    'sangmamasang': [ELEPHANT, HORSE, HORSE, ELEPHANT],   // 상마마상 · 오른귀마
    'masangsangma': [HORSE, ELEPHANT, ELEPHANT, HORSE],   // 마상상마 · 원앙마
    'sangmasangma': [ELEPHANT, HORSE, ELEPHANT, HORSE]    // 상마상마 · 양귀마
  };
  var FORMATION_LABEL = {
    'masangmasang': '마상마상 · 왼귀마',
    'sangmamasang': '상마마상 · 오른귀마',
    'masangsangma': '마상상마 · 원앙마',
    'sangmasangma': '상마상마 · 양귀마'
  };

  function Game() {
    this.b = new Int8Array(N);
    this.turn = CHO;
    this.history = [];       // {m, cap, hash, turn, check, text}
    this.hashes = [];        // 국면 해시 (반복 판정)
    this.startTurn = CHO;
    this.choForm = 'masangmasang';
    this.hanForm = 'masangmasang';
    this.over = false;
    this.result = null;      // {winner, reason}
    this.lastMove = null;
  }

  Game.prototype.setup = function (choForm, hanForm, first) {
    this.b = new Int8Array(N);
    this.choForm = choForm || 'masangmasang';
    this.hanForm = hanForm || 'masangmasang';
    this.history = [];
    this.over = false;
    this.result = null;
    this.lastMove = null;
    this.turn = first || CHO;
    this.startTurn = this.turn;

    this._place(HAN);
    this._place(CHO);
    this.hashes = [hashBoard(this.b, this.turn)];
  };

  Game.prototype._place = function (side) {
    var b = this.b;
    var back = side === CHO ? 9 : 0;
    var kingRow = side === CHO ? 8 : 1;
    var solRow = side === CHO ? 6 : 3;
    var canRow = side === CHO ? 7 : 2;

    function put(x, y, t) { b[idx(x, y)] = side * t; }

    put(0, back, CHARIOT);
    put(8, back, CHARIOT);
    var f = FORMATIONS[side === CHO ? this.choForm : this.hanForm];
    var cols = [1, 2, 6, 7];
    for (var i = 0; i < 4; i++) put(cols[i], back, f[i]);
    put(3, back, GUARD);
    put(5, back, GUARD);
    put(4, kingRow, KING);
    put(1, canRow, CANNON);
    put(7, canRow, CANNON);
    for (var x = 0; x < 9; x += 2) put(x, solRow, SOLDIER);
  };

  Game.prototype.hash = function () { return hashBoard(this.b, this.turn); };

  Game.prototype.legalMoves = function (side) {
    side = side || this.turn;
    var buf = new Int32Array(256);
    var n = genMoves(this.b, side, buf, 0);
    var res = [];
    for (var i = 0; i < n; i++) {
      var m = buf[i];
      var cap = doMove(this.b, m);
      if (!inCheck(this.b, side) && typeOf(cap) !== KING) res.push(m);
      undoMoveRaw(this.b, m, cap);
    }
    return res;
  };

  Game.prototype.pseudoMoves = function (side) {
    var buf = new Int32Array(256);
    var n = genMoves(this.b, side || this.turn, buf, 0);
    return Array.prototype.slice.call(buf.subarray(0, n));
  };

  Game.prototype.movesFrom = function (x, y) {
    var side = this.turn;
    var p = this.b[idx(x, y)];
    if (p === 0 || signOf(p) !== side) return [];
    var all = this.legalMoves(side);
    var res = [];
    for (var i = 0; i < all.length; i++) if (((all[i] / 100) | 0) === idx(x, y)) res.push(all[i] % 100);
    return res;
  };

  Game.prototype.isLegal = function (m) {
    var side = this.turn;
    if (signOf(this.b[(m / 100) | 0]) !== side) return false;
    var cap = doMove(this.b, m);
    var ok = !inCheck(this.b, side) && typeOf(cap) !== KING;
    undoMoveRaw(this.b, m, cap);
    return ok;
  };

  /** 수를 둔다. 성공하면 수 정보를, 실패하면 null */
  Game.prototype.play = function (m) {
    if (this.over) return null;
    if (!this.isLegal(m)) return null;
    var from = (m / 100) | 0, to = m % 100;
    var wasFacing = kingsFacing(this.b);
    var cap = doMove(this.b, m);
    var nowFacing = kingsFacing(this.b);
    var rec = {
      m: m, from: from, to: to, cap: cap, side: this.turn,
      text: moveText(m), glyph: GLYPH[this.turn + ':' + typeOf(this.b[to])],
      facingBefore: wasFacing, facingAfter: nowFacing,
      facingCreated: !wasFacing && nowFacing,   // 이 수로 빅장을 걸었다
      facingKept: wasFacing && nowFacing        // 빅장을 피하지 않았다 → 무승부
    };
    this.turn = -this.turn;
    this.history.push(rec);
    this.lastMove = rec;
    var h = hashBoard(this.b, this.turn);
    this.hashes.push(h);
    rec.check = this.inCheck(this.turn);
    this._updateStatus(wasFacing);
    return rec;
  };

  /** 한수 쉼 — 빅장을 피하지 않고 그대로 두면 이것도 빅장 무승부가 된다 */
  Game.prototype.pass = function () {
    if (this.over) return null;
    if (this.inCheck(this.turn)) return null;
    var wasFacing = kingsFacing(this.b);
    this.turn = -this.turn;
    var rec = {
      m: -1, from: -1, to: -1, cap: 0, side: -this.turn, pass: true, text: '한수 쉼', glyph: '休',
      facingBefore: wasFacing, facingAfter: wasFacing,
      facingCreated: false, facingKept: wasFacing
    };
    this.history.push(rec);
    this.lastMove = rec;
    this.hashes.push(hashBoard(this.b, this.turn));
    rec.check = this.inCheck(this.turn);
    this._updateStatus(wasFacing);
    return rec;
  };

  Game.prototype.unmake = function () {
    if (!this.history.length) return false;
    var rec = this.history.pop();
    this.hashes.pop();
    if (!rec.pass) undoMoveRaw(this.b, rec.m, rec.cap);
    this.turn = rec.side;
    this.over = false;
    this.result = null;
    this.lastMove = this.history.length ? this.history[this.history.length - 1] : null;
    return true;
  };

  Game.prototype.inCheck = function (side) { return inCheck(this.b, side === undefined ? this.turn : side); };
  Game.prototype.kingsFacing = function () { return kingsFacing(this.b); };

  Game.prototype.repetition = function () {
    if (!this.hashes.length) return 0;
    var h = this.hashes[this.hashes.length - 1], c = 0;
    for (var i = 0; i < this.hashes.length; i++) if (this.hashes[i] === h) c++;
    return c;
  };

  Game.prototype._updateStatus = function (wasFacing) {
    this.over = false;
    this.result = null;
    var side = this.turn;
    // 빅장을 피하지 않았다 → 빅장 무승부
    if (wasFacing && kingsFacing(this.b)) {
      this.over = true;
      this.result = { winner: 0, reason: '빅장 무승부', detail: '빅장을 피하지 않았습니다' };
      return;
    }
    if (this.repetition() >= 3) {
      this.over = true;
      this.result = { winner: 0, reason: '무승부', detail: '같은 국면 3회 반복' };
      return;
    }
    // 외통수 / 막힘
    if (this.legalMoves(side).length === 0) {
      this.over = true;
      this.result = {
        winner: -side,
        reason: this.inCheck(side) ? '외통수' : '수를 둘 곳 없음',
        detail: this.inCheck(side) ? '장군을 피할 수 없습니다' : '둘 수 있는 합법수가 없습니다'
      };
    }
  };

  /** 진영별 남은 기물 점수 (궁 제외) */
  Game.prototype.points = function (side) {
    var s = 0;
    for (var i = 0; i < N; i++) {
      var p = this.b[i];
      if (p === 0 || signOf(p) !== side) continue;
      s += POINT[typeOf(p)];
    }
    return s;
  };

  /** 잡은 기물 목록: {type: count} — side가 잡아서 가진 상대 기물 */
  Game.prototype.capturedBy = function (side) {
    var out = {};
    for (var i = 0; i < this.history.length; i++) {
      var r = this.history[i];
      if (!r.cap || r.pass) continue;
      if (r.side !== side) continue;
      var t = typeOf(r.cap);
      out[t] = (out[t] || 0) + 1;
    }
    return out;
  };

  /* ────────────────────────── 내보내기 ────────────────────────── */

  var API = {
    COLS: COLS, ROWS: ROWS, N: N,
    EMPTY: EMPTY, KING: KING, GUARD: GUARD, ELEPHANT: ELEPHANT, HORSE: HORSE,
    CHARIOT: CHARIOT, CANNON: CANNON, SOLDIER: SOLDIER,
    CHO: CHO, HAN: HAN,
    GLYPH: GLYPH, TYPE_NAME: TYPE_NAME, SIDE_NAME: SIDE_NAME, VALUE: VALUE, POINT: POINT,
    FORMATIONS: FORMATIONS, FORMATION_LABEL: FORMATION_LABEL,
    ZOB: ZOB, ZTURN: ZTURN,
    signOf: signOf, typeOf: typeOf, onBoard: onBoard, idx: idx, xOf: xOf, yOf: yOf,
    inPalace: inPalace, palaceCenter: palaceCenter, palaceDiag: palaceDiag,
    genMoves: genMoves, genPiece: genPiece,
    doMove: doMove, undoMoveRaw: undoMoveRaw,
    isAttacked: isAttacked, inCheck: inCheck, kingsFacing: kingsFacing, findKing: findKing,
    hashBoard: hashBoard, evaluate: evaluate, buildPST: buildPST,
    moveText: moveText, Game: Game
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.Janggi = API;
})(typeof self !== 'undefined' ? self : this);
