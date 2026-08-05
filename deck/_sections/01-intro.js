// 섹션 S1 — 도입 (슬라이드 1~5 + 선택 02-a·02-b·02-c·03-a·03-b·03-c·04-a)
// slides.dc.html 의 componentDidMount 디스패처가 마운트 시 initSection1(root) 를
// 호출한다. 이 함수 안에서는 root.querySelector(...) 로 이 섹션 안의 요소만
// 찾아 다룬다 — 다른 섹션 스크립트와 전역 id 를 공유하지 않는다.
//
// 참고(조립 시 확인됨): componentDidMount 의 디스패치 루프는 x-import(deck-stage)가
// 비동기로 로드되어 실제 슬라이드 마크업이 #dc-root 에 붙기 "전에" 먼저 실행될 수
// 있다 — 그 순간엔 root.querySelector 가 아직 아무것도 못 찾는다. 그래서 카드
// 요소를 즉시 못 찾으면 MutationObserver 로 등장을 기다렸다가 한 번만 연결한다.
function initSection1(root) {
  var setupTechCards = function (grid) {
    var cards = grid.querySelectorAll('[data-s1-card]');
    var lightbox = grid.querySelector('[data-s1-lightbox]');
    var lbImg = grid.querySelector('[data-s1-lightbox-img]');
    var lbCaption = grid.querySelector('[data-s1-lightbox-caption]');
    var lbClose = grid.querySelector('[data-s1-lightbox-close]');
    if (!lightbox) return;

    var openCard = function (card) {
      var src = card.getAttribute('data-s1-img');
      var caption = card.getAttribute('data-s1-caption') || '';
      if (lbImg && src) lbImg.setAttribute('src', src);
      if (lbCaption) lbCaption.textContent = caption;
      lightbox.style.display = 'flex';
    };

    var closeLightbox = function () {
      lightbox.style.display = 'none';
    };

    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        card.addEventListener('click', function () {
          openCard(card);
        });
        card.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
            e.preventDefault();
            openCard(card);
          }
        });
      })(cards[i]);
    }

    if (lbClose) {
      lbClose.addEventListener('click', function (e) {
        e.stopPropagation();
        closeLightbox();
      });
    }

    lightbox.addEventListener('click', function (e) {
      if (e.target === lightbox) closeLightbox();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && lightbox.style.display === 'flex') {
        closeLightbox();
      }
    });
  };

  // ── 03. 4가지 기술 카드 — 클릭하면 실제 앱 STEP 화면 스크린샷이 열린다 ──
  var immediateGrid = root.querySelector('[data-s1-section="techcards"]');
  if (immediateGrid) {
    setupTechCards(immediateGrid);
    return;
  }

  // 아직 안 붙었으면 등장을 기다린다(한 번만 연결, 최대 15초).
  var target = root && root.nodeType === 1 ? root : document.body;
  var settled = false;
  var observer = new MutationObserver(function () {
    if (settled) return;
    var grid = root.querySelector
      ? root.querySelector('[data-s1-section="techcards"]')
      : document.querySelector('[data-s1-section="techcards"]');
    if (grid) {
      settled = true;
      observer.disconnect();
      setupTechCards(grid);
    }
  });
  observer.observe(target, { childList: true, subtree: true });
  setTimeout(function () {
    if (!settled) observer.disconnect();
  }, 15000);
}
