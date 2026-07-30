import { test, expect, type Page } from "@playwright/test";
import { openVirtualSensorLab, lockRoom, ROOM } from "./helpers";

// ━━━ 수업 전 배포 회귀 스모크 테스트 ━━━
//   ▸ 전 STEP(허브·1~4·캡스톤·퀴즈·초기화)의 핵심 흐름을 UI + localStorage 양쪽으로 검증.
//   ▸ Playwright는 테스트마다 새 브라우저 컨텍스트를 쓰므로 localStorage는 항상 빈 상태에서 시작.
//   ▸ 방 번호는 진입 화면에서 잠기므로, 진입 흐름 자체를 검증하는 테스트(1·1b) 외에는
//     lockRoom()으로 잠금을 미리 심고 시작한다.
//   ▸ 실제 KMA(기상청) 네트워크 호출은 하지 않는다 — STEP 1은 키 검증·잠금 해제까지만.
const STATE_KEY = `dg_sim_state:${ROOM}`;
const KMA_KEY = `dg_kma_key:${ROOM}`;

// STEP 2 실제 학습 모델의 진단 라벨 (2클래스 + 판단보류)
const DIAG_LABELS = ["건강한 잎", "병해 의심", "판단보류"];
// STEP 4 체험 모드 폴백의 장면 목록
const CAMERA_NOTES = ["딸기 잎 감지", "딸기 꽃 감지", "열매 감지", "포기 전체"];
const HOLD_THRESHOLD = 75;

/* eslint-disable @typescript-eslint/no-explicit-any */
async function readState(page: Page): Promise<any> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, STATE_KEY);
}

/** 4 STEP 완료 + 각 테이블 1행씩 채운 시드 상태 (캡스톤·초기화 테스트용) */
function seededState() {
  const now = new Date().toISOString();
  return {
    stations: {
      weather: { active: true, payload: { region: "서울", temp: 25, sky: "맑음" } },
      yolo: { active: true, payload: { accuracy: 92, images: 100 } },
      sensor: { active: true, payload: { device_id: "esp32-01" } },
      camera: { active: true, payload: { url: "https://cam.smartfarm.app/live" } },
    },
    weather_cache: [{ id: 1, created_at: now, region: "서울", temp: 25, sky: "맑음" }],
    diagnoses: [{ id: 2, created_at: now, crop: "딸기", label: "건강한 잎", confidence: 88 }],
    sensor_readings: [
      { id: 3, created_at: now, device_id: "esp32-01", temp: 24, hum: 60, soil: 55 },
    ],
    camera_frames: [{ id: 4, created_at: now, file: "frame_0001.jpg", note: "딸기 잎 감지" }],
    yolo_runs: [{ epoch: 15, accuracy: 92 }],
    yolo_tests: [],
    camera_summary: "",
    automation_rules: [],
    quiz: null,
  };
}

test.describe("스마트팜 실습실 회귀 스모크", () => {
  // ━━━ 초기화 API 안전망 ━━━
  //   이 스위트는 /api/reset 을 검증하지 않는다(교사 전용 화면·PIN 필요). 그런데
  //   한 번이라도 실수로 맞는 PIN 과 함께 호출되면 반 전체의 측정값과 리더보드가
  //   지워진다 — e2e 가 낼 수 있는 사고 중 제일 크다. 값이 싸므로 아예 막아 둔다.
  //   (초기화 패널을 실제로 검증하는 테스트를 나중에 추가한다면, 그 테스트 안에서
  //    page.route 를 다시 걸면 된다 — 나중에 등록한 라우트가 이긴다.)
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/reset", (route) => route.abort());
  });

  test("1. 진입 — 첫 방문은 방 선택 화면, 번호를 누르면 잠기고 허브로", async ({
    page,
  }) => {
    await page.goto("/control");

    // 첫 방문(잠금 없음): 전용 진입 화면 + 방 버튼 1~15
    await expect(
      page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^([1-9]|1[0-5])번 방$/ })
    ).toHaveCount(15);

    // 배정받은 번호를 누르면 곧바로 허브
    await page.getByRole("button", { name: "3번 방", exact: true }).click();
    await expect(page.getByText("0 / 4")).toBeVisible();
    // 방은 고정 배지로 표시 (변경 버튼 없음)
    await expect(page.getByText("3번 방 · 보드 esp32-03").first()).toBeVisible();
    // 상단 버튼/링크
    await expect(page.getByRole("link", { name: "마무리 퀴즈" })).toBeVisible();
    await expect(page.getByRole("button", { name: "선생님 확인" })).toBeVisible();
    await expect(page.getByRole("link", { name: "내 앱" })).toBeVisible();

    // localStorage에 잠금 저장 + 새로고침해도 진입 화면 없이 허브 유지
    expect(await page.evaluate(() => localStorage.getItem("dg_sim_room"))).toBe("3");
    await page.reload();
    await expect(page.getByText("0 / 4")).toBeVisible();
    await expect(
      page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")
    ).toHaveCount(0);
  });

  test("1b. 선생님용 — ?room=N이 잠긴 방을 덮어쓴다 (1회용, 재배정을 되돌리지 않음)", async ({
    page,
  }) => {
    // 이미 2번 방으로 잠긴 PC에 ?room=5 로 진입 → 5번 방으로 재배정
    //   (lockRoom의 addInitScript는 로드마다 다시 심어 이후 재배정 검증을 덮어쓰므로,
    //    여기서는 1회성으로 저장해 실제 PC와 같은 상태를 만든다)
    await page.goto("/control");
    await page.evaluate(() => localStorage.setItem("dg_sim_room", "2"));
    await page.goto("/control?room=5");
    await expect(page.getByText("0 / 4")).toBeVisible();
    await expect(page.getByText("5번 방 · 보드 esp32-05").first()).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("dg_sim_room"))).toBe("5");

    // ?room 덮어쓰기는 1회용 — 소비 후 주소에서 사라진다 (새로고침이 재배정을 안 되돌림)
    await expect(page).not.toHaveURL(/room=/);

    // "방 배정 다시 하기" → 진입 화면에서 3번 방 선택 → 새로고침해도 3번 유지
    page.on("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "방 배정 다시 하기 (선생님용)" }).click();
    await expect(
      page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")
    ).toBeVisible();
    await page.getByRole("button", { name: "3번 방", exact: true }).click();
    await expect(page.getByText("3번 방 · 보드 esp32-03").first()).toBeVisible();
    await page.reload();
    await expect(page.getByText("3번 방 · 보드 esp32-03").first()).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("dg_sim_room"))).toBe("3");
  });

  test("2. STEP 1 — 미배정 리다이렉트, 위저드 3단계(발급 절차→키 입력 게이트→실황), 짧은 키 거부", async ({
    page,
  }) => {
    // 방이 잠기지 않은 채 STEP에 직접 들어가면 진입 화면으로 돌려보낸다
    await page.goto("/control/weather");
    await expect(
      page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")
    ).toBeVisible();

    // 방 잠금 후 재진입
    await lockRoom(page);
    await page.goto("/control/weather");

    const nextBtn = page.getByRole("button", { name: "다음 ›" });
    const prevBtn = page.getByRole("button", { name: "‹ 이전" });

    // 위저드 1단계 — 발급 절차 안내 (항상 통과 가능, 첫 단계라 이전은 잠김)
    await expect(page.getByRole("heading", { name: "인증키 발급 받기" })).toBeVisible();
    await expect(prevBtn).toBeDisabled();
    await expect(page.getByText("인증키 발급 방법 (2분)")).toBeVisible();
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();

    // 위저드 2단계 — VSCode풍 편집기: 키 저장 전에는 다음 버튼이 잠긴다
    await expect(
      page.getByRole("heading", { name: "인증키 넣고 실행하기" })
    ).toBeVisible();
    await expect(page.getByText("weather.js")).toBeVisible();
    await expect(nextBtn).toBeDisabled();
    const input = page.getByLabel("기상청 인증키");
    const runBtn = page.getByRole("button", { name: "실행" });

    // 15자 이하 키 → 거부 (같은 안내 문구)
    await input.fill("a".repeat(15));
    await runBtn.click();
    await expect(page.getByText("인증키가 너무 짧아요")).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), KMA_KEY)).toBeNull();

    // 16자 이상 키 → 실행(약 1초 "인증키 확인 중…" 연출) 후 게이트 해제
    const validKey = "TESTKEY1234567890ABCDEF";
    await input.fill(validKey);
    await runBtn.click();
    await expect(page.getByText("저장된 인증키")).toBeVisible();
    // 방별 localStorage에 키 저장 확인
    expect(await page.evaluate((k) => localStorage.getItem(k), KMA_KEY)).toBe(validKey);
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();

    // 위저드 3단계 — 실황: 켜짐 배지 + 실제 호출 버튼 활성 (클릭 안 함 — 실제 KMA 호출 금지)
    await expect(
      page.getByRole("heading", { name: "진짜 날씨 받아오기" })
    ).toBeVisible();
    await expect(page.getByText("켜짐")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "내 위치 날씨 가져오기" })
    ).toBeEnabled();

    // 새로고침해도 하던 단계(실황)에서 이어진다
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "진짜 날씨 받아오기" })
    ).toBeVisible();
  });

  test("3. STEP 2 — 위저드 8단계 순회·진짜 전이학습·홀드아웃 평가·리더보드 upsert·품질 실험·판단보류 실험·진단", async ({
    page,
  }) => {
    // 실제 tfjs 학습(임베딩 추출 포함)이 도는 테스트 — CPU 백엔드 폴백까지 감안해 여유 있게
    test.setTimeout(300_000);
    await lockRoom(page);
    // 리더보드 쓰기는 서버(/api/score)를 거친다 — 라우트 목으로 결정적으로 검증하고,
    // 실측 점수가 라이브 리더보드에 올라가는 것도 막는다(서버가 아예 돌지 않는다).
    const rsPosts: Record<string, unknown>[] = [];
    await page.route("**/api/score", (route) => {
      rsPosts.push(route.request().postDataJSON() as Record<string, unknown>);
      return route.fulfill({ json: { posted: true } }); // 기존 기록 없음 → 새 기록
    });
    await page.goto("/control/yolo");

    // 셀프호스팅 MobileNet 특징 추출기 로드 완료
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({
      timeout: 90_000,
    });

    // 위저드 1단계(견본 데이터) — 샘플을 모으기 전에는 다음 버튼이 잠겨 있다
    const nextBtn = page.getByRole("button", { name: "다음 ›" });
    const prevBtn = page.getByRole("button", { name: "‹ 이전" });
    await expect(
      page.getByRole("heading", { name: "견본 데이터 불러오기" })
    ).toBeVisible();
    await expect(nextBtn).toBeDisabled();
    await expect(prevBtn).toBeDisabled(); // 첫 단계에서는 이전도 잠김

    // 클래스별 견본 로드 (이미지 → 임베딩 추출까지 실제 수행)
    await page.getByRole("button", { name: "건강한 잎 견본 불러오기" }).click();
    await expect(page.getByText("16장", { exact: true })).toHaveCount(1, {
      timeout: 120_000,
    });
    await page.getByRole("button", { name: "병해 잎 견본 불러오기" }).click();
    await expect(page.getByText("16장", { exact: true })).toHaveCount(2, {
      timeout: 120_000,
    });

    // 샘플이 채워지면 다음 버튼이 열린다 → 2단계(웹캠 추가, 선택)는 건너뛴다
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();
    await expect(
      page.getByRole("heading", { name: "웹캠으로 내 데이터 추가" })
    ).toBeVisible();
    await nextBtn.click();

    // 위저드 3단계(시험 문제 고르기) — 기본 자동 선택이라 다음 버튼이 바로 열린다
    await expect(
      page.getByRole("heading", { name: "시험 문제 고르기" })
    ).toBeVisible();
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();

    // 위저드 4단계(학습) — F3: epoch·learningRate 코드 셀이 빈칸(___) 게이트로 뜬다
    await expect(page.getByRole("heading", { name: "학습", exact: true })).toBeVisible();
    const configCell = page.locator("#yolo-config-cell");
    await expect(configCell).toHaveValue(
      "const config = { epochs: ___, learningRate: 0.001 };"
    );
    await expect(nextBtn).toBeDisabled(); // 학습 전에는 잠김
    const runCellBtn = page.getByRole("button", { name: "실행", exact: true });

    // F3 — ___ 그대로 실행하면 빈칸을 직접 채우라는 안내가 뜬다
    await runCellBtn.click();
    await expect(
      page.getByText("___ 자리에 반복 횟수(5~30)를 직접 써 넣어요", { exact: false })
    ).toBeVisible();

    // 판서 그대로 15를 타이핑 — 세미콜론을 지우면 checkEduSql과 같은 엄격성으로 처음 어긋난 지점을 짚는다
    await configCell.fill("const config = { epochs: 15, learningRate: 0.001 }");
    await runCellBtn.click();
    await expect(page.getByText("세미콜론(;)으로 끝나야 해요")).toBeVisible();

    // 판서 그대로 완성해 실행 → model.fit() 완료까지 대기 (epoch당 최소 0.5초 페이싱 포함)
    await configCell.fill("const config = { epochs: 15, learningRate: 0.001 };");
    await runCellBtn.click();
    await expect(page.getByRole("button", { name: "다시 실행" })).toBeVisible({
      timeout: 120_000,
    });

    // Colab풍 epoch 로그 — 마지막 epoch 줄까지 실제 fit 값(val 포함)으로 찍힌다
    const epochLog = page.getByRole("log", { name: "epoch별 학습 로그" });
    await expect(epochLog).toBeVisible();
    await expect(epochLog).toContainText("Epoch 15/15");
    await expect(epochLog).toContainText("val_acc");

    // 대표 숫자는 검증(홀드아웃) 정확도 — 훈련 정확도는 보조 표기
    await expect(page.getByText("검증(홀드아웃) 정확도").first()).toBeVisible();
    await expect(page.getByText("훈련 정확도", { exact: true })).toBeVisible();

    // 위저드 5단계(홀드아웃 평가) → 혼동행렬 표시 + 스테이션 연결
    await nextBtn.click();
    await expect(
      page.getByRole("heading", { name: "홀드아웃 평가" })
    ).toBeVisible();
    await expect(nextBtn).toBeDisabled(); // 채점 전에는 잠김
    await page.getByRole("button", { name: "홀드아웃 테스트 시작" }).click();
    await expect(page.getByRole("button", { name: "다시 채점하기" })).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByText("실제 \\ 판정")).toBeVisible();
    await expect(page.getByText("검증(홀드아웃) 정확도")).toBeVisible();

    let state = await readState(page);
    // 홀드아웃: 클래스별 16장의 25% = 4장씩, 총 8건의 혼동행렬 기록
    expect(state.yolo_tests).toHaveLength(8);
    for (const t of state.yolo_tests) {
      expect(["건강", "병"]).toContain(t.truth);
      expect(["건강", "병"]).toContain(t.pred);
    }
    // 실험 로그 1건 (epoch 15, 실측 정확도 0~100)
    expect(state.yolo_runs).toHaveLength(1);
    expect(state.yolo_runs[0].epoch).toBe(15);
    expect(state.yolo_runs[0].accuracy).toBeGreaterThanOrEqual(0);
    expect(state.yolo_runs[0].accuracy).toBeLessThanOrEqual(100);
    // 스테이션 연결(완료) 확인 — 견본 32장 기준
    expect(state.stations.yolo.active).toBe(true);
    expect(state.stations.yolo.payload.images).toBe(32);

    // 리더보드 upsert — 방 1의 실측 검증 정확도가 %(0~100)로 서버에 POST 된다
    //   (0~1 real 변환·최고 기록 비교는 이제 서버가 한다 — app/api/score/route.ts)
    //   (교육용 Supabase env 미설정 빌드는 요청 자체가 없으므로 이 검증만 생략)
    if (rsPosts.length > 0) {
      expect(rsPosts).toHaveLength(1);
      expect(rsPosts[0].room).toBe(1);
      expect(rsPosts[0].valAccPct as number).toBeCloseTo(state.yolo_runs[0].accuracy, 5);
      expect(rsPosts[0].samples).toBe(24); // 32장 중 홀드아웃 8장 제외
      await expect(
        page.getByText("우리 방 기록이 리더보드에 올라갔어요", { exact: false })
      ).toBeVisible();
    } else {
      console.log("교육용 Supabase env 미설정 빌드 — 리더보드 upsert 검증 생략");
    }

    // F4(심화) — 정밀도 코드 셀: 정답 문장이 그대로 통과해야 한다
    //   (3차 베타 회귀 방지 — fp 토큰이 'fp);'로 통째로 잡혀 정답조차 통과 불가였다.
    //    성공 문구는 실측 혼동행렬에 따라 두 갈래 — 병 판정 0장이면 0 나누기 안내)
    const precisionCell = page.locator("#yolo-precision-cell");
    await precisionCell.fill("const precision = tp / (tp + fp);");
    await runCellBtn.click();
    await expect(
      page.getByText(/위 화면의 정밀도와 일치해요|0으로 나누게 돼요/)
    ).toBeVisible();

    // 위저드 6단계(데이터 품질 실험) — 실험 A를 돌리기 전에는 다음이 잠긴다
    await nextBtn.click();
    await expect(page.getByRole("heading", { name: "데이터 품질 실험" })).toBeVisible();
    await expect(nextBtn).toBeDisabled();

    // 실험 A — 클래스당 4장으로 다시 학습(임시 헤드), 실측 비교 숫자가 나란히 뜬다
    await page.getByRole("button", { name: /실험 A 시작/ }).click();
    // 결론 문구는 결과에 따라 갈린다 — 정확도가 떨어졌으면 "배울 재료가 부족해요",
    // 오르거나 같으면 "이번 판은 적은 데이터가 더 나았네요…". 홀드아웃이 8장뿐이라
    // 절반 가까이 후자가 나오므로 둘 중 하나가 뜨는 것으로 검증한다.
    await expect(
      page
        .getByText(/데이터가 적으면 모델이 배울 재료가 부족해요|이번 판은 적은 데이터가 더 나았네요/)
        .first()
    ).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText("전체 데이터 24장")).toBeVisible();
    // 나란히 비교 라벨 — 실험 기록 표에도 같은 문구가 있어 first()로 짚는다
    await expect(page.getByText("클래스당 4장", { exact: true }).first()).toBeVisible();

    // 실험 기록이 방 스토어에 실측치로 저장된다 (기준 = ④ 홀드아웃 정확도)
    state = await readState(page);
    expect(state.yolo_quality).toHaveLength(1);
    expect(state.yolo_quality[0].kind).toBe("양");
    expect(state.yolo_quality[0].baseAcc).toBe(state.yolo_runs[0].accuracy);
    expect(state.yolo_quality[0].expAcc).toBeGreaterThanOrEqual(0);
    expect(state.yolo_quality[0].expAcc).toBeLessThanOrEqual(100);
    // 화면의 실험 정확도 = 저장된 실측치 그대로
    await expect(page.getByText(`${state.yolo_quality[0].expAcc}%`).first()).toBeVisible();

    // 실험 A를 마치면 게이트가 열린다 → 7단계(판단보류 기준 실험)
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();
    await expect(
      page.getByRole("heading", { name: "판단보류 기준 실험" })
    ).toBeVisible();
    await expect(nextBtn).toBeDisabled(); // 슬라이더를 움직이기 전에는 잠김

    // 기준 50%로 — 2클래스 최고 확률은 항상 50% 이상이라 전부 판정된다 (결정적)
    const thSlider = page.getByLabel("판단보류 기준 신뢰도 (50~95%)");
    await thSlider.press("Home");
    await expect(thSlider).toHaveValue("50");
    await expect(page.getByText("8/8장 판정 · 0장 판단보류")).toBeVisible();
    // 전부 판정하면 "판정한 것 중 정확도" = ④ 홀드아웃 정확도와 같은 실측치
    await expect(page.getByText(`${state.yolo_runs[0].accuracy}%`).first()).toBeVisible();

    // 기준 95%로 — 표시 기준·판정 통계가 즉시 갱신된다
    await thSlider.press("End");
    await expect(thSlider).toHaveValue("95");
    await expect(page.getByText(/\d\/8장 판정/)).toBeVisible();
    await expect(nextBtn).toBeEnabled(); // 슬라이더를 움직였으므로 게이트 해제

    // 위저드 8단계(진단) — 새 잎 사진 진단 5회, 실제 모델 판정 결과가 DB에 쌓인다
    await nextBtn.click();
    await expect(page.getByRole("heading", { name: "진단해 보기" })).toBeVisible();
    const diagBtn = page.getByRole("button", { name: "새 잎 사진 진단하기" });
    await expect(diagBtn).toBeVisible();
    for (let i = 0; i < 5; i++) {
      await diagBtn.click();
      await expect
        .poll(async () => ((await readState(page))?.diagnoses ?? []).length, {
          timeout: 30_000,
        })
        .toBe(i + 1);
    }

    state = await readState(page);
    expect(state.diagnoses).toHaveLength(5);
    for (const d of state.diagnoses) {
      expect(d.crop).toBe("딸기");
      expect(d.confidence).toBeGreaterThanOrEqual(0);
      expect(d.confidence).toBeLessThanOrEqual(100);
      expect(DIAG_LABELS).toContain(d.label);
      if (d.confidence < HOLD_THRESHOLD) {
        expect(d.label).toBe("판단보류");
      }
    }

    // 위저드 위치는 방별로 저장 — 새로고침해도 8단계(진단)에서 이어진다
    await page.reload();
    await expect(page.getByRole("heading", { name: "진단해 보기" })).toBeVisible();
    // 완료한 단계는 상단 칩으로 되돌아갈 수 있다
    await page.getByRole("button", { name: "1단계 견본 데이터" }).click();
    await expect(
      page.getByRole("heading", { name: "견본 데이터 불러오기" })
    ).toBeVisible();
  });

  test("3b. 선생님 화면 /teacher — 리더보드 표 렌더·정렬·점수 없는 방 제외", async ({
    page,
  }) => {
    // 교육용 Supabase REST를 라우트 목으로 대체 — 라이브 DB 상태와 무관하게 결정적 검증
    const now = new Date().toISOString();
    await page.route("**/rest/v1/room_scores**", (route) =>
      route.fulfill({
        json: [
          { room: 3, val_acc: 0.917, samples: 24, updated_at: now },
          { room: 1, val_acc: 0.875, samples: 32, updated_at: now },
          { room: 7, val_acc: null, samples: null, updated_at: now },
        ],
      })
    );
    // 교사 PC 에는 방 배정이 없다 — 방 잠금 없이 바로 열려야 한다
    await page.goto("/teacher");
    await expect(page.getByRole("heading", { name: "방별 리더보드" })).toBeVisible();
    await expect(
      page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")
    ).toHaveCount(0);

    // env 미설정 빌드에서는 표 대신 안내만 나온다 → 검증 생략
    if (await page.getByText("교육용 데이터베이스가 설정되지 않은").isVisible()) {
      test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — env 설정 시 검증");
    }

    // 접기 없이 바로 정확도 내림차순 표가 뜬다
    await expect(page.getByText("91.7%")).toBeVisible();
    await expect(page.getByText("87.5%")).toBeVisible();
    await expect(page.getByText("24장")).toBeVisible();
    // 점수가 아직 없는 방(null)은 표에 넣지 않는다
    await expect(page.getByText("7번 방")).toHaveCount(0);
    // 1위 행(3번 방)이 맨 위
    const rows = page.locator("tbody tr").filter({ hasText: "번 방" });
    await expect(rows.first()).toContainText("3번 방");
    await expect(rows.first()).toContainText("91.7%");
  });

  test("3d. 학생 허브에는 리더보드 표가 없다 (선생님 화면으로 분리)", async ({ page }) => {
    await lockRoom(page);
    await page.route("**/rest/v1/room_scores**", (route) =>
      route.fulfill({
        json: [{ room: 3, val_acc: 0.917, samples: 24, updated_at: new Date().toISOString() }],
      })
    );
    await page.goto("/control");
    await expect(page.getByText("0 / 4")).toBeVisible();
    // 펼치기 버튼도, 점수도 학생 화면에는 그리지 않는다
    await expect(page.getByRole("button", { name: /방별 리더보드/ })).toHaveCount(0);
    await expect(page.getByText("91.7%")).toHaveCount(0);
    // 찾아갈 수 있는 조용한 링크만 남는다
    await expect(
      page.getByRole("link", { name: /방별 리더보드 \(선생님용\)/ })
    ).toHaveAttribute("href", "/teacher");
  });

  test("3c. 선생님 화면 — room_scores 미설치 DB 폴백: 오류 없이 빈 안내만 보인다", async ({
    page,
  }) => {
    // migration-003 이전 DB 재현 — room_scores 요청에 404
    await page.route("**/rest/v1/room_scores**", (route) =>
      route.fulfill({
        status: 404,
        json: { message: 'relation "public.room_scores" does not exist' },
      })
    );
    await page.goto("/teacher");
    await expect(page.getByRole("heading", { name: "방별 리더보드" })).toBeVisible();

    if (await page.getByText("교육용 데이터베이스가 설정되지 않은").isVisible()) {
      test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — env 설정 시 검증");
    }

    // 오류 UI 없이 담백한 빈 안내만 — 화면의 다른 요소는 그대로
    await expect(
      page.getByText("아직 올라온 기록이 없어요", { exact: false })
    ).toBeVisible();
    await expect(page.getByText(/오류|실패/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "실습실로 ›" })).toBeVisible();
  });

  test("4. STEP 3 체험 모드 — 위저드(전원 게이트→측정→탐정)·센서 완료 배지·물 주기 시 토양수분 +20 이상", async ({
    page,
  }) => {
    // 실물 보드가 live인 환경(프로덕션)이면 실물 모드로 진입하므로,
    // 체험 모드 · 전원 꺼짐 상태로 맞춘 뒤 기존 시나리오를 진행한다.
    await openVirtualSensorLab(page);

    // 실물 모드가 실측값을 실습용 스토어에 미러링해 뒀을 수 있음 → 개수는 기준점 대비 검증
    const base = ((await readState(page))?.sensor_readings ?? []).length;

    const nextBtn = page.getByRole("button", { name: "다음 ›" });

    // 위저드 1단계 — 전원 (켜기 전에는 다음 잠김) + 실물 전용 활동(LCD·GPIO) 잠금 안내
    await expect(
      page.getByRole("heading", { name: "센서 보드 전원 켜기" })
    ).toBeVisible();
    await expect(
      page.getByText("실물 보드가 연결되면 할 수", { exact: false })
    ).toBeVisible();
    await expect(nextBtn).toBeDisabled();
    await page.getByRole("button", { name: "전원 켜기" }).click();
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();

    // 위저드 2단계 — 측정 실험 (실물 모드 전용 액추에이터 버튼은 나타나지 않는다)
    await expect(page.getByRole("heading", { name: "측정값 보내기" })).toBeVisible();
    await expect(page.getByRole("button", { name: "물 주기 (펌프 4초)" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "환기팬 켜기" })).toHaveCount(0);
    await page.getByRole("button", { name: "측정값 1회 전송" }).click();

    // 진행 배지 '센서' 완료 (ProgressBadge: "센서✓")
    await expect(page.getByText("센서✓")).toBeVisible();

    let state = await readState(page);
    expect(state.stations.sensor.active).toBe(true);
    expect(state.sensor_readings).toHaveLength(base + 1);
    const firstSoil = state.sensor_readings[base].soil;
    expect(typeof firstSoil).toBe("number");

    // 물 주기 → 마지막 행 soil이 직전보다 20 이상 증가
    await page.getByRole("button", { name: "물 주기 (토양수분 ↑)" }).click();
    await expect
      .poll(async () => ((await readState(page))?.sensor_readings ?? []).length)
      .toBe(base + 2);
    state = await readState(page);
    const lastSoil = state.sensor_readings[base + 1].soil;
    expect(lastSoil - firstSoil).toBeGreaterThanOrEqual(20);

    // 위저드 3단계 — 이상치 탐정 화면 진입
    await nextBtn.click();
    await expect(page.getByRole("heading", { name: "이상치 탐정" })).toBeVisible();
    await expect(page.getByRole("button", { name: "탐정 시작" })).toBeVisible();

    // 위저드 4단계 — F6(U3-1): 내 데이터 SQL로 조회하기 (마지막 단계, 뒤 게이트 없음)
    await nextBtn.click();
    await expect(
      page.getByRole("heading", { name: "내 데이터 SQL로 조회하기" })
    ).toBeVisible();
    const sqlInput = page.getByLabel("SELECT 조회 SQL 입력");
    const runSqlBtn = page.getByRole("button", { name: "실행", exact: true });
    // (오류) 남의 보드 조회 거부
    await sqlInput.fill(
      "select hum, soil, created_at from public.sensor_readings where device_id = 'esp32-05' order by created_at desc limit 5;"
    );
    await runSqlBtn.click();
    await expect(
      page.getByText("내 보드(esp32-01)만 조회할 수 있어요", { exact: false })
    ).toBeVisible();
    // (정상) 판서 그대로 — 방금 만든 내 행이 결과로 돌아온다
    await sqlInput.fill(
      "select hum, soil, created_at from public.sensor_readings where device_id = 'esp32-01' order by created_at desc limit 5;"
    );
    await runSqlBtn.click();
    await expect(page.getByText(/SELECT \d+ — \d+개 행을 찾았어요/)).toBeVisible();
  });

  test("4b. STEP 3 실물 모드 — SQL 콘솔 엄격 검사(대문자·세미콜론·컬럼·남의 보드 거부)와 정상 실행·GPIO 채점", async ({
    page,
  }) => {
    // 교육용 Supabase REST를 라우트 목으로 대체해 실물 모드를 결정적으로 재현한다.
    //   (환경변수가 없는 빌드에서는 요청 자체가 없어 체험 모드가 되므로 skip)
    await lockRoom(page);
    const deviceId = "esp32-01";
    const patches: Record<string, unknown>[] = [];
    const deviceRow = () => ({
      id: deviceId,
      led_on: false,
      fan_on: false,
      pump_on: false,
      lcd_name: null,
      probe_pin: null,
      updated_at: new Date().toISOString(),
    });
    // PostgREST 규약대로 최신순(desc) 배열 — 최근 60초 이내 값이라 실물 모드로 판정된다
    const freshReadings = () =>
      Array.from({ length: 5 }, (_, i) => ({
        id: 100 - i,
        device_id: deviceId,
        temp: 24,
        hum: 60,
        soil: 55,
        created_at: new Date(Date.now() - i * 2000).toISOString(),
      }));
    await page.route("**/rest/v1/sensor_readings**", (route) =>
      route.fulfill({ json: freshReadings() })
    );
    // 읽기(폴링)는 Supabase 로 직접, 쓰기는 우리 서버(/api/device)를 거친다
    await page.route("**/rest/v1/devices**", (route) => route.fulfill({ json: [deviceRow()] }));
    await page.route("**/api/device", (route) => {
      const sent = route.request().postDataJSON() as { patch: Record<string, unknown> };
      patches.push(sent.patch);
      return route.fulfill({ json: [deviceRow()] });
    });
    await page.goto("/control/sensor");

    const realBadge = page.getByText("실물 모드");
    const powerBtn = page.getByRole("button", { name: /전원 (켜|끄)기/ });
    await expect(realBadge.or(powerBtn).first()).toBeVisible({ timeout: 30_000 });
    if (!(await realBadge.isVisible())) {
      test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — 실물 모드 화면은 env 설정 시 검증");
    }

    const nextBtn = page.getByRole("button", { name: "다음 ›" });
    const runBtn = page.getByRole("button", { name: "실행" });

    // 위저드 1단계 — 내 보드 확인
    await expect(page.getByRole("heading", { name: "내 보드 확인하기" })).toBeVisible();
    await nextBtn.click();

    // 위저드 2단계 — LCD SQL 콘솔: 학생이 문장 전체를 직접 타이핑, 엄격 검사
    await expect(
      page.getByRole("heading", { name: "LCD에 내 이름 띄우기" })
    ).toBeVisible();
    const lcdInput = page.getByLabel("LCD 이름 변경 SQL 입력");

    // (오류 1) 대문자 키워드 거부
    await lcdInput.fill(`UPDATE public.devices set lcd_name = 'HANA' where id = '${deviceId}';`);
    await runBtn.click();
    await expect(page.getByText("SQL 키워드는 소문자로 써요")).toBeVisible();
    // (오류 2) 세미콜론 누락 거부
    await lcdInput.fill(`update public.devices set lcd_name = 'HANA' where id = '${deviceId}'`);
    await runBtn.click();
    await expect(page.getByText("세미콜론(;)으로 끝나야 해요")).toBeVisible();
    // (오류 3) 허용 외 컬럼 거부 — 임의 SQL 실행 차단
    await lcdInput.fill(`update public.devices set led_name = 'HANA' where id = '${deviceId}';`);
    await runBtn.click();
    await expect(page.getByText("lcd_name만 바꿀 수 있어요")).toBeVisible();
    // (오류 4) 남의 보드 거부
    await lcdInput.fill(`update public.devices set lcd_name = 'HANA' where id = 'esp32-05';`);
    await runBtn.click();
    await expect(page.getByText(`내 보드(${deviceId})만 바꿀 수 있어요`)).toBeVisible();
    // 오류 4건 동안 PATCH 요청은 한 건도 나가지 않았다
    expect(patches.filter((p) => "lcd_name" in p || "probe_pin" in p)).toHaveLength(0);

    // 정상 실행 → 성공 줄 + lcd_name PATCH 1건
    await lcdInput.fill(`update public.devices set lcd_name = 'HANA' where id = '${deviceId}';`);
    await runBtn.click();
    await expect(page.getByText("UPDATE 1 — 1개 행이 바뀌었어요")).toBeVisible();
    expect(patches.filter((p) => p.lcd_name === "HANA")).toHaveLength(1);
    await nextBtn.click();

    // 위저드 3단계 — GPIO 탐구: 후보 밖 핀 거부 → 미배선 핀(26)으로 정상 실행 → 관찰·채점
    await expect(
      page.getByRole("heading", { name: "GPIO 탐구", exact: true })
    ).toBeVisible();
    const probeInput = page.getByLabel("GPIO 신호 보내기 SQL 입력");
    await probeInput.fill(`update public.devices set probe_pin = 99 where id = '${deviceId}';`);
    await runBtn.click();
    await expect(page.getByText("핀만 시험할 수 있어요")).toBeVisible();
    await probeInput.fill(`update public.devices set probe_pin = 26 where id = '${deviceId}';`);
    await runBtn.click();
    await expect(page.getByText("UPDATE 1 — 1개 행이 바뀌었어요")).toBeVisible();
    expect(patches.filter((p) => p.probe_pin === 26)).toHaveLength(1);

    // 다섯 핀 관찰 결과를 기록하고 채점 → 정답 매핑(18 LED·19 팬·23 펌프·26/27 없음)이면 5/5
    const answers: Record<string, string> = {
      "18": "led",
      "19": "fan",
      "23": "pump",
      "26": "none",
      "27": "none",
    };
    for (const [pin, val] of Object.entries(answers)) {
      await page.getByLabel(`GPIO ${pin} 관찰 결과`).selectOption(val);
    }
    await page.getByRole("button", { name: "채점하기" }).click();
    await expect(page.getByText("5 / 5 맞혔어요")).toBeVisible();
    await expect(page.getByText("어떻게 배선했는지", { exact: false })).toBeVisible();
  });

  test("4c. STEP 3 실물 모드 — migration-003 미적용 DB 폴백: LCD·GPIO 활동이 준비 안내로 잠긴다", async ({
    page,
  }) => {
    // lcd_name·probe_pin 컬럼이 없는 구 DB를 재현 — 확장 셀렉트에는 400, pump 셀렉트에는 정상 응답
    await lockRoom(page);
    const deviceId = "esp32-01";
    await page.route("**/rest/v1/sensor_readings**", (route) =>
      route.fulfill({
        json: Array.from({ length: 5 }, (_, i) => ({
          id: 100 - i,
          device_id: deviceId,
          temp: 24,
          hum: 60,
          soil: 55,
          created_at: new Date(Date.now() - i * 2000).toISOString(),
        })),
      })
    );
    // migration-003 미적용 DB: lcd_name·probe_pin 을 건드리는 요청은 400.
    // 읽기는 Supabase 직접(select 폴백 확인), 쓰기는 /api/device 경유.
    await page.route("**/api/device", (route) =>
      route.fulfill({ status: 502, json: { error: "UPSTREAM_ERROR", status: 400 } })
    );
    await page.route("**/rest/v1/devices**", (route) => {
      if (route.request().url().includes("lcd_name")) {
        return route.fulfill({
          status: 400,
          json: { message: "column devices.lcd_name does not exist" },
        });
      }
      return route.fulfill({
        json: [
          {
            id: deviceId,
            led_on: false,
            fan_on: false,
            pump_on: false,
            updated_at: new Date().toISOString(),
          },
        ],
      });
    });
    await page.goto("/control/sensor");

    const realBadge = page.getByText("실물 모드");
    const powerBtn = page.getByRole("button", { name: /전원 (켜|끄)기/ });
    await expect(realBadge.or(powerBtn).first()).toBeVisible({ timeout: 30_000 });
    if (!(await realBadge.isVisible())) {
      test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — env 설정 시 검증");
    }

    const nextBtn = page.getByRole("button", { name: "다음 ›" });
    await nextBtn.click();
    // LCD 단계 — SQL 콘솔 대신 조용한 준비 안내
    await expect(
      page.getByRole("heading", { name: "LCD에 내 이름 띄우기" })
    ).toBeVisible();
    await expect(page.getByText("이 활동은 선생님 준비 후 열려요")).toBeVisible();
    await expect(page.getByLabel("LCD 이름 변경 SQL 입력")).toHaveCount(0);
    await nextBtn.click();
    // GPIO 단계 — 같은 안내, 원격 제어(⑤)는 pump 컬럼 기준으로 그대로 동작
    await expect(page.getByText("이 활동은 선생님 준비 후 열려요")).toBeVisible();
    await expect(page.getByLabel("GPIO 신호 보내기 SQL 입력")).toHaveCount(0);
  });

  test("5. STEP 4 — 위저드(연결 게이트→판정→기록)·실물 웹캠 LIVE·촬영(모델 없음 → 스냅샷)", async ({
    page,
  }) => {
    // launchOptions 의 가짜 카메라(--use-fake-device-for-media-stream)로 실물 흐름 검증
    await lockRoom(page);
    await page.goto("/control/camera");

    const nextBtn = page.getByRole("button", { name: "다음 ›" });

    // 위저드 1단계 — 웹캠 연결 (연결 전에는 다음 잠김)
    await expect(page.getByRole("heading", { name: "웹캠 연결하기" })).toBeVisible();
    await expect(nextBtn).toBeDisabled();
    await page.getByRole("button", { name: "웹캠 연결하기" }).click();
    await expect(page.getByText("LIVE", { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();

    // 위저드 2단계 — 새 브라우저 컨텍스트 → IndexedDB 에 STEP 2 모델이 없음 → 안내 표시
    await expect(page.getByRole("heading", { name: "내 모델로 판정하기" })).toBeVisible();
    await expect(page.getByText("저장된 모델이 없어요", { exact: false })).toBeVisible({
      timeout: 60_000,
    });
    await expect(nextBtn).toBeDisabled(); // 촬영 전에는 잠김

    // F10 — 판정 코드 2줄을 직접 타이핑해 통과해야 촬영 버튼이 열린다(엄격 검사)
    const needCodeBtn = page.getByRole("button", { name: "먼저 위 코드를 실행하세요" });
    await expect(needCodeBtn).toBeVisible();
    await expect(needCodeBtn).toBeDisabled();
    const codeCell = page.getByPlaceholder("화면(또는 판서)의 코드 두 줄을 그대로 입력해요");
    const runCodeBtn = page.getByRole("button", { name: "실행", exact: true });
    // (오류) 세미콜론 누락 — 처음 어긋난 지점을 짚는다
    await codeCell.fill("const shot = webcam.capture()\nconst result = model.predict(shot);");
    await runCodeBtn.click();
    await expect(page.getByText("세미콜론(;)으로 끝나야 해요")).toBeVisible();
    // (정상) 두 줄 그대로 타이핑 → 게이트 통과
    await codeCell.fill("const shot = webcam.capture();\nconst result = model.predict(shot);");
    await runCodeBtn.click();
    await expect(page.getByText("코드를 실행했어요", { exact: false })).toBeVisible();

    // 모델이 없어도 촬영(스냅샷 저장)은 가능
    await page.getByRole("button", { name: "촬영 (스냅샷 저장)" }).click();
    await expect
      .poll(async () => ((await readState(page))?.camera_frames ?? []).length, {
        timeout: 30_000,
      })
      .toBe(1);

    const state = await readState(page);
    expect(state.stations.camera.active).toBe(true);
    expect(String(state.stations.camera.payload.url)).toMatch(/^usb:\/\//);
    expect(state.camera_frames[0].file).toBe("frame_0001.jpg");
    expect(state.camera_frames[0].note).toBe("스냅샷");

    // 위저드 3단계 — 장면 저장·요약 (타임라인 + 오늘 농장 요약)
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();
    await expect(page.getByRole("heading", { name: "장면 저장과 요약" })).toBeVisible();
    await expect(page.getByText("판정 로그 타임라인")).toBeVisible();
    await expect(page.getByText("오늘 농장 요약")).toBeVisible();
  });

  test("5b. STEP 4 — 웹캠 실패 시 체험 모드 폴백(배너·연결 게이트·라이브·장면 저장)", async ({
    page,
  }) => {
    // getUserMedia 를 강제로 실패시켜 폴백 경로 검증 (권한 거부/카메라 없음 상황)
    await lockRoom(page);
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException("denied", "NotAllowedError"));
    });
    await page.goto("/control/camera");

    const nextBtn = page.getByRole("button", { name: "다음 ›" });

    await page.getByRole("button", { name: "웹캠 연결하기" }).click();
    // 폴백 배너 명시
    await expect(page.getByText("체험 모드", { exact: false }).first()).toBeVisible();

    // 기존 체험 모드 흐름: 연결(~1초) → 게이트 해제 → 다음 → 라이브 켜기 → LIVE + 프레임 저장
    await expect(nextBtn).toBeDisabled();
    await page.getByRole("button", { name: "카메라 연결하기" }).click();
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();
    await page.getByRole("button", { name: "라이브 켜기" }).click();
    await expect(page.getByText("LIVE", { exact: true })).toBeVisible();

    const state = await readState(page);
    expect(state.stations.camera.active).toBe(true);
    expect(state.camera_frames).toHaveLength(1);
    expect(state.camera_frames[0].file).toBe("frame_0001.jpg");
    expect(CAMERA_NOTES).toContain(state.camera_frames[0].note);
  });

  test("6. 캡스톤 — 4 STEP 완료 시드 후 목업 4종·규칙 코드 셀(정답·세미콜론 오답)·드롭다운 폴백·soil<40 프리셋에서 작동", async ({
    page,
  }) => {
    // 4 STEP 완료 상태를 localStorage에 시드 (페이지 스크립트 실행 전 주입)
    await lockRoom(page);
    await page.addInitScript(
      ([key, state]) => {
        localStorage.setItem(key as string, JSON.stringify(state));
      },
      [STATE_KEY, seededState()] as const
    );
    await page.goto("/control/app");

    // 4개 기능 목업이 모두 살아 있음 (잠금 카드 없음)
    await expect(page.getByText("내 스마트팜 앱 완성!")).toBeVisible();
    await expect(page.getByText("서울 25°C")).toBeVisible(); // 날씨
    await expect(page.getByText("최근 진단 1건")).toBeVisible(); // AI 진단
    await expect(page.getByText("LIVE", { exact: true })).toBeVisible(); // 카메라
    await expect(page.getByText("먼저 연결하면")).toHaveCount(0); // 잠금 카드 없음

    // ━━━ 규칙 직접 코딩(기본) — farm_rules.py 코드 셀 ━━━
    const ruleCell = page.getByPlaceholder("if soil < 40: give_water()");
    // 오답: 세미콜론 — 파이썬은 세미콜론을 붙이지 않는다 (자바스크립트와 대비)
    await ruleCell.fill("if hum > 80: fan_on();");
    await page.getByRole("button", { name: "추가", exact: true }).click();
    await expect(page.getByText("파이썬은 세미콜론을 붙이지 않아요")).toBeVisible();
    // 정답: 과습 → 환기팬 (아래 드롭다운 경로의 soil 규칙과 겹치지 않고,
    // '맑고 건조' 프리셋(hum 30)에서는 발동하지 않아 시뮬레이터 단언이 그대로 유지된다)
    await ruleCell.fill("if hum > 80: fan_on()");
    await page.getByRole("button", { name: "추가", exact: true }).click();
    await expect(
      page.getByText("만약 습도가 80%를 넘으면(과습) → 환기팬을 켠다").first()
    ).toBeVisible();

    // ━━━ 접힘을 열면 기존 드롭다운 빌더가 그대로 있다 ━━━
    await page.getByText("코드가 어려우면 버튼으로 만들기").click();

    // 조건 셀렉트에 토양수분 40% 조건 존재
    const condSelect = page.getByLabel("만약 (조건)");
    await expect(
      condSelect.locator("option", { hasText: "토양수분이 40% 아래로 내려가면(마름)" })
    ).toHaveCount(1);

    // 행동 셀렉트에 실물 연동 대상 행동 3종(조명·환기팬·물 주기) 존재
    const actionSelect = page.getByLabel("그러면 (행동)");
    for (const a of ["조명(LED)을 켠다", "환기팬을 켠다", "물을 준다"]) {
      await expect(actionSelect.locator("option", { hasText: a })).toHaveCount(1);
    }

    // 예시 규칙 추가: 토양수분 40% 미만 → 물을 준다
    await condSelect.selectOption({ label: "토양수분이 40% 아래로 내려가면(마름)" });
    await page.getByLabel("그러면 (행동)").selectOption("물을 준다");
    await page.getByRole("button", { name: "＋ 규칙 추가" }).click();
    await expect(
      page.getByText("만약 토양수분이 40% 아래로 내려가면(마름) → 물을 준다").first()
    ).toBeVisible();

    // 시뮬레이터: soil<40 프리셋("맑고 건조" — soil 22)에서 규칙 "작동!" 표시
    await page.getByRole("button", { name: "맑고 건조" }).click();
    await expect(page.getByText("작동!")).toBeVisible();
    await expect(page.getByText("규칙 1개가 작동해요")).toBeVisible();
  });

  test("7. 퀴즈 — 문항 9개·임의 답 선택 후 채점 동작", async ({ page }) => {
    await lockRoom(page);
    await page.goto("/control/quiz");

    const QUIZ_COUNT = 9;
    const fieldsets = page.locator("fieldset");
    await expect(fieldsets).toHaveCount(QUIZ_COUNT);

    // 전부 임의(첫 번째 보기) 선택
    for (let i = 0; i < QUIZ_COUNT; i++) {
      await fieldsets.nth(i).locator("label").first().click();
    }
    await page.getByRole("button", { name: "채점하기" }).click();

    // 점수 표시 + 방 상태에 저장
    await expect(page.getByText("이번 점수")).toBeVisible();
    await expect(page.getByText(new RegExp(`/${QUIZ_COUNT}`)).first()).toBeVisible();
    const state = await readState(page);
    expect(state.quiz).not.toBeNull();
    expect(state.quiz.total).toBe(QUIZ_COUNT);
    expect(state.quiz.score).toBeGreaterThanOrEqual(0);
    expect(state.quiz.score).toBeLessThanOrEqual(QUIZ_COUNT);
  });

  test("8. 초기화 — 키·상태 시드 후 '이 방 초기화'로 모두 삭제 (방 잠금은 유지)", async ({
    page,
  }) => {
    // 방 잠금 + 진행 상태 + STEP 1 인증키 시드
    await lockRoom(page);
    await page.addInitScript(
      ([stateKey, kmaKey, state]) => {
        localStorage.setItem(stateKey as string, JSON.stringify(state));
        localStorage.setItem(kmaKey as string, "TESTKEY1234567890ABCDEF");
      },
      [STATE_KEY, KMA_KEY, seededState()] as const
    );
    await page.goto("/control");

    // 시드가 반영되어 진행도 4/4로 보임
    await expect(page.getByText("4 / 4")).toBeVisible();

    // confirm 수락 후 초기화
    page.on("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "이 방 초기화 (처음부터 다시)" }).click();

    // UI가 0/4로 되돌아옴
    await expect(page.getByText("0 / 4")).toBeVisible();

    // dg_kma_key는 삭제, dg_sim_state는 빈 상태로 리셋
    //   (resetRoom은 상태 키를 지우는 대신 emptyState를 다시 쓴다 — 내용이 완전히 비었는지 검증)
    await expect
      .poll(() => page.evaluate((k) => localStorage.getItem(k), KMA_KEY))
      .toBeNull();
    const state = await readState(page);
    expect(
      Object.values(state.stations).every((s: any) => s.active === false)
    ).toBe(true);
    expect(state.weather_cache).toEqual([]);
    expect(state.diagnoses).toEqual([]);
    expect(state.sensor_readings).toEqual([]);
    expect(state.camera_frames).toEqual([]);
    expect(state.yolo_runs).toEqual([]);
    expect(state.automation_rules).toEqual([]);
    expect(state.quiz).toBeNull();

    // '이 방 초기화'는 데이터만 지운다 — 방 배정 잠금은 풀리지 않는다
    expect(await page.evaluate(() => localStorage.getItem("dg_sim_room"))).toBe(ROOM);
    await expect(
      page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")
    ).toHaveCount(0);
  });

  // ━━━ 2026-07-25 QA 에서 고친 것들의 회귀 방지 ━━━

  test("9. STEP 3 위저드 — 실물/체험 저장 키 분리 (모드를 바꿔도 단계가 잘리지 않는다)", async ({
    page,
  }) => {
    // 실물 화면에서 마지막 단계(i=4)까지 갔던 상태를 심는다
    await lockRoom(page);
    await page.addInitScript(() => {
      localStorage.setItem(
        "dg_wizard:sensor:1:real",
        JSON.stringify({ i: 4, done: ["board", "lcd", "gpio", "measure", "control"] })
      );
    });
    await page.route("**/rest/v1/**", (route) => route.abort()); // 체험 모드로 진입
    await page.goto("/control/sensor");

    // 체험 화면은 제 키(:virtual)가 비어 있으므로 1단계에서 시작한다.
    // (키를 공유하던 때는 위치가 2로 잘려 전원도 안 켠 채 '이상치 탐정'에 떨어졌다)
    await expect(page.getByRole("heading", { name: "센서 보드 전원 켜기" })).toBeVisible();
    await expect(page.getByText("단계 1 / 4")).toBeVisible();

    // 실물 저장분은 그대로 — 체험 화면이 덮어쓰지 않는다
    expect(
      await page.evaluate(() =>
        JSON.parse(localStorage.getItem("dg_wizard:sensor:1:real") ?? "null")
      )
    ).toEqual({ i: 4, done: ["board", "lcd", "gpio", "measure", "control"] });
  });

  test("10. STEP 1~4·캡스톤 헤더에서 선생님 확인 화면을 바로 열 수 있다", async ({ page }) => {
    // 교사가 순회 없이 "다 같이 화면 들어보세요"를 하려면 학생이 허브로 돌아갈 필요가 없어야 한다
    await lockRoom(page);
    await page.route("**/rest/v1/**", (route) => route.abort());
    for (const path of [
      "/control/weather",
      "/control/yolo",
      "/control/sensor",
      "/control/camera",
      "/control/app",
    ]) {
      await page.goto(path);
      await page.getByRole("button", { name: "선생님 확인" }).click();
      await expect(page.getByRole("dialog", { name: "선생님 확인 화면" })).toBeVisible();
      await expect(page.getByText("R01-", { exact: false })).toBeVisible();
      await page.getByRole("button", { name: "닫기" }).click();
    }
    // 캡스톤에도 방·스테이션 진행 배지가 붙었다
    await expect(page.getByText("방 01")).toBeVisible();
  });

  test("11. STEP 4 파일명 — 테이블 상한(80행)을 넘겨도 이전 번호에서 이어진다", async ({
    page,
  }) => {
    await lockRoom(page);
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException("denied", "NotAllowedError"));
    });
    // 이미 85장을 찍어 앞쪽이 잘려나간 상태 (배열 길이 80, 마지막 번호 0085)
    await page.addInitScript(
      ([key, state]) => {
        const now = new Date().toISOString();
        const seeded = state as Record<string, any>;
        // 카메라는 미연결로 되돌린다 — 연결 흐름(라이브 켜기)부터 밟아야 새 프레임이 생긴다
        seeded.stations.camera = { active: false, payload: {} };
        seeded.camera_frames = Array.from({ length: 80 }, (_, i) => ({
          id: 1000 + i,
          created_at: now,
          file: `frame_${String(i + 6).padStart(4, "0")}.jpg`,
          note: "딸기 잎 감지",
        }));
        localStorage.setItem(key as string, JSON.stringify(seeded));
      },
      [STATE_KEY, seededState()] as const
    );
    await page.goto("/control/camera");

    const before = await readState(page);
    expect(before.camera_frames).toHaveLength(80);
    expect(before.camera_frames.at(-1).file).toBe("frame_0085.jpg");

    await page.getByRole("button", { name: "웹캠 연결하기" }).click();
    await page.getByRole("button", { name: "카메라 연결하기" }).click();
    await page.getByRole("button", { name: "다음 ›" }).click();
    await page.getByRole("button", { name: "라이브 켜기" }).click();

    // 배열 길이로 번호를 매기던 때는 frame_0081.jpg 로 되돌아가 파일명이 겹쳤다
    await expect
      .poll(async () => (await readState(page)).camera_frames.at(-1).file)
      .toBe("frame_0086.jpg");
  });

  test("12. 단계 잠금 — 앞 단계를 끝내야 다음으로, 테스트 모드는 그 잠금을 푼다", async ({
    page,
  }) => {
    await openVirtualSensorLab(page); // 전원 꺼짐 · 1단계에서 시작
    const nextBtn = page.getByRole("button", { name: "다음 ›" });
    const step2Chip = page.getByRole("button", { name: "2단계 측정 실험" });

    // 앞 단계를 끝내기 전에는 다음 버튼도, 단계 칩으로 건너뛰기도 막힌다
    await expect(nextBtn).toBeDisabled();
    await expect(step2Chip).toBeDisabled();

    // 테스트 모드 — 비밀번호는 서버(/api/test-mode)가 검사한다
    page.once("dialog", (d) => d.accept("틀린비번"));
    await page.getByRole("button", { name: "테스트 모드" }).click();
    await expect(page.getByText("비밀번호가 맞지 않아요.")).toBeVisible();
    await expect(nextBtn).toBeDisabled();

    page.once("dialog", (d) => d.accept("0526"));
    await page.getByRole("button", { name: "테스트 모드" }).click();
    await expect(nextBtn).toBeEnabled();
    await expect(step2Chip).toBeEnabled();

    // 끄면 잠금이 그대로 돌아온다
    await page.getByRole("button", { name: /테스트 모드 켜짐/ }).click();
    await expect(nextBtn).toBeDisabled();
    await expect(step2Chip).toBeDisabled();
  });
  test("13. STEP 2 ① — 학생이 올린 사진이 학습 데이터로 들어간다", async ({ page }) => {
    test.setTimeout(180_000);
    await lockRoom(page);
    await page.goto("/control/yolo");
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({
      timeout: 120_000,
    });

    const healthyCard = page
      .locator("div")
      .filter({ hasText: /^\u25cf건강한 잎/ })
      .first();
    const fileInputs = page.locator('input[type="file"]');

    // 번들 견본 파일을 "내 사진"처럼 올린다 (임베딩까지 도는 실제 경로)
    await fileInputs.first().setInputFiles([
      "public/train-samples/healthy/healthy_01.jpg",
      "public/train-samples/healthy/healthy_02.jpg",
      "public/train-samples/healthy/healthy_03.jpg",
    ]);
    await expect(healthyCard.getByText("3장")).toBeVisible({ timeout: 60_000 });
    // 출처 배지로 "내가 넣은 것"이 구분된다
    await expect(page.getByText("내", { exact: true })).toHaveCount(3);

    // 이미지가 아닌 파일은 거절하고, 이미 넣은 장수는 건드리지 않는다
    await fileInputs.first().setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("hello"),
    });
    await expect(
      page.getByText("이미지 파일만 넣을 수 있어요", { exact: false })
    ).toBeVisible();
    await expect(healthyCard.getByText("3장")).toBeVisible();

    // 번들 견본을 한 장도 안 불러도, 업로드만으로 클래스당 4장을 채우면 학습이 열린다
    await fileInputs
      .first()
      .setInputFiles(["public/train-samples/healthy/healthy_04.jpg"]);
    await fileInputs.nth(1).setInputFiles([
      "public/train-samples/diseased/blight_01.jpg",
      "public/train-samples/diseased/blight_02.jpg",
      "public/train-samples/diseased/blight_03.jpg",
      "public/train-samples/diseased/wilt_01.jpg",
    ]);
    await expect(page.getByRole("button", { name: "다음 \u203a" })).toBeEnabled({
      timeout: 60_000,
    });
  });
  test("14. 언어 전환 — 토글·?lang=·새로고침 유지, 저장 데이터는 한국어 그대로", async ({
    page,
  }) => {
    // ① 진입 화면: 토글로 en 전환 → 즉시 영어, 새로고침에도 유지(localStorage)
    await page.goto("/control");
    await expect(
      page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")
    ).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "ko");
    await page.getByRole("button", { name: "Switch to English" }).click();
    await expect(page.getByText("room number your teacher gave you")).toBeVisible();
    // 문서 언어 선언도 따라 바뀌어야 한다 — 안 그러면 화면 낭독기가 영어 문장을
    // 한국어 음성엔진으로 읽는다 (axe 의 html-has-lang 은 존재만 보므로 못 잡는다)
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.reload();
    await expect(page.getByText("room number your teacher gave you")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en"); // 새로고침 뒤에도
    expect(await page.evaluate(() => localStorage.getItem("dg_lang"))).toBe("en");

    // ② en 상태로 방 선택 → 허브도 영어. 저장 데이터(하늘 상태 등)는 값이 한국어인 채
    //    표시만 바뀌는 원칙이므로, 여기서는 UI 크롬만 확인한다
    await page.getByRole("button", { name: "Room 1", exact: true }).click();
    await expect(page.getByRole("link", { name: "My app" })).toBeVisible();
    await expect(page.getByText("마무리 퀴즈")).toHaveCount(0);

    // ③ 다시 한국어로 — 토글 라벨은 "누르면 바뀔 언어"를 보여준다
    await page.getByRole("button", { name: "한국어로 전환" }).click();
    await expect(page.getByRole("link", { name: "마무리 퀴즈" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "ko"); // 되돌아오는 방향도

    // ④ ?lang=en 파라미터 — 1회 소비 후 주소에서 사라지고 언어만 남는다
    await page.goto("/control?lang=en");
    await expect(page.getByRole("link", { name: "My app" })).toBeVisible();
    await expect(page).not.toHaveURL(/lang=/);
    expect(await page.evaluate(() => localStorage.getItem("dg_lang"))).toBe("en");
  });

  test("15. 영어 모드 — 전 화면에 번역이 빠진 한국어가 남아 있지 않다", async ({ page }) => {
    test.setTimeout(120_000);
    // ━━━ 왜 이 테스트가 필요한가 ━━━
    //   a11y·mobile 스위트는 한국어로만 돈다. 그래서 영어 화면은 사람이 눈으로 볼 때만
    //   검증되는데, 문구는 앞으로도 계속 고쳐진다 — COPY 한 쪽에만 손대고 넘어가면
    //   영어 수업에서 그 자리만 한국어로 남는다. 화면을 실제로 열어 보이는 글자를
    //   훑는 것이 그걸 잡는 가장 확실한 방법이다.
    //
    //   빈 상태(방금 방을 배정받은 상태)로만 훑는다. 실습을 진행한 상태에는 저장된
    //   데이터 값(지역·하늘상태·라벨)이 한국어로 그대로 보이는 것이 **설계**이기
    //   때문이다 — DB 테이블 뷰와 SQL 문은 실제로 저장된 값을 보여줘야 한다
    //   (lib/lang.ts·weather/page.tsx 의 표시 맵 규칙).
    const PAGES = [
      "/control",
      "/control/weather",
      "/control/yolo",
      "/control/sensor",
      "/control/camera",
      "/control/app",
      "/control/quiz",
      "/teacher",
    ];
    // 영어 화면에 한국어로 남아 있는 것이 맞는 것들
    const ALLOWED = new Set([
      "한국어", // 언어 토글은 "누르면 바뀔 언어"를 그 언어로 보여준다
      "[aria-label] 한국어로 전환",
      "[alt] 서울로봇인공지능과학관", // 기관 고유명사
    ]);

    await page.addInitScript(() => {
      localStorage.setItem("dg_sim_room", "1");
      localStorage.setItem("dg_lang", "en");
    });

    const offenders: string[] = [];
    for (const path of PAGES) {
      await page.goto(path);
      await page.waitForTimeout(800); // 마운트 후 언어 반영까지
      const hits = await page.evaluate(() => {
        const out = new Set<string>();
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let n: Node | null;
        while ((n = walk.nextNode())) {
          const el = n.parentElement;
          if (!el || el.closest("script,style")) continue;
          // 화면에 실제로 보이는 것만
          if (!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)) continue;
          const t = (n.textContent || "").trim();
          if (/[가-힣]/.test(t)) out.add(t.slice(0, 70));
        }
        document.querySelectorAll("[aria-label],[placeholder],[title],[alt]").forEach((el) => {
          for (const a of ["aria-label", "placeholder", "title", "alt"]) {
            const v = el.getAttribute(a);
            if (v && /[가-힣]/.test(v)) out.add(`[${a}] ${v.slice(0, 70)}`);
          }
        });
        return [...out];
      });
      hits.filter((h) => !ALLOWED.has(h)).forEach((h) => offenders.push(`${path} — ${h}`));
    }

    expect(offenders, `영어 모드에 한국어가 남아 있어요:\n${offenders.join("\n")}`).toEqual([]);
  });
});
