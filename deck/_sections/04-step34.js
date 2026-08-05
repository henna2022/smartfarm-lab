// 섹션 S4 — STEP 3·4 IoT 센서·카메라 연결 (슬라이드 20~27, 전량 필수)
// slides.dc.html 의 componentDidMount 디스패처가 마운트 시 initSection4(root) 를
// 호출한다. 이 함수 안에서는 root.querySelector(...) 로 이 섹션 안의 요소만
// 찾아 다룬다 — 다른 섹션 스크립트와 전역 id 를 공유하지 않는다.
function initSection4(root) {
  // ── 판서 패널(22·23·24·27) — 클릭할 때마다 다음 줄을 강조 ──────────────────
  // 시작 상태는 "강조 없음"이고, 클릭마다 1번째 → 2번째 → … → 마지막 줄 →
  // (다시) 강조 없음 순으로 돈다. 패널 안 어디를 클릭해도 같은 동작.
  var HILITE_BG = 'rgba(78, 202, 160, 0.16)';
  var HILITE_SHADOW = 'inset 4px 0 0 0 #4ECAA0';

  var panels = root.querySelectorAll('[data-s4-panel]');
  for (var p = 0; p < panels.length; p++) {
    (function (panel) {
      var lines = panel.querySelectorAll('[data-s4-line]');
      if (!lines.length) return;
      var current = -1;

      var render = function () {
        for (var i = 0; i < lines.length; i++) {
          var on = i === current;
          lines[i].style.backgroundColor = on ? HILITE_BG : 'transparent';
          lines[i].style.boxShadow = on ? HILITE_SHADOW : 'none';
          lines[i].style.transition = 'background-color .2s ease, box-shadow .2s ease';
        }
      };

      var advance = function () {
        current += 1;
        if (current >= lines.length) current = -1;
        render();
      };

      panel.setAttribute('tabindex', '0');
      panel.setAttribute('role', 'group');
      panel.setAttribute('aria-label', '클릭하면 코드 줄을 한 줄씩 강조합니다');
      panel.addEventListener('click', advance);
      panel.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          advance();
        }
      });

      render();
    })(panels[p]);
  }
}
