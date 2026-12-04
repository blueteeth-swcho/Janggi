# vendor/ — Fairy-Stockfish (WASM)

장기 AI 엔진입니다. 직접 작성한 코드가 아니라 아래 오픈소스 배포본을 그대로 넣었습니다.

| 파일 | 설명 |
| --- | --- |
| `stockfish.js` | Emscripten 로더 (MODULARIZE, `Stockfish()` 함수 제공) |
| `stockfish.wasm` | 엔진 본체 (WASM + SIMD, pthread) |
| `stockfish.worker.js` | pthread 워커 글루 |
| `LICENSE-GPL-3.0.txt` | 라이선스 전문 |
| `AUTHORS.txt` | 원저작자 목록 |

## 출처

- 패키지: `fairy-stockfish-nnue.wasm` **1.1.12** (npm, 2026-08-26 공개)
- 저장소: https://github.com/fairy-stockfish/fairy-stockfish.wasm
- 엔진: Fairy-Stockfish (Fabian Fichter / ianfab), https://github.com/fairy-stockfish/Fairy-Stockfish
- 빌드 커밋: `b2e693ef` (엔진 기동 시 `id name` 에 표시됨)

## SHA-256

```
9080a62e3133e50da0c47b88b186d9c29ed37cc5129401bdeed8bffb5b9a4ca9  stockfish.js
7cea742b8ca1a324fbc500f89112f168134cf68eb49475df23be6c42336255c6  stockfish.wasm
067be484ac62f728b0dad28496997e5862f3c61f9091f59bb35d9d1b1ed14573  stockfish.worker.js
```

## 사용 방식

`engine-fairy.js`(Web Worker)가 `vendor/stockfish.js` 를 `importScripts` 로 읽고
`Stockfish({ locateFile, mainScriptUrlOrBlob })` 로 초기화한 뒤 UCI 로 대국합니다.

- 변형(variant): `janggi` — 한국 장기 정식 규칙(9×10, 궁성 대각선, 포의 넘기 규칙,
  한수 쉼, 빅장, 기물 점수 판정)
- WASM 스레드는 `SharedArrayBuffer` 를 요구하므로 페이지가 **cross-origin isolated**
  여야 합니다. `sw.js` 가 응답에 `Cross-Origin-Opener-Policy: same-origin`,
  `Cross-Origin-Embedder-Policy: require-corp` 를 붙여 GitHub Pages 에서도 켭니다.
- NNUE 가중치(.nnue)는 넣지 않았습니다(장기용 네트워크가 약 10.7MB). 지금은 엔진에
  내장된 고전 평가(classical evaluation)로 동작합니다. 더 강하게 쓰려면
  `janggi-*.nnue` 를 받아 `EvalFile` 로 지정하면 됩니다.

## 라이선스

Fairy-Stockfish 는 **GPL-3.0** 입니다. 이 폴더의 파일을 그대로 배포하는 것은
문제가 없지만, 이 앱을 GPL 과 양립하지 않는 조건으로 배포하려면 엔진을 빼거나
라이선스를 맞춰야 합니다. 자세한 내용은 `LICENSE-GPL-3.0.txt` 참고.
