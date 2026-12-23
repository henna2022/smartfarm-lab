// 섹션 S3 — STEP 2 AI 비전 학습 (슬라이드 11~19 + 선택 12-a·13-a·13-b·16-a·17-a)
// slides.dc.html 의 componentDidMount 디스패처가 마운트 시 initSection3(root) 를
// 호출한다. 이 함수 안에서는 root.querySelector(...) 로 이 섹션 안의 요소만
// 찾아 다룬다 — 다른 섹션 스크립트와 전역 id 를 공유하지 않는다.
function initSection3(root) {
  // ── 16-a. loss·accuracy 미니 데모 — 프리셋 3개 ─────────────────────────
  // 개념을 보여주는 예시 곡선이며 실제 학습 로그가 아니다(노트에도 명시).
  // x=40..500(15 epoch), y=20..190, y = 20 + (1-value)*170.
  var CURVES = {
    normal: {
      loss: 'M 40.0,33.6 L 72.9,57.4 L 105.7,79.5 L 138.6,98.2 L 171.4,113.5 L 204.3,125.4 L 237.1,135.6 L 270.0,144.1 L 302.9,150.9 L 335.7,156.0 L 368.6,159.4 L 401.4,162.8 L 434.3,164.5 L 467.1,166.2 L 500.0,167.9',
      acc: 'M 40.0,118.6 L 72.9,96.5 L 105.7,81.2 L 138.6,71.0 L 171.4,62.5 L 204.3,55.7 L 237.1,50.6 L 270.0,45.5 L 302.9,42.1 L 335.7,40.4 L 368.6,38.7 L 401.4,37.0 L 434.3,35.3 L 467.1,35.3 L 500.0,33.6',
      caption: '정상 — loss는 매끄럽게 내려가고 accuracy는 매끄럽게 올라간다. 뒤로 갈수록 오르는 폭이 줄어드는 것(수확체감)도 정상이다.',
      note: '검증 점수가 안정적으로 올라간다 — 데이터 양·정답표 품질·학습 보폭이 모두 적절한 경우.'
    },
    fewdata: {
      loss: 'M 40.0,28.5 L 72.9,40.4 L 105.7,50.6 L 138.6,55.7 L 171.4,48.9 L 204.3,62.5 L 237.1,54.0 L 270.0,64.2 L 302.9,57.4 L 335.7,65.9 L 368.6,60.8 L 401.4,67.6 L 434.3,62.5 L 467.1,69.3 L 500.0,64.2',
      acc: 'M 40.0,122.0 L 72.9,108.4 L 105.7,99.9 L 138.6,105.0 L 171.4,91.4 L 204.3,96.5 L 237.1,88.0 L 270.0,93.1 L 302.9,86.3 L 335.7,91.4 L 368.6,84.6 L 401.4,89.7 L 434.3,82.9 L 467.1,88.0 L 500.0,83.8',
      caption: '데이터 부족 — 클래스당 4장만 남기면 곡선이 들쭉날쭉하고, 도달하는 정확도도 낮다(실측 예시: 75% → 62.5%).',
      note: '시험이 8장뿐이라 한 장 맞고 틀릴 때마다 12.5%p씩 흔들린다 — 표본이 작으면 점수는 거칠어진다.'
    },
    lr: {
      loss: 'M 40.0,28.5 L 72.9,37.0 L 105.7,38.7 L 138.6,37.0 L 171.4,40.4 L 204.3,37.0 L 237.1,38.7 L 270.0,37.0 L 302.9,40.4 L 335.7,38.7 L 368.6,37.0 L 401.4,38.7 L 434.3,37.0 L 467.1,38.7 L 500.0,37.0',
      acc: 'M 40.0,130.5 L 72.9,108.4 L 105.7,105.0 L 138.6,106.7 L 171.4,103.3 L 204.3,105.0 L 237.1,106.7 L 270.0,103.3 L 302.9,105.0 L 335.7,106.7 L 368.6,103.3 L 401.4,105.0 L 434.3,106.7 L 467.1,103.3 L 500.0,105.0',
      caption: '학습률 과대: learning_rate를 0.1로 올리면 loss가 큰 값에서 더 안 내려가고, 검증 점수는 50%에 붙어 버린다.',
      note: '고장이 아니라 한 번에 배우는 보폭이 너무 커서 골짜기를 계속 건너뛰는 것 — 두 번째 epoch부터 이미 평평해진다.'
    }
  };

  var setupDemoCurve = function (curveWrap) {
    var lossPath = curveWrap.querySelector('[data-s3-line="loss"]');
    var accPath = curveWrap.querySelector('[data-s3-line="acc"]');
    var captionEl = curveWrap.querySelector('[data-s3-caption]');
    var noteEl = curveWrap.querySelector('[data-s3-caption-note]');
    var presetBtns = curveWrap.querySelectorAll('[data-s3-preset]');

    var applyPreset = function (key) {
      var preset = CURVES[key];
      if (!preset) return;
      if (lossPath) lossPath.setAttribute('d', preset.loss);
      if (accPath) accPath.setAttribute('d', preset.acc);
      if (captionEl) captionEl.textContent = preset.caption;
      if (noteEl) noteEl.textContent = preset.note;
      for (var i = 0; i < presetBtns.length; i++) {
        var b = presetBtns[i];
        var active = b.getAttribute('data-s3-preset') === key;
        b.style.background = active ? '#0F4636' : 'rgba(15,70,54,0.06)';
        b.style.color = active ? '#FAFAF7' : '#0F4636';
        b.style.boxShadow = active ? '0 6px 16px rgba(15,70,54,0.28)' : 'none';
      }
    };

    for (var i = 0; i < presetBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          applyPreset(btn.getAttribute('data-s3-preset'));
        });
      })(presetBtns[i]);
    }

    applyPreset('normal');
  };

  // ── 13-a. 엣지 → 질감 → 패턴 3단 추출 도해 ──────────────────────────────
  var setupStageDemo = function (stageWrap) {
    var stageBtns = stageWrap.querySelectorAll('[data-s3-stage]');
    var stageFx = stageWrap.querySelectorAll('[data-s3-stagefx]');
    var stageDescs = stageWrap.querySelectorAll('[data-s3-stagedesc]');

    var openStage = function (key) {
      for (var i = 0; i < stageBtns.length; i++) {
        var b = stageBtns[i];
        var active = b.getAttribute('data-s3-stage') === key;
        b.style.background = active ? 'rgba(15,70,54,0.10)' : 'transparent';
        b.style.boxShadow = active ? 'inset 3px 0 0 #0F4636' : 'inset 3px 0 0 transparent';
      }
      for (var j = 0; j < stageFx.length; j++) {
        var fx = stageFx[j];
        fx.style.opacity = fx.getAttribute('data-s3-stagefx') === key ? '1' : '0';
      }
      for (var k = 0; k < stageDescs.length; k++) {
        var d = stageDescs[k];
        var show = d.getAttribute('data-s3-stagedesc') === key;
        d.style.display = show ? 'block' : 'none';
      }
    };

    for (var s = 0; s < stageBtns.length; s++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          openStage(btn.getAttribute('data-s3-stage'));
        });
      })(stageBtns[s]);
    }

    openStage('1');
  };

  // ── 17-a. 신뢰도 임계값 슬라이더 데모 ────────────────────────────────────
  var setupThreshold = function (thWrap) {
    var slider = thWrap.querySelector('[data-s3-threshold]');
    var readout = thWrap.querySelector('[data-s3-threshold-readout]');
    var samples = thWrap.querySelectorAll('[data-s3-sample]');
    var summary = thWrap.querySelector('[data-s3-summary]');

    var applyThreshold = function (value) {
      var judged = 0;
      for (var i = 0; i < samples.length; i++) {
        var row = samples[i];
        var conf = parseInt(row.getAttribute('data-confidence'), 10);
        var pill = row.querySelector('[data-s3-status]');
        var pass = conf >= value;
        if (pass) judged++;
        if (pill) {
          pill.textContent = pass ? '판정 완료' : '판단보류';
          pill.style.background = pass ? 'rgba(15,70,54,0.10)' : 'rgba(168,58,58,0.10)';
          pill.style.color = pass ? '#0F4636' : '#A83A3A';
        }
      }
      if (readout) readout.textContent = value + '%';
      if (summary) {
        summary.textContent = '기준 ' + value + '% — 판정 ' + judged + '장 · 판단보류 ' + (samples.length - judged) + '장';
      }
    };

    if (slider) {
      slider.addEventListener('input', function () {
        // value 프로퍼티만 바뀌면 value 속성은 초기값(75)에 머물러 있다가,
        // 다른 재조립(썸네일 재클론 등)이 outerHTML을 다시 읽을 때 손잡이가
        // 75%로 되돌아가 보이는 원인이 된다 — 속성도 함께 갱신해 둔다.
        slider.setAttribute('value', slider.value);
        applyThreshold(parseInt(slider.value, 10));
      });
      applyThreshold(parseInt(slider.value, 10) || 75);
    }
  };

  // ── 조립 시점 마운트 순서 문제 대응 ──────────────────────────────────────
  // x-import(deck-stage)가 비동기로 로드되어 실제 슬라이드 마크업이 root에
  // 붙기 "전에" 이 함수가 먼저 실행될 수 있다(01-intro.js에서 이미 확인된
  // 문제, 여기 세 위젯도 동일하게 겪는다). 즉시 찾지 못하면 MutationObserver로
  // 등장을 기다렸다가 찾는 대로 연결한다(위젯별로 한 번만, 최대 15초).
  var curveWrap = root.querySelector('[data-s3-democurve]');
  if (curveWrap) setupDemoCurve(curveWrap);

  var stageWrap = root.querySelector('[data-s3-stagewrap]');
  if (stageWrap) setupStageDemo(stageWrap);

  var thWrap = root.querySelector('[data-s3-thwrap]');
  if (thWrap) setupThreshold(thWrap);

  if (!curveWrap || !stageWrap || !thWrap) {
    var target = root && root.nodeType === 1 ? root : document.body;
    var settled = false;
    var observer = new MutationObserver(function () {
      if (settled) return;
      if (!curveWrap) {
        curveWrap = root.querySelector('[data-s3-democurve]');
        if (curveWrap) setupDemoCurve(curveWrap);
      }
      if (!stageWrap) {
        stageWrap = root.querySelector('[data-s3-stagewrap]');
        if (stageWrap) setupStageDemo(stageWrap);
      }
      if (!thWrap) {
        thWrap = root.querySelector('[data-s3-thwrap]');
        if (thWrap) setupThreshold(thWrap);
      }
      if (curveWrap && stageWrap && thWrap) {
        settled = true;
        observer.disconnect();
      }
    });
    observer.observe(target, { childList: true, subtree: true });
    setTimeout(function () {
      if (!settled) observer.disconnect();
    }, 15000);
  }
}
