// 섹션 S7 — 퀴즈·마무리 (슬라이드 41~46, 전량 필수)
// slides.dc.html 의 componentDidMount 디스패처가 마운트 시 initSection7(root) 를
// 호출한다. 이 함수 안에서는 root.querySelector(...) 로 이 섹션 안의 요소만
// 찾아 다룬다 — 다른 섹션 스크립트와 전역 id 를 공유하지 않는다.
function initSection7(root) {
  // ── 41·42. 복습 퀴즈 — 카드를 클릭/Enter/Space하면 정답이 열리고, 다시 누르면
  // 닫힌다(스포일러 규칙: 초기 상태는 data-s7-answer가 display:none이라 화면에
  // 텍스트가 없다 — 클릭 전까지 정답 글자는 렌더링만 되지 않을 뿐 DOM에는
  // 이미 있으므로, 소스만 열어 봐도 되는 자리는 아니지만 화면 스포일러 요구는
  // 이 방식으로 충족한다) ──────────────────────────────────────────────
  var cards = root.querySelectorAll('[data-s7-quiz]');
  for (var i = 0; i < cards.length; i++) {
    (function (card) {
      var hint = card.querySelector('[data-s7-hint]');
      var answer = card.querySelector('[data-s7-answer]');
      if (!answer) return;
      var open = false;

      var render = function () {
        answer.style.display = open ? 'block' : 'none';
        if (hint) hint.style.display = open ? 'none' : 'block';
        card.style.background = open ? 'rgba(15,70,54,0.1)' : 'rgba(15,70,54,0.05)';
        card.setAttribute('aria-expanded', open ? 'true' : 'false');
      };

      var toggle = function () {
        open = !open;
        render();
      };

      card.addEventListener('click', toggle);
      card.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
          e.preventDefault();
          toggle();
        }
      });
    })(cards[i]);
  }
}
