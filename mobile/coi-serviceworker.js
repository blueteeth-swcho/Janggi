/*!
 * coi-serviceworker.js — GitHub Pages 에서도 교차 출처 격리(COOP/COEP)를 켠다.
 *
 * 서버 응답 헤더를 고칠 수 없는 호스팅(GitHub Pages)에서는 서비스 워커가
 * 응답에 다음 헤더를 붙여 crossOriginIsolated 를 만든다.
 *   Cross-Origin-Opener-Policy: same-origin
 *   Cross-Origin-Embedder-Policy: require-corp   (Safari 는 credentialless 미지원)
 * SharedArrayBuffer(WebAssembly 스레드)는 이 상태에서만 쓸 수 있다.
 *
 * 첫 방문에는 워커가 제어권을 잡은 뒤 한 번 새로고침한다(세션당 1회 제한).
 * 새로고침 후에도 격리가 켜지지 않는 브라우저에서는 앱이 내장 엔진으로 동작한다.
 */
(function () {
  'use strict';

  if (!('serviceWorker' in navigator)) return;

  var FLAG = 'janggi.coiReloaded';
  var reloaded = false;
  try { reloaded = sessionStorage.getItem(FLAG) === '1'; } catch (e) {}

  var registered = false;

  function alreadyIsolated() {
    return !!(self.crossOriginIsolated);
  }

  function reloadOnce() {
    if (alreadyIsolated()) return;
    if (reloaded) return;
    reloaded = true;
    try { sessionStorage.setItem(FLAG, '1'); } catch (e) {}
    try { location.reload(); } catch (e) {}
  }

  function register() {
    if (registered) return;
    registered = true;
    navigator.serviceWorker.register('sw.js', { scope: './' }).then(function (reg) {
      if (!reg) return;
      if (navigator.serviceWorker.controller) {
        reloadOnce();
        return;
      }
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        reloadOnce();
      });
      if (reg.active) setTimeout(reloadOnce, 600);
    }).catch(function () { /* 서비스 워커 불가 → 내장 엔진으로 동작 */ });
  }

  register();

  // 새로고침 없이도 격리가 이미 켜져 있으면 아무 것도 하지 않는다.
  if (alreadyIsolated() && reloaded) {
    try { sessionStorage.removeItem(FLAG); } catch (e) {}
  }
})();
