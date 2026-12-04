# 장기 · 楚漢 — mobile

폰에서 바로 두는 한국 장기. 전통 원목 장기판과 팔각 나무 기물, 그리고 Web Worker에서 도는
고기력 AI가 한 화면에 들어갑니다. **PWA**로 설치하면 주소창 없이 전체화면 앱처럼 실행됩니다.

> 루트의 PC용 파이게임 버전과는 완전히 별개로 새로 만든 모바일 웹앱입니다.
> 기존 파일은 하나도 수정하지 않았습니다.

---

## 빠르게 실행

```bash
cd mobile
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000
```

폰에서 보려면 같은 Wi-Fi에서 `http://<PC IP>:8000`.
사파리 → 공유 → **홈 화면에 추가** 로 설치하면 standalone 앱으로 뜹니다.

## 파일 구성

| 파일 | 역할 |
| --- | --- |
| `index.html` | 앱 셸 (상·하단 정보 바, 판, 조작 버튼, 시트) |
| `styles.css` | 원목 장기판·팔각 기물·다크 우드 UI |
| `janggi-rules.js` | 한국 장기 규칙 엔진 (UI·AI 공용, 단일 구현) |
| `engine-fairy.js` | **기본 AI** — Fairy-Stockfish(WASM) 를 UCI 로 부리는 Web Worker |
| `vendor/` | Fairy-Stockfish WASM 배포본 (`stockfish.js`/`.wasm`/`.worker.js`, GPL-3.0) |
| `coi-serviceworker.js` | GitHub Pages 에서도 교차 출처 격리(COOP/COEP)를 켜는 부트스트랩 |
| `engine.js` | 폴백 AI 탐색 엔진 (WASM 을 못 쓰는 환경용 Web Worker) |
| `app.js` | 화면·상태·입력·효과음·저장, FEN/UCI 변환, 난이도 |
| `manifest.json`, `sw.js`, `icons/` | PWA 설치·오프라인·COOP/COEP 헤더 |

`janggi-rules.js`는 브라우저에서는 `window.Janggi`, 워커에서는 `importScripts`로 같은 파일을
쓰기 때문에 규칙 구현이 한 벌뿐입니다(불일치 없음).

## 구현한 규칙

- **판**: 9열 × 10행 교차점, 궁성(3×3) 대각선, 초(楚) 아래·한(漢) 위.
- **기물 이동**
  - 궁·사: 궁성 안 직선 1칸 + 중심을 지나는 대각선 1칸
  - 차: 직선 무제한 + 궁성 대각선(모서리↔중심↔반대 모서리)
  - 포: **정확히 한 기물을 넘어** 이동·포획, 포는 넘지도 잡지도 못함, 궁성 모서리에서는 중심
    기물(포 제외)을 넘어 반대 모서리로
  - 마: 1칸 직진 + 1칸 대각(직진 칸이 막히면 불가 = 멱)
  - 상: 1칸 직진 + 2칸 대각(경로 2칸 확인)
  - 졸·병: 앞·좌·우 1칸, 상대 궁성 안에서는 대각선 전진, 뒤로는 불가
- **금지수**: 자살수(둔 뒤 내 궁이 잡히는 수), 빅장(두 궁이 마주 보는 수)
- **종국**: 외통수(장군 + 합법수 없음), 막힘(합법수 없음), 같은 국면 3회 반복 → 무승부
- **한수 쉼(Pass)**: 장군 중에는 불가
- **점수**: 차13·포7·마5·상3·사3·졸2 (궁 제외) = 각 72점, 후공에게 덤 1.5점

## AI 엔진 — Fairy-Stockfish (WASM)

기본 엔진은 오픈소스 **Fairy-Stockfish**(`fairy-stockfish-nnue.wasm` 1.1.12, GPL-3.0)입니다.
WASM 빌드를 `vendor/`에 직접 넣어 같은 출처에서 불러오고, `engine-fairy.js` 워커가
UCI(`position fen …` / `go depth … movetime …` / `bestmove …`)로 대국합니다.

- **변형(variant)**: `janggi` — 9×10, 궁성 대각선, 포의 넘기 규칙, 한수 쉼, 빅장, 기물 점수 판정
- **좌표**: 앱 `Int8Array(90)` ↔ FEN(`rnba1abnr/…`, y = 10 − rank) · UCI(`e2e3`, 10행은 `a10a9`)
- **난이도**: `Skill Level`(0~20) + 탐색 깊이 + 시간을 묶어 5단계
- **교차 검증**: 엔진이 준 수를 `janggi-rules.js`의 합법수와 대조해, 어긋나면 다음 후보(MultiPV 4)를
  쓰고 그래도 없으면 내장 엔진으로 넘깁니다.
- **교차 출처 격리**: WASM 스레드가 `SharedArrayBuffer`를 요구하므로 `sw.js`가 모든 응답에
  `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`를 붙입니다.
  GitHub Pages처럼 헤더를 못 넣는 호스팅에서도 첫 방문 1회 새로고침 후 격리가 켜집니다.
- **폴백**: 서비스 워커/`SharedArrayBuffer`를 못 쓰는 환경(SW 차단·구형 브라우저)에서는
  기존 `engine.js`가 그대로 대국합니다. 설정 시트의 `AI 엔진` 줄에서 어느 쪽이 도는지 보입니다.

| 난이도 | Skill | 깊이 | 시간 | 폴백(engine.js) |
| --- | --- | --- | --- | --- |
| 입문 (≈15급) | 0 | 5 | 150ms | 2수 · 200ms |
| 초급 (≈10급) | 4 | 7 | 300ms | 3수 · 450ms |
| 중급 (≈5급) | 9 | 10 | 600ms | 4수 · 1000ms |
| 고수 (≈1급) | 15 | 14 | 1100ms | 최대 8수 · 2200ms |
| 최고수 (단급) | 20 | 24 | 1800ms | 최대 9수 · 3200ms |

NNUE 가중치(`janggi-*.nnue`, 약 10.7MB)는 넣지 않아 지금은 엔진 내장 고전 평가로 둡니다.
더 세게 쓰려면 `vendor/`에 넣고 `EvalFile`로 지정하면 됩니다.

## 편의 기능

- 포진 4종 선택(마상마상·상마마상·마상상마·상마상마) — 사용자·AI 각각
- 진영(초/한)·선공(나/AI) 선택, 상대 진영은 판이 180° 돌아가 표시
- 합법수 표시(빈 칸 점 / 잡을 수 있는 기물 붉은 링), 직전 수 하이라이트, 장군 시 궁 펄스
- 잡은 기물 칩 + 실시간 점수(덤 반영), 차례·생각 중 표시
- 새 대국 · 무르기(2수) · 한수 쉼 · 설정/기보 시트
- Web Audio 효과음(나무 착수음/포획음/장군 종소리) + 음소거
- 대국 자동 저장(localStorage) → 앱을 닫아도 이어서

## 확인한 것 (Playwright, 390×844)

- 규칙 단위 검증 22항목: 초기 합법수 31, 포-포 금지/넘기/2개 넘기 금지, 궁성 대각선(차·포·졸),
  마·상 멱, 자살수 금지, 빅장, 외통수, make/unmake 무결성 등
- AI 검증: 장군 회피, 공짜 차 포획, 난이도별 탐색 깊이·시간
- UI 검증: 기물 선택 → 합법수 표시 → 착수 → AI 응수 → 무르기 → 한수 쉼 → 새 대국 → 기보,
  뒤집힌 판 탭 좌표, 콘솔 오류 0건
- 소크: 60수 대국에서 AI 합법수 위반 0, 새로고침 복원, 무르기 반복 복귀, 고수 응답 2.3초

### Fairy-Stockfish 연동 검증

- 엔진 초기화: `uciok` → `setoption UCI_Variant=janggi` → `readyok`, `crossOriginIsolated = true`
- 규칙 교차 검증: 포진 4종 × 100국면(총 400)에서 `go perft 1` 결과와 `janggi-rules.js`의
  합법수를 비교 — 우리 규칙이 허용한 수가 엔진에 없는 경우 0건. 엔진에만 있는 수는
  빅장을 만드는 궁 이동(우리 앱은 금지)과 한수 쉼(`0000`/`e5e5`)뿐이었음
- 난이도 5단계 각각 실제 `bestmove` 응수, 초/한 진영·포진·선공 변경, 대국 중 난이도 변경,
  한수 쉼, 무르기(상대 생각 중 포함) 동작, 콘솔 오류 0건
- 폴백: 서비스 워커를 막아 `crossOriginIsolated = false`로 만든 상태에서 `engine.js`가 정상 대국

## 배포

```
https://blueteeth-swcho.github.io/Janggi/mobile/
```

이 주소가 열리려면 저장소가 **Public**이어야 하고, GitHub 저장소 Settings → Pages에서
브랜치 `main` / 폴더 `/ (root)`로 Pages를 켜야 합니다. (Private 저장소 + Free 플랜에서는
Pages가 열리지 않습니다.)

PWA 캐시는 `sw.js`의 `CACHE = 'janggi-mobile-v2'`로 관리합니다. 파일을 고칠 때 이 값을
올리면 이전 캐시가 정리됩니다.
