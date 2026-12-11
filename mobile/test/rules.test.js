/*!
 * rules.test.js — janggi-rules.js 규칙 검증 (node 또는 quickjs에서 실행)
 *
 *   1) 차의 궁성 대각선 공격/장군 판정 단위 검사
 *   2) 사용자가 신고한 실제 국면(궁성 모서리 차 → 중심의 왕) 회귀 검사
 *   3) 수 생성(genMoves) ↔ 공격 판정(isAttacked) 교차 검증
 *      - 실제 대국 표본(랜덤 합법수 진행) + 임의 배치 국면
 *      - "어떤 기물이 x,y로 갈 수 있으면 isAttacked(x,y)는 반드시 true"
 *      - inCheck(b, side) === (빅장 || 상대 수도로 왕을 잡을 수 있음)
 */
(function (root) {
  'use strict';

  function runTests(R) {
    var res = { pass: 0, fail: 0, notes: [], failures: [] };

    function ok(cond, name) {
      if (cond) res.pass++;
      else { res.fail++; res.failures.push(name); }
    }
    function note(s) { res.notes.push(s); }

    var COLS = R.COLS, N = R.N;
    var KING = R.KING, GUARD = R.GUARD, ELEPHANT = R.ELEPHANT, HORSE = R.HORSE;
    var CHARIOT = R.CHARIOT, CANNON = R.CANNON, SOLDIER = R.SOLDIER;
    var CHO = R.CHO, HAN = R.HAN;

    function emptyBoard() { return new Int8Array(N); }
    function put(b, x, y, p) { b[y * COLS + x] = p; }
    function at(b, x, y) { return b[y * COLS + x]; }
    function attacked(b, x, y, S) { return R.isAttacked(b, x, y, S) === true; }

    /* ─────────── 1) 차의 궁성 대각선 ─────────── */

    (function chariotPalaceUnit() {
      var sides = [{ s: CHO, cy: 8 }, { s: HAN, cy: 1 }];
      for (var si = 0; si < sides.length; si++) {
        var s = sides[si].s, cy = sides[si].cy;
        var corners = [[3, cy - 1], [5, cy - 1], [3, cy + 1], [5, cy + 1]];

        // (a) 모서리의 차 → 중심 공격
        for (var c = 0; c < 4; c++) {
          var b = emptyBoard();
          put(b, corners[c][0], corners[c][1], s * CHARIOT);
          ok(attacked(b, 4, cy, s),
            '차 모서리(' + corners[c][0] + ',' + corners[c][1] + ')→중심 공격 s=' + s);
          // 궁성 대각선으로 이어지지 않는 칸은 공격하지 않는다
          ok(!attacked(b, 2, cy, s),
            '차 모서리는 대각선이 아닌 칸(2,' + cy + ')을 공격하지 않음 s=' + s);
        }

        // (b) 중심의 차 → 네 모서리 공격
        for (var c2 = 0; c2 < 4; c2++) {
          var b2 = emptyBoard();
          put(b2, 4, cy, s * CHARIOT);
          ok(attacked(b2, corners[c2][0], corners[c2][1], s),
            '차 중심→모서리(' + corners[c2][0] + ',' + corners[c2][1] + ') 공격 s=' + s);
        }

        // (c) 중심이 비었을 때 모서리 차 → 반대편 모서리 공격(중심을 지나서)
        for (var c3 = 0; c3 < 4; c3++) {
          var b3 = emptyBoard();
          var fx = corners[c3][0], fy = corners[c3][1];
          put(b3, fx, fy, s * CHARIOT);
          var ox = fx === 3 ? 5 : 3;
          var oy = fy < cy ? cy + 1 : cy - 1;
          ok(attacked(b3, ox, oy, s),
            '차 모서리→반대 모서리(' + ox + ',' + oy + ') 공격(중심 빔) s=' + s);
          // 중심이 막히면 반대편 모서리는 공격 불가
          var b4 = emptyBoard();
          put(b4, fx, fy, s * CHARIOT);
          put(b4, 4, cy, -s * SOLDIER);
          ok(!attacked(b4, ox, oy, s),
            '중심이 적 기물로 막히면 반대 모서리 공격 불가 s=' + s);
          ok(attacked(b4, 4, cy, s),
            '중심의 적 기물은 모서리 차가 공격함 s=' + s);
          // 중심이 (아군이든 적이든) 채워져 있으면 반대 모서리로 지나갈 수 없다
          var b5 = emptyBoard();
          put(b5, fx, fy, s * CHARIOT);
          put(b5, 4, cy, s * CANNON);   // 모서리를 공격하지 않는 아군 기물
          ok(!attacked(b5, ox, oy, s), '중심 기물이 반대 모서리 길을 막음 s=' + s);
        }
      }

      // 다른 진영의 궁성 안 사각 공격은 그 궁성 기준으로만 성립
      var b6 = emptyBoard();
      put(b6, 5, 2, CHO * CHARIOT);            // 한 궁성 모서리
      ok(attacked(b6, 4, 1, CHO), '한 궁성 중심도 차의 대각 공격 대상');
      ok(!attacked(b6, 4, 8, CHO), '초 궁성 중심은 이 차의 공격 대상 아님');
    })();

    /* ─────────── 2) 신고된 국면 회귀 검사 ─────────── */

    (function reportedPosition() {
      // 초 차 (5,2) · 한 왕 (4,1) · 한 사 (3,1) · 한 포 (4,2)
      function base() {
        var b = emptyBoard();
        put(b, 5, 2, CHO * CHARIOT);
        put(b, 4, 1, HAN * KING);
        put(b, 3, 1, HAN * GUARD);
        put(b, 4, 2, HAN * CANNON);
        return b;
      }
      var b = base();
      ok(attacked(b, 4, 1, CHO), '신고 국면: isAttacked(4,1,초) = true');
      ok(R.inCheck(b, HAN) === true, '신고 국면: inCheck(한) = true');

      var pseudo = R.genMoves ? (function () {
        var buf = new Int32Array(256);
        var n = R.genMoves(b, HAN, buf, 0);
        return Array.prototype.slice.call(buf.subarray(0, n));
      })() : [];

      var legal = [];
      (function () {
        var g = new R.Game();
        g.b = new Int8Array(b);
        g.turn = HAN;
        legal = g.legalMoves(HAN);
      })();

      var legalSet = {};
      for (var i = 0; i < legal.length; i++) legalSet[legal[i]] = true;

      // 장군을 풀지 않는 수도, 왕을 잡는 수도 합법수가 될 수 없다
      var unresolved = 0, kingCap = 0;
      for (var j = 0; j < pseudo.length; j++) {
        var m = pseudo[j];
        var cap = R.doMove(b, m);
        var stillCheck = R.inCheck(b, HAN);
        var capturedKing = R.typeOf(cap) === KING;
        R.undoMoveRaw(b, m, cap);
        if (capturedKing) kingCap++;
        if (stillCheck) {
          unresolved++;
          ok(!legalSet[m], '장군 방치 수가 불법 처리됨 ' + R.moveText(m));
        }
      }
      ok(unresolved > 0, '신고 국면에 장군 방치 후보가 존재(검사 전제)');
      note('신고 국면: 의사수 ' + pseudo.length + ' · 장군 방치 ' + unresolved +
        ' · 왕 잡기 ' + kingCap + ' · 합법수 ' + legal.length);

      // 합법수는 모두 장군을 푼다
      for (var k = 0; k < legal.length; k++) {
        var cap2 = R.doMove(b, legal[k]);
        ok(!R.inCheck(b, HAN), '합법수는 장군을 푼다 ' + R.moveText(legal[k]));
        R.undoMoveRaw(b, legal[k], cap2);
      }

      // 탈출 수가 있는 국면: 한 차 (8,2)가 초 차 (5,2)를 잡아 장군을 푼다
      var b2 = base();
      put(b2, 8, 2, HAN * CHARIOT);
      var g2 = new R.Game();
      g2.b = new Int8Array(b2);
      g2.turn = HAN;
      var legal2 = g2.legalMoves(HAN);
      var escape = R.idx(8, 2) * 100 + R.idx(5, 2);
      var found = false;
      for (var q = 0; q < legal2.length; q++) if (legal2[q] === escape) found = true;
      ok(found, '장군을 푸는 차 잡기 수가 합법수로 인정됨');
    })();

    /* ─────────── 3) 수 생성 ↔ 공격 판정 교차 검증 ─────────── */

    var buf = new Int32Array(512);

    function kingIdx(b, side) { return R.findKing(b, side); }

    /* isAttacked와 독립적인 판정: 상대의 수도 중 왕 칸을 잡는 수가 있는가 */
    function kingCapturable(b, side) {
      var k = kingIdx(b, side);
      if (k < 0) return true;
      var n = R.genMoves(b, -side, buf, 0);
      for (var i = 0; i < n; i++) if (buf[i] % 100 === k) return true;
      return false;
    }

    function checkPosition(b, tag) {
      // (가) 어떤 기물이 x,y로 갈 수 있으면 그 칸은 공격받는 칸이다
      for (var si = 0; si < 2; si++) {
        var side = si === 0 ? CHO : HAN;
        var n = R.genMoves(b, side, buf, 0);
        for (var i = 0; i < n; i++) {
          var to = buf[i] % 100;
          var tx = to % COLS, ty = (to / COLS) | 0;
          if (!attacked(b, tx, ty, side)) {
            res.fail++;
            var frm = (buf[i] / 100) | 0;
            res.failures.push('이동 가능한데 isAttacked=false [' + tag + '] ' +
              R.SIDE_NAME[side] + ' ' + R.moveText(buf[i]) +
              ' piece=' + R.TYPE_NAME[R.typeOf(b[frm])] +
              ' at(' + (frm % COLS) + ',' + ((frm / COLS) | 0) + ')' +
              ' to=' + b[to] + ' kingAt=' + R.findKing(b, -side));
            if (res.failures.length > 40) return;
          } else res.pass++;
        }
      }
      // (나) 장군 판정 == (빅장 || 상대 수도로 왕을 잡을 수 있음)
      for (var sj = 0; sj < 2; sj++) {
        var s2 = sj === 0 ? CHO : HAN;
        var expect = R.kingsFacing(b) || kingCapturable(b, s2);
        var got = R.inCheck(b, s2) === true;
        if (got !== expect) {
          res.fail++;
          res.failures.push('inCheck 불일치 [' + tag + '] ' + R.SIDE_NAME[s2] +
            ' got=' + got + ' expect=' + expect);
          if (res.failures.length > 40) return;
        } else res.pass++;
      }
    }

    // (a) 실제 대국 표본
    var seedState = 20261211;
    function rnd() {
      seedState ^= seedState << 13; seedState |= 0;
      seedState ^= seedState >>> 17;
      seedState ^= seedState << 5; seedState |= 0;
      return (seedState >>> 0) / 4294967296;
    }

    var forms = Object.keys(R.FORMATIONS);
    var positions = 0;
    for (var gnum = 0; gnum < 120; gnum++) {
      var g = new R.Game();
      g.setup(forms[(rnd() * forms.length) | 0], forms[(rnd() * forms.length) | 0], rnd() < 0.5 ? CHO : HAN);
      checkPosition(g.b, 'start#' + gnum); positions++;
      for (var ply = 0; ply < 70 && !g.over; ply++) {
        var mv = g.legalMoves(g.turn);
        if (!mv.length) break;
        g.play(mv[(rnd() * mv.length) | 0]);
        checkPosition(g.b, 'game' + gnum + '.ply' + ply); positions++;
        if (res.failures.length > 40) break;
      }
      if (res.failures.length > 40) break;
    }
    note('대국 표본 국면 ' + positions + '개 검사');

    // (b) 임의 배치 국면 (왕·사는 궁성 안, 나머지는 전 구역 무작위)
    var SET = [];
    (function () {
      for (var s = 0; s < 2; s++) {
        var side = s === 0 ? CHO : HAN;
        [CHARIOT, CHARIOT, CANNON, CANNON, HORSE, HORSE, ELEPHANT, ELEPHANT,
          SOLDIER, SOLDIER, SOLDIER, SOLDIER, SOLDIER].forEach(function (t) {
          SET.push(side * t);
        });
      }
    })();

    var rp = 0;
    for (var r = 0; r < 4000; r++) {
      var b2 = emptyBoard();
      var used = new Uint8Array(N);
      // 궁·사는 궁성 안에서만 (실전에서 나올 수 있는 배치)
      var fixed = [[CHO, 8], [HAN, 1]];
      for (var ki = 0; ki < 2; ki++) {
        var kside = fixed[ki][0], kcy = fixed[ki][1];
        var sqs = [];
        for (var yy = kcy - 1; yy <= kcy + 1; yy++) for (var xx = 3; xx <= 5; xx++) sqs.push(yy * COLS + xx);
        // 9칸 중 무작위 3칸: 왕 + 사 2
        for (var t2 = 0; t2 < 3; t2++) {
          var pick = (rnd() * sqs.length) | 0;
          var sq0 = sqs.splice(pick, 1)[0];
          used[sq0] = 1;
          b2[sq0] = t2 === 0 ? kside * KING : kside * GUARD;
        }
      }
      for (var pi = 0; pi < SET.length; pi++) {
        var p = SET[pi];
        var sq = (rnd() * N) | 0;
        if (used[sq]) continue;
        used[sq] = 1;
        b2[sq] = p;
      }
      checkPosition(b2, 'rand#' + r);
      rp++;
      if (res.failures.length > 40) break;
    }
    note('임의 배치 국면 ' + rp + '개 검사');

    /* ─────────── 4) 기준값(회귀) ─────────── */

    (function baseline() {
      var g = new R.Game();
      g.setup('masangmasang', 'masangmasang', CHO);
      var n = g.legalMoves(CHO).length;
      res.notes.push('초기 국면 초 합법수 = ' + n);
      ok(n > 0, '초기 국면에 합법수가 있음');
      ok(R.inCheck(g.b, CHO) === false && R.inCheck(g.b, HAN) === false,
        '초기 국면은 장군 아님');
    })();

    return res;
  }

  root.runTests = runTests;
  if (typeof module !== 'undefined' && module.exports) module.exports = runTests;
})(typeof self !== 'undefined' ? self : this);
