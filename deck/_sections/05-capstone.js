// 섹션 S5 — 캡스톤 (슬라이드 28~34)
// slides.dc.html 의 componentDidMount 디스패처가 마운트 시 initSection5(root) 를
// 호출한다. 이 함수 안에서는 root.querySelector(...) 로 이 섹션 안의 요소만
// 찾아 다룬다 — 다른 섹션 스크립트와 전역 id 를 공유하지 않는다.
function initSection5(root) {
  // ── 28. "4개를 다 켜면" — STEP 1~4 배지 순차 점등 ──────────────────────
  // data-deck-active 는 호스트(deck-stage)가 현재 슬라이드의 <section>에만 붙인다.
  // MutationObserver로 그 속성 변화를 지켜보다가, 이 섹션이 활성화될 때마다
  // (재방문 포함) 배지 4개를 순서대로 밝힌다.
  var badgeWrap = root.querySelector('[data-s5-badges]');
  if (badgeWrap) {
    var badgeSlide = badgeWrap.closest('section');
    var badges = badgeWrap.querySelectorAll('[data-badge]');
    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var lightBadge = function (el) {
      var status = el.querySelector('[data-status]');
      el.style.opacity = '1';
      el.style.transform = 'translateY(0) scale(1)';
      el.style.borderColor = '#0F4636';
      el.style.boxShadow = '0 14px 30px rgba(15,70,54,0.22)';
      if (status) {
        status.textContent = '연결됨';
        status.style.background = '#0F4636';
        status.style.color = '#FAFAF7';
      }
    };

    var resetBadge = function (el) {
      var status = el.querySelector('[data-status]');
      el.style.transition = 'none';
      el.style.opacity = '0';
      el.style.transform = 'translateY(14px) scale(0.96)';
      el.style.borderColor = '#DCE6DE';
      el.style.boxShadow = '0 10px 24px rgba(15,70,54,0.14)';
      if (status) {
        status.textContent = '미연결';
        status.style.background = 'rgba(15,70,54,0.10)';
        status.style.color = 'rgba(15,70,54,0.62)';
      }
      // eslint-disable-next-line no-unused-expressions
      el.offsetHeight; // reflow — force the reset to apply before re-enabling transitions
      el.style.transition = 'opacity .42s cubic-bezier(.2,.8,.2,1), transform .42s cubic-bezier(.2,.8,.2,1), border-color .3s, box-shadow .3s';
    };

    var timers = [];
    var playSequence = function () {
      for (var t = 0; t < timers.length; t++) window.clearTimeout(timers[t]);
      timers = [];

      for (var i = 0; i < badges.length; i++) resetBadge(badges[i]);

      if (reduceMotion) {
        for (var j = 0; j < badges.length; j++) lightBadge(badges[j]);
        return;
      }

      for (var k = 0; k < badges.length; k++) {
        (function (el, delay) {
          timers.push(window.setTimeout(function () { lightBadge(el); }, delay));
        })(badges[k], 260 + k * 420);
      }
    };

    if (badgeSlide) {
      if (badgeSlide.hasAttribute('data-deck-active')) playSequence();
      var mo = new MutationObserver(function (mutations) {
        for (var m = 0; m < mutations.length; m++) {
          if (mutations[m].attributeName === 'data-deck-active' && badgeSlide.hasAttribute('data-deck-active')) {
            playSequence();
            break;
          }
        }
      });
      mo.observe(badgeSlide, { attributes: true, attributeFilter: ['data-deck-active'] });
    } else {
      // closest('section') 실패 시(마운트 순서 문제 등)에도 배지는 항상 보이게 한다
      for (var n = 0; n < badges.length; n++) lightBadge(badges[n]);
    }
  }
}
