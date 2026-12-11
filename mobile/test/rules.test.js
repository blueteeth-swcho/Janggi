/*!
 * rules.test.js — janggi-rules.js 규칙 검증 (node 또는 quickjs에서 실행)
 *
 *   1) 차의 궁성 대각선 공격/장군 판정 단위 검사
 *   2) 사용자가 신고한 실제 국면(궁성 모서리 차 → 중심의 왕) 회귀 검사
 *   3) 수 생성(genMoves) ↔ 공격 판정(isAttacked) 교차 검증
 *      - 실제 대국 표본(랜덤 합법수 진행) + 임의 배치 국면
 *      - "어떤 기물이 x,y로 갈 수 있으면 isAttacked(x,y)는 반드시 true"
 *      - inCheck(b, side) === (상대 수도로 왕을 잡을 수 있음)  ← 빅장은 장군이 아니다
 *   4) 빅장(비장) 정식 규칙
 *      - 빅장을 만드는 수는 합법수(궁 이동·사이 기물 치우기)
 *      - 빅장 상태에서 상대가 피하지 않고 두면(또는 한수 쉼) 빅장 무승부
 *      - 궁을 다른 열로 피하거나 사이에 기물을 끼우면 대국 계속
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
      // (나) 장군 판정 == 상대 수도로 왕을 잡을 수 있음 (빅장은 장군이 아니다)
      for (var sj = 0; sj < 2; sj++) {
        var s2 = sj === 0 ? CHO : HAN;
        var expect = kingCapturable(b, s2);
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
    var facingSamples = 0, facingCreatedSamples = 0;
    for (var gnum = 0; gnum < 120; gnum++) {
      var g = new R.Game();
      g.setup(forms[(rnd() * forms.length) | 0], forms[(rnd() * forms.length) | 0], rnd() < 0.5 ? CHO : HAN);
      checkPosition(g.b, 'start#' + gnum); positions++;
      for (var ply = 0; ply < 70 && !g.over; ply++) {
        var mv = g.legalMoves(g.turn);
        if (!mv.length) break;
        var rec = g.play(mv[(rnd() * mv.length) | 0]);
        if (rec && rec.facingKept) {
          // 빅장을 피하지 않은 수 → 반드시 빅장 무승부로 끝난다
          ok(g.over && g.result && g.result.winner === 0 && g.result.reason === '빅장 무승부',
            '표본 대국: 빅장 유지 수가 빅장 무승부로 종료 [' + gnum + '/' + ply + ']');
          note('표본 대국에서 빅장 무승부 발생 [' + gnum + '/' + ply + ']');
        }
        if (rec && rec.facingCreated) facingCreatedSamples++;
        if (g.kingsFacing()) facingSamples++;
        checkPosition(g.b, 'game' + gnum + '.ply' + ply); positions++;
        if (res.failures.length > 40) break;
      }
      if (res.failures.length > 40) break;
    }
    note('대국 표본 국면 ' + positions + '개 검사 · 빅장 국면 ' + facingSamples +
      ' · 새로 빅장을 만든 수 ' + facingCreatedSamples);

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

    /* ─────────── 4) 빅장(비장) 정식 규칙 ─────────── */

    (function bikjang() {
      /* 판 만들기: 초 궁 (4,8) · 사 (3,9) · 사 (5,9) · 차 (4,5) / 한 궁 (4,1) · 사 (3,2) */
      function base() {
        var b = emptyBoard();
        put(b, 4, 8, CHO * KING);
        put(b, 3, 9, CHO * GUARD);
        put(b, 5, 9, CHO * GUARD);
        put(b, 4, 5, CHO * CHARIOT);      // 두 궁 사이를 막고 있는 기물
        put(b, 4, 1, HAN * KING);
        put(b, 3, 2, HAN * GUARD);
        return b;
      }
      function mk(b, turn) {
        var g = new R.Game();
        g.b = new Int8Array(b);
        g.turn = turn;
        g.hashes = [R.hashBoard(g.b, turn)];
        return g;
      }
      function legalOf(g) {
        var out = {};
        var mv = g.legalMoves(g.turn);
        for (var i = 0; i < mv.length; i++) out[mv[i]] = true;
        return out;
      }

      // (a) 막는 기물이 없으면 두 궁이 마주 보지만, 장군은 아니다
      var open = base();
      open[R.idx(4, 5)] = 0;
      ok(R.kingsFacing(open) === true, '빅장: 두 궁이 같은 열에서 마주 봄');
      ok(R.inCheck(open, CHO) === false, '빅장: 초는 장군 아님(마주 봄은 장군이 아니다)');
      ok(R.inCheck(open, HAN) === false, '빅장: 한도 장군 아님');
      ok(R.isAttacked(open, 4, 1, CHO) === false, '빅장: 궁은 마주 본 궁을 공격하지 않음');
      ok(R.isAttacked(open, 4, 8, HAN) === false, '빅장: 반대 방향도 마찬가지');

      // 사이에 기물이 끼면 빅장이 아니다
      var blocked = base();
      ok(R.kingsFacing(blocked) === false, '빅장 아님: 사이에 기물이 있음');

      // (b) 빅장을 만드는 수가 합법수 (예전에는 불법수로 막혔던 수)
      var g1 = mk(base(), CHO);
      var create = R.idx(4, 5) * 100 + R.idx(0, 5);   // 차를 옆으로 빼서 두 궁을 마주 보게
      ok(legalOf(g1)[create] === true, '빅장: 사이 기물을 치우는 수가 합법수');
      var rec1 = g1.play(create);
      ok(!!rec1, '빅장: 사이 기물 치우기 착수 성공');
      ok(rec1 && rec1.facingCreated === true, '빅장: 수 정보에 빅장 생성 표시');
      ok(rec1 && rec1.facingKept === false, '빅장: 이 수 자신은 빅장을 유지한 수가 아님');
      ok(g1.kingsFacing() === true, '빅장: 착수 후 실제로 마주 봄');
      ok(g1.over === false && g1.result === null, '빅장: 만든 쪽은 대국이 끝나지 않음');
      ok(rec1 && rec1.check === false, '빅장: 빅장은 장군으로 기록되지 않음');

      // (b-2) 궁을 옮겨 빅장을 만드는 수도 합법수
      var bKingMove = base();
      bKingMove[R.idx(4, 5)] = 0;                 // 사이를 비워 두고
      bKingMove[R.idx(4, 8)] = 0;
      put(bKingMove, 3, 8, CHO * KING);          // 초 궁 (3,8) → (4,8) 로 마주 보게
      var gKing = mk(bKingMove, CHO);
      var kingToFace = R.idx(3, 8) * 100 + R.idx(4, 8);
      ok(legalOf(gKing)[kingToFace] === true, '빅장: 궁을 마주 보는 자리로 옮기는 수가 합법수');
      var recK = gKing.play(kingToFace);
      ok(!!recK && recK.facingCreated === true && gKing.kingsFacing() === true,
        '빅장: 궁 이동으로 빅장 생성');
      ok(gKing.over === false, '빅장: 궁으로 만들어도 대국 계속');

      // (c) 상대가 피하지 않고 두면 빅장 무승부
      var g2 = mk(base(), CHO);
      g2.play(R.idx(4, 5) * 100 + R.idx(0, 5));   // 초가 빅장을 걺 → 이제 한 차례
      ok(g2.turn === HAN && g2.kingsFacing() === true, '빅장 무승부 전제: 한 차례 + 마주 봄');
      var keep = g2.play(R.idx(3, 2) * 100 + R.idx(3, 1));   // 사를 옮겨도 빅장 그대로
      ok(!!keep && keep.facingKept === true, '빅장 무승부: 피하지 않은 수 표시');
      ok(g2.over === true, '빅장 무승부: 대국 종료');
      ok(g2.result && g2.result.winner === 0, '빅장 무승부: 승자 없음(무승부)');
      ok(g2.result && g2.result.reason === '빅장 무승부', '빅장 무승부: 사유가 빅장 무승부');

      // (c-2) 빅장 상태에서 한수 쉼도 빅장 무승부
      var g3 = mk(base(), CHO);
      g3.play(R.idx(4, 5) * 100 + R.idx(0, 5));
      var passRec = g3.pass();
      ok(!!passRec && passRec.facingKept === true, '빅장 무승부: 한수 쉼에 빅장 유지 표시');
      ok(g3.over === true && g3.result && g3.result.reason === '빅장 무승부',
        '빅장 무승부: 한수 쉼은 빅장 무승부로 끝남');

      // (d) 궁을 다른 열로 피하면 대국 계속
      var g4 = mk(base(), CHO);
      g4.play(R.idx(4, 5) * 100 + R.idx(0, 5));
      var kingEscape = R.idx(4, 1) * 100 + R.idx(3, 1);   // 한 궁 (4,1) → (3,1)
      ok(legalOf(g4)[kingEscape] === true, '빅장 회피: 궁을 다른 열로 옮기는 수가 합법수');
      var esc = g4.play(kingEscape);
      ok(!!esc && esc.facingKept === false, '빅장 회피: 유지 표시 없음');
      ok(g4.kingsFacing() === false, '빅장 회피: 마주 봄이 풀림');
      ok(g4.over === false && g4.result === null, '빅장 회피: 대국 계속');
      ok(g4.turn === CHO, '빅장 회피: 차례가 넘어감');

      // (e) 두 궁 사이에 기물을 끼워도 대국 계속
      var bInsert = base();
      put(bInsert, 0, 4, HAN * CHARIOT);
      var g5 = mk(bInsert, CHO);
      g5.play(R.idx(4, 5) * 100 + R.idx(0, 5));
      var block2 = R.idx(0, 4) * 100 + R.idx(4, 4);        // 한 차를 사이에 끼움
      ok(legalOf(g5)[block2] === true, '빅장 회피: 사이에 기물을 끼우는 수가 합법수');
      var blk = g5.play(block2);
      ok(!!blk && blk.facingKept === false && g5.kingsFacing() === false,
        '빅장 회피: 기물 끼우기로 마주 봄 해소');
      ok(g5.over === false, '빅장 회피: 기물을 끼우면 대국 계속');

      // (f) 빅장 상태에서도 장군 판정은 공격만 본다 (빅장 + 장군 동시 성립 가능)
      var bCheck = base();
      put(bCheck, 0, 1, CHO * CHARIOT);          // 한 궁 (4,1)을 가로로 노리는 차
      bCheck[R.idx(4, 5)] = 0;                    // 두 궁 사이 비움 → 빅장 + 장군 대기
      var g6 = mk(bCheck, CHO);
      ok(R.kingsFacing(bCheck) === true, '빅장+장군: 빅장 상태');
      ok(R.inCheck(bCheck, HAN) === true, '빅장+장군: 한은 차에 맞아 장군');
      ok(R.inCheck(bCheck, CHO) === false, '빅장+장군: 초는 장군 아님');
      // 장군을 풀면서 빅장을 유지하지 않는 수는 계속, 피하지 않으면 무승부
      var g7 = mk(bCheck, HAN);
      var legal7 = g7.legalMoves(HAN);
      var keptFacing = 0, brokeFacing = 0, stillCheck = 0;
      for (var i7 = 0; i7 < legal7.length; i7++) {
        var c7 = R.doMove(g7.b, legal7[i7]);
        if (R.inCheck(g7.b, HAN)) stillCheck++;
        if (R.kingsFacing(g7.b)) keptFacing++; else brokeFacing++;
        R.undoMoveRaw(g7.b, legal7[i7], c7);
      }
      ok(stillCheck === 0, '빅장+장군: 합법수는 모두 장군을 푼다');
      note('빅장+장군 국면: 합법수 ' + legal7.length + ' · 마주 봄 유지 ' + keptFacing +
        ' · 마주 봄 해소 ' + brokeFacing);
    })();

    /* ─────────── 5) 기준값(회귀) ─────────── */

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
