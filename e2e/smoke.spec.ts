import { test, expect, type Page } from "@playwright/test";
import {
  openVirtualSensorLab, lockRoom, ROOM, STATE_KEY, seededState, passWebcamStep,
  REAL_DEVICE_ID, deviceRow, freshReadings, enableTestMode, blockWrites,
  watchTfjsFallback,
} from "./helpers";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// ━━━ 수업 전 배포 회귀 스모크 테스트 ━━━
//   ▸ 전 STEP(허브·1~4·AI 성능 대결 입구·퀴즈·초기화)의 핵심 흐름을 UI + localStorage 양쪽으로 검증.
//   ▸ Playwright는 테스트마다 새 브라우저 컨텍스트를 쓰므로 localStorage는 항상 빈 상태에서 시작.
//   ▸ 방 번호는 진입 화면에서 잠기므로, 진입 흐름 자체를 검증하는 테스트(1·1b) 외에는
//     lockRoom()으로 잠금을 미리 심고 시작한다.
//   ▸ 실제 KMA(기상청) 네트워크 호출은 하지 않는다 — STEP 1은 키 검증·잠금 해제까지만.
const KMA_KEY = `dg_kma_key:${ROOM}`;

// STEP 2 실제 학습 모델의 진단 라벨 (2클래스 + 판단보류)
const DIAG_LABELS = ["건강한 잎", "병해 의심", "판단보류", "판단보류 · 학습 범위 밖"];
const HOLD_THRESHOLD = 75;

// 실제 브라우저 빌드의 DB 설정을 확인한다. 테스트 실행기의 환경변수와 다를 수 있다.
async function hasLeaderboardDatabase(page: Page): Promise<boolean> {
  const probe = await page.context().newPage();
  let requested = false;
  await probe.route("**/rest/v1/room_scores**", (route) => {
    requested = true;
    return route.fulfill({ json: [] });
  });
  try {
    await probe.goto("/teacher");
    const unconfigured = probe.getByText("교육용 데이터베이스가 설정되지 않은 빌드예요", { exact: false });
    await expect.poll(async () => requested || await unconfigured.isVisible()).toBe(true);
    return requested;
  } finally {
    await probe.close();
  }
}

// PIN은 서버(.env.local의 EDU_TEST_PIN)와 같은 값이어야 한다 — 미등록 환경에서만 코드 기본값 0526
const TEST_PIN = process.env.EDU_TEST_PIN?.trim() || "0526";

/* eslint-disable @typescript-eslint/no-explicit-any */
async function readState(page: Page): Promise<any> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, STATE_KEY);
}

test.describe("스마트팜 실습실 회귀 스모크", () => {
  // ━━━ 초기화 API 안전망 ━━━
  //   이 스위트는 /api/reset 을 검증하지 않는다(교사 전용 화면·PIN 필요). 그런데
  //   한 번이라도 실수로 맞는 PIN 과 함께 호출되면 반 전체의 측정값과 리더보드가
  //   지워진다 — e2e 가 낼 수 있는 사고 중 제일 크다. 값이 싸므로 아예 막아 둔다.
  //   로컬 서버도 운영 DB 에 붙어 있어, 학습을 끝내는 테스트(3g·13d 등)의 리더보드 POST
  //   (/api/score)가 1번 방 운영 점수로 써졌다. 그래서 쓰기 경로 전부(blockWrites)를 끊는다.
  //   (쓰기를 실제로 검증하는 테스트는 그 테스트 안에서 page.route 로 목을 다시 건다.
  //    나중에 등록한 라우트가 이긴다.)
  test.beforeEach(async ({ page }) => {
    await blockWrites(page);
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
    await expect(page.getByRole("link", { name: "AI 성능 대결 →" })).toHaveCount(0); // 허브에는 대결 입구가 없다(STEP 4 화면에 생긴다)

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
    page.once("dialog", (d) => d.accept()); // 고른 방과 다르면 묻는다(teacher-room.spec)
    await page.goto("/control?room=5");
    await expect(page.getByText("0 / 4")).toBeVisible();
    await expect(page.getByText("5번 방 · 보드 esp32-05").first()).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("dg_sim_room"))).toBe("5");

    // ?room 덮어쓰기는 1회용 — 소비 후 주소에서 사라진다 (새로고침이 재배정을 안 되돌림)
    await expect(page).not.toHaveURL(/room=/);

    // "방 배정 다시 하기"는 /teacher 화면의 「이 PC 정리」에서 실행한다 (허브가 아니다)
    // → 실습실로 돌아가면 진입 화면에서 3번 방 선택 → 새로고침해도 3번 유지
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/teacher");
    await page.getByRole("button", { name: "방 배정 다시 하기 (선생님용)" }).click();
    await page.getByRole("link", { name: "실습실로 ›" }).click();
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
    await expect(page.getByRole("heading", { name: "인증키 발급받기" })).toBeVisible();
    await expect(prevBtn).toBeDisabled();
    await expect(page.getByText("인증키 발급 방법", { exact: true })).toBeVisible();
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();

    // 위저드 2단계 — .env.local 파일: 읽기 전용 weather.js 를 먼저 보여주고,
    // 학생이 「이름=값」 한 줄을 통째로 타이핑한다. 저장 전에는 다음 버튼이 잠긴다.
    await expect(
      page.getByRole("heading", { name: ".env.local 파일 만들기" })
    ).toBeVisible();
    await expect(page.getByText("weather.js", { exact: true })).toBeVisible(); // 읽기 전용 코드 창
    await expect(page.getByText("새 파일")).toBeVisible(); // 학생이 쓰는 .env.local 파일 창
    await expect(nextBtn).toBeDisabled();
    const input = page.getByLabel(".env.local 한 줄: 변수 이름과 값");
    const runBtn = page.getByRole("button", { name: "저장" });

    // 변수 이름이 소문자 → 거부 (이름 규칙을 짚어 준다)
    await input.fill("kma_service_key=TESTKEY1234567890ABCDEF");
    await runBtn.click();
    await expect(page.getByText("환경변수 이름은 전부 대문자로 써요")).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), KMA_KEY)).toBeNull();

    // 등호 양옆 공백 → 거부
    await input.fill("KMA_SERVICE_KEY = TESTKEY1234567890ABCDEF");
    await runBtn.click();
    await expect(page.getByText("등호(=) 사이는 붙여 써요")).toBeVisible();

    // 값이 너무 짧음 → 거부 (같은 안내 문구)
    await input.fill("KMA_SERVICE_KEY=" + "a".repeat(15));
    await runBtn.click();
    await expect(page.getByText("인증키가 너무 짧아요")).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), KMA_KEY)).toBeNull();

    // 한/영 키를 안 누르고 친 값·이름 → 저장하지 않고 한/영 키를 짚는다
    await input.fill("KMA_SERVICE_KEY=" + "ㅋ".repeat(40));
    await runBtn.click();
    await expect(page.getByText("인증키에 한글이 섞였어요. 한/영 키를 누르고 다시 써요.")).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), KMA_KEY)).toBeNull();
    await input.fill("ㅏㅡㅁ_ㄴㄷㄱ퍋ㄷ_ㅏ됴=TESTKEY1234567890ABCDEF");
    await runBtn.click();
    await expect(page.getByText("이름이 한 글자라도 다르면 값을 못 찾아요", { exact: false })).toContainText("한/영 키를 누르고 다시 써요.");

    // 이름 오타 → **통과시키면 안 된다.** 4회차에서 고친 「시킨 대로 고치면 통과하며 깨진 값이
    // 저장」 루프가 길이 휴리스틱만으로는 절반밖에 안 막혔다(재검증에서 재현). 세 형태를 못박는다.
    const realKey = "Xk9pQ2v7Lm4Rt8Ns1Wb6Ye3Zh0Ac5Df2Gj9Kl4Mn7Pq0Rs3Tu6Vw9Xyz==";
    await input.fill(`KMA_SERVICEe_KEY=${realKey}`);
    await runBtn.click();
    // 대문자로 고치라는 엉뚱한 안내가 아니라, 이름이 다르다는 사실을 짚어야 한다
    await expect(page.getByText("이름이 한 글자라도 다르면 값을 못 찾아요")).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), KMA_KEY)).toBeNull();

    // 그 안내를 따라 앞에 이름을 덧붙인 줄 → 통과하면 안 된다 (깨진 값이 저장되던 자리)
    await input.fill(`KMA_SERVICE_KEY=KMA_SERVICEe_KEY=${realKey}`);
    await runBtn.click();
    await expect(page.getByText("값 자리에 이름이 한 번 더 들어갔어요")).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), KMA_KEY)).toBeNull();

    // 같은 이름을 두 번 쓴 줄도 마찬가지
    await input.fill(`KMA_SERVICE_KEY=KMA_SERVICE_KEY=${realKey}`);
    await runBtn.click();
    await expect(page.getByText("값 자리에 이름이 한 번 더 들어갔어요")).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), KMA_KEY)).toBeNull();

    // 반대 방향 — 끝에 base64 패딩(==)이 붙은 **진짜 키 형태**는 그대로 통과해야 한다
    await input.fill(`KMA_SERVICE_KEY=${realKey}`);
    await runBtn.click();
    await expect(page.getByText(".env.local 저장됨")).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), KMA_KEY)).toBe(realKey);
    await page.getByRole("button", { name: "다시 쓰기" }).click();

    // 이름·값이 모두 맞으면 저장(약 1초 연출) 후 게이트 해제 — 저장되는 것은 값뿐이다
    const validKey = "TESTKEY1234567890ABCDEF";
    await input.fill(`KMA_SERVICE_KEY=${validKey}`);
    await runBtn.click();
    await expect(page.getByText(".env.local 저장됨")).toBeVisible();
    // 방별 localStorage에 키 저장 확인
    expect(await page.evaluate((k) => localStorage.getItem(k), KMA_KEY)).toBe(validKey);
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();

    // 위저드 3단계 — 실황: 켜짐 배지 + 실제 호출 버튼 활성 (클릭 안 함 — 실제 KMA 호출 금지)
    await expect(
      page.getByRole("heading", { name: "진짜 날씨 받아오기" })
    ).toBeVisible();
    // 노란 칸은 키가 주소에 들어가는 모습, 실제 요청은 수업 서버 키 — 학생 키로 연 것처럼 말하지 않는다
    await expect(page.getByText("인증키가 요청 주소에 이렇게 들어가요")).toBeVisible();
    await expect(page.getByText("실제 요청은 수업 서버의 인증키로 보내요.", { exact: false })).toBeVisible();
    await expect(page.getByText("내 열쇠가 이 문을 열었어요")).toHaveCount(0);
    await expect(page.getByText("켜짐")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "내 위치 날씨 가져오기" })
    ).toBeEnabled();

    // STEP 1 「한 걸음 더」(요청 URL 해부 · 응답 원문 보기)는 2026-10-21 수업 길이로 껐다(STEP1_DEEP_DIVE)
    await expect(page.getByText("요청 URL 해부", { exact: false })).toHaveCount(0);
    await expect(page.getByText("응답 원문 보기", { exact: false })).toHaveCount(0);

    // 새로고침해도 하던 단계(실황)에서 이어진다
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "진짜 날씨 받아오기" })
    ).toBeVisible();
  });

  // 모드를 바꾸면 모델·기록이 지워지니 STEP 2 연결도 풀린다(허브 4/4·「STEP 2 끝」이 모델 없이 남지 않게)
  // 내 위치로 받은 지역 이름(OpenStreetMap)에만 출처 줄(A060), 허브 진단 표에서 구간 판정의 신뢰도는 「-」(A066)
  test("2c. STEP 1 ③ OSM 출처 줄은 내 위치 지역 이름에만 · 허브 구간 판정 신뢰도는 「-」", async ({ page }) => {
    await lockRoom(page, "12");
    const seed = (region: string) =>
      page.evaluate(
        ([state, r]) => {
          const now = new Date().toISOString();
          localStorage.setItem("dg_wizard:weather:12", JSON.stringify({ i: 2, done: ["guide", "editor"] }));
          localStorage.setItem(
            "dg_sim_state:12",
            JSON.stringify({
              ...(state as object),
              weather_cache: [{ id: 1, created_at: now, region: r, temp: 21, sky: "맑음" }],
              diagnoses: [{ id: 2, created_at: now, crop: "딸기", label: "반쯤 익음~다 익음 사이 · 익음 정도 72%", confidence: 61 }],
            })
          );
        },
        [seededState(), region] as const
      );
    const osm = page.getByText("지역 이름 © OpenStreetMap 기여자");
    await page.goto("/control/weather");
    await seed("서울특별시");
    await page.reload();
    await expect(page.getByText("서울특별시 21°C", { exact: false })).toBeVisible();
    await expect(osm).toBeVisible();
    await seed("서울");
    await page.reload();
    await expect(page.getByText("서울 21°C", { exact: false })).toBeVisible();
    await expect(osm).toHaveCount(0);

    await page.goto("/control");
    const row = page.locator("tr", { hasText: "반쯤 익음~다 익음 사이" });
    await expect(row).toBeVisible();
    await expect(row).not.toContainText("61%");
    await expect(row.getByRole("cell", { name: "-", exact: true })).toHaveCount(1);
  });

  // 잎·딸기 모델은 모드마다 따로 저장된다 — 모드를 바꿔도 모델·STEP 2 완료·실험 기록이 그대로 남는다
  test("STEP 2 모드 전환 — 저장된 모델·완료·기록은 그대로 남는다", async ({ page }) => {
    await lockRoom(page);
    await page.addInitScript(
      ([key, state]) => localStorage.setItem(key as string, JSON.stringify(state)),
      [STATE_KEY, seededState()] as const
    );
    await page.goto("/control/yolo");
    const ripe = page.getByRole("button", { name: "딸기 익음 (3단계)", exact: true });
    await expect(ripe).toBeEnabled({ timeout: 90_000 });
    let asked = false;
    page.once("dialog", (d) => {
      asked = true;
      return d.accept();
    });
    await ripe.click();
    await expect(ripe).toHaveAttribute("aria-pressed", "true");
    expect(asked).toBe(false); // 불러온 사진이 없으면 묻지 않는다
    const s = await readState(page);
    expect(s.stations.yolo.active).toBe(true);
    expect(s.yolo_runs).toHaveLength(1);
    expect(s.diagnoses).toHaveLength(1);
    expect(await page.evaluate(() => localStorage.getItem("dg_yolo_task:1"))).toBe("ripeness");
  });

  // 사진·학습은 메모리라 새로고침하면 사라진다. 위저드 ✓·칩은 저장분이 아니라 실제 데이터를 따른다: 사진이 없으면 ① 로 돌아가고
  // ②~ 칩이 잠겨 「4단계 학습」으로 건너뛰어 내 사진 없이 학습하지 못한다(준호 M3). 이 모드의 모델이 저장돼 있으면 카메라 판정 자리는 남고,
  // 이 모드 카메라 판정만 했으면 남은 다른 모드로 바로 갈 수 있다(H5)
  test("STEP 2 위저드 ✓·열림은 실제 데이터를 따른다 · 잎 카메라 판정만 했으면 딸기 익음 모드도 해 보기(선택)", async ({ page }) => {
    test.setTimeout(180_000);
    await lockRoom(page);
    await page.goto("/control/yolo");
    const seedWizard = (wiz: object, meta: boolean) =>
      page.evaluate(([w, m]) => {
        localStorage.setItem("dg_wizard:yolo:1", JSON.stringify(w));
        if (m)
          localStorage.setItem("dg_model_meta_leaf:1", JSON.stringify({
            task: "leaf", classNames: ["건강한 잎", "병해 잎"], accuracy: 90, samples: 80, epochs: 15,
            savedAt: "2026-10-22T00:00:00Z", scope: { centroids: [], threshold: -1 },
          }));
      }, [wiz, meta] as const);

    // ⑤ 에서 새로고침한 것처럼: ①~④ ✓ 가 남아 있어도 사진이 없으니 ① 로, ✓ 는 풀리고 ②~ 칩은 잠긴다
    await seedWizard({ i: 4, done: ["samples", "webcam", "holdout", "train"] }, false);
    await page.reload();
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({ timeout: 120_000 });
    await expect(page.getByRole("heading", { name: "견본 데이터 불러오기" })).toBeVisible();
    await expect(page.getByRole("button", { name: "2단계 내 사진 찍기" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "4단계 학습" })).toBeDisabled();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("dg_wizard:yolo:1")!))).toEqual({ i: 0, done: [] });

    // 잎 모델을 저장해 둔 채 카메라 판정에서 새로고침: 그 자리는 남고 ✓ 는 풀린다. 잎 카메라 판정만 했으니 딸기 모드로 가는 단추
    await seedWizard({ i: 9, done: ["samples", "webcam", "holdout", "train", "eval", "quality", "threshold", "diagnose", "bias"] }, true);
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ stations: { yolo: { active: false, payload: { accuracy: 90 } } } })), STATE_KEY);
    await page.reload();
    await expect(page.getByRole("heading", { name: "카메라로 판정하기" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("웹캠 한 장을 잎 모델이 판정해요")).toBeVisible();
    await expect(page.getByRole("button", { name: "2단계 내 사진 찍기" }).locator("svg")).toHaveCount(0);
    await expect(page.getByText("잎 질병 모드를 마쳤어요. STEP 2를 마쳤어요.")).toBeVisible();
    const goRipe = page.getByRole("button", { name: "딸기 익음 모드도 해 보기(선택)" });
    let asked = false;
    page.once("dialog", (d) => {
      asked = true;
      return d.dismiss();
    });
    await goRipe.click();
    await expect(page.getByRole("button", { name: "딸기 익음 (3단계)", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: "견본 데이터 불러오기" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    expect(asked).toBe(false); // 저장할 작업이 없으면 묻지 않는다
  });

  // 저장 안 한 작업(불러온·찍은 사진, 학습)이 있을 때만 모드 전환·앱 안 링크·새로고침을 묻는다(H3). 모드 전환은 저장 모델이 있으면 그것부터 말한다(H5)
  test("STEP 2 저장 안 한 사진이 있으면 모드 전환·링크 이동·브라우저 뒤로·새로고침 때 묻고, 저장 모델이 있으면 그것부터 말한다", async ({ page }) => {
    test.setTimeout(240_000);
    await lockRoom(page);
    await page.addInitScript(() =>
      localStorage.setItem("dg_model_meta_leaf:1", JSON.stringify({
        task: "leaf", classNames: ["건강한 잎", "병해 잎"], accuracy: 90, samples: 80, epochs: 15,
        savedAt: "2026-10-22T00:00:00Z", scope: { centroids: [], threshold: -1 },
      }))
    );
    const dialogs: string[] = [];
    let accept = false;
    page.on("dialog", (d) => {
      dialogs.push(`${d.type()}|${d.message()}`);
      return accept ? d.accept() : d.dismiss();
    });
    const nextDialog = async () => {
      await expect.poll(() => dialogs.length).toBeGreaterThan(0);
      return dialogs.shift();
    };
    await page.goto("/control"); // 허브 링크로 들어온다(같은 문서 안 이동이라 「뒤로」는 beforeunload 가 아니라 popstate)
    await page.locator('a[href="/control/yolo"]').first().click();
    await expect(page).toHaveURL(/\/control\/yolo$/);
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({ timeout: 120_000 });
    await page.locator('input[type="file"]').first().setInputFiles("public/train-samples/healthy/healthy_01.jpg");
    await expect(page.getByText("1장", { exact: true })).toBeVisible({ timeout: 120_000 });

    const ripe = page.getByRole("button", { name: "딸기 익음 (3단계)", exact: true });
    await ripe.click();
    expect(await nextDialog()).toBe("confirm|잎 모델은 저장돼 있어요.\n모드를 바꾸면 불러온 사진과 학습 화면이 지워져요. 바꿀까요?");
    await expect(ripe).toHaveAttribute("aria-pressed", "false");

    await page.getByRole("link", { name: "‹ 뒤로" }).click();
    expect(await nextDialog()).toBe("confirm|페이지를 나가면 불러온 사진과 학습 화면이 지워져요. 저장된 모델은 남아요. 나갈까요?");
    await expect(page).toHaveURL(/\/control\/yolo$/);
    await expect(page.getByText("1장", { exact: true })).toBeVisible();

    // 브라우저 「뒤로」(popstate)도 같은 말로 묻는다(C6). 취소하면 그 자리에 사진 그대로
    await page.goBack();
    expect(await nextDialog()).toBe("confirm|페이지를 나가면 불러온 사진과 학습 화면이 지워져요. 저장된 모델은 남아요. 나갈까요?");
    await expect(page).toHaveURL(/\/control\/yolo$/);
    await expect(page.getByText("1장", { exact: true })).toBeVisible();

    accept = true;
    await page.reload();
    expect(await nextDialog()).toMatch(/^beforeunload\|/);
    // 새로고침으로 사진이 사라져 저장할 것이 없으니 이제는 묻지 않고 나간다
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({ timeout: 120_000 });
    await page.getByRole("link", { name: "‹ 뒤로" }).click();
    await expect(page).toHaveURL(/\/control$/);
    expect(dialogs).toEqual([]);

    // 「뒤로」에서 확인하면 나간다. beforeunload 로 또 묻지 않는다
    await page.locator('a[href="/control/yolo"]').first().click();
    await expect(page).toHaveURL(/\/control\/yolo$/);
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({ timeout: 120_000 });
    await page.locator('input[type="file"]').first().setInputFiles("public/train-samples/healthy/healthy_01.jpg");
    await expect(page.getByText("1장", { exact: true })).toBeVisible({ timeout: 120_000 });
    await page.goBack();
    expect(await nextDialog()).toBe("confirm|페이지를 나가면 불러온 사진과 학습 화면이 지워져요. 저장된 모델은 남아요. 나갈까요?");
    await expect(page).toHaveURL(/\/control$/);
    expect(dialogs).toEqual([]);
  });

  // 카메라 판정은 지금 모드의 모델만 쓴다(그 모드 모델만 있으면 열린다). 어느 모드든 카메라 판정을 하면 STEP 2 완료이고
  // 모드마다 「마침」은 따로 보인다(2026-10-30). camera_frames 에는 판정마다 한 줄, 파일 이름 끝에 모드. 학습 범위(lib/trainer.ts ModelScope): 익음 모델은 잎 사진처럼
  // 학습한 사진들과 너무 다른 사진을 신뢰도와 상관없이 판단보류로 돌리고 익음 정도도 보이지 않는다(2026-10-18 잎 사진이 「다 익음 97%」로 판정됐던 회귀).
  test("STEP 2 카메라 판정은 지금 모드 모델만 · 모드마다 따로 마침(한 모드만 해도 STEP 2 완료) · 딸기 모델은 잎 사진을 판정하지 않는다", async ({ page }) => {
    test.setTimeout(420_000);
    // 카메라에는 window.__camSrc 사진을 흘려보낸다(처음은 견본에 없는 AI Hub 건강한 잎). 앱은 가운데 정사각형을 자른다
    await page.addInitScript(() => {
      const w = window as unknown as { __camSrc: string };
      w.__camSrc = "/train-samples/bias_test/leaf_01.jpg";
      navigator.mediaDevices.getUserMedia = async () => {
        const c = document.createElement("canvas");
        c.width = 640;
        c.height = 480;
        const ctx = c.getContext("2d")!;
        const img = new Image();
        let cur = "";
        const draw = async () => {
          if (cur !== w.__camSrc) {
            cur = w.__camSrc;
            img.src = cur;
            await img.decode().catch(() => undefined);
          }
          ctx.drawImage(img, 80, 0, 480, 480);
        };
        await draw();
        setInterval(draw, 100);
        return c.captureStream(10);
      };
    });
    await lockRoom(page);
    await page.goto("/control/yolo");
    const next = page.getByRole("button", { name: "다음 ›" });
    const loadAll = async (names: string[]) => {
      for (const name of names) {
        const load = page.getByRole("button", { name: name + " 견본 불러오기", exact: true });
        await expect(load).toBeEnabled({ timeout: 90_000 });
        await load.click();
        await expect(load).toHaveAccessibleDescription("견본 불러오기 완료", { timeout: 180_000 });
      }
      await next.click();
    };
    const trainAndGrade = async () => {
      await next.click();
      await next.click();
      await page.locator("#yolo-config-cell").fill('config = {"epochs": 15, "learning_rate": 0.001}');
      await page.getByRole("button", { name: "실행", exact: true }).click();
      await expect(page.getByRole("button", { name: "다시 실행", exact: true })).toBeVisible({ timeout: 120_000 });
      await next.click();
      await page.getByRole("button", { name: "시험 채점 시작" }).click();
      await expect(page.getByRole("button", { name: "다시 채점하기" })).toBeVisible({ timeout: 60_000 });
    };

    // 잎: 견본 → 내 모종 4장(진짜 잎이라 학습에 들어간다) → ③ → ④ → ⑤. ⑤ 만으로는 STEP 2 완료가 아니다
    const toCamera = page.getByRole("button", { name: "카메라 판정하기 ›" });
    const shoot = page.getByRole("button", { name: "촬영 · 판정" });
    await loadAll(["건강한 잎", "병해 잎"]);
    await page.getByRole("button", { name: "웹캠 켜기" }).click();
    const shootLeaf = page.getByRole("button", { name: /건강한 잎으로 캡처$/ });
    for (let i = 1; i <= 4; i++) {
      await expect(shootLeaf).toBeEnabled({ timeout: 60_000 });
      await shootLeaf.click();
      await expect(page.getByText(`건강한 잎 ${i}/4`)).toBeVisible({ timeout: 60_000 });
    }
    await trainAndGrade();
    await expect(page.locator("#model-status-leaf")).toHaveText(/^모델 [\d.]+%$/);
    await expect(page.locator("#model-status-ripeness")).toHaveText("모델 없음");
    expect((await readState(page)).stations.yolo.active).toBe(false);
    await expect(toCamera).toHaveCount(0); // 잎은 ⑨ 다음이 카메라 판정

    // 잎 모델만 저장한 채 ⑩ 으로(⑥~⑨ 실험은 다른 시험이 본다): 딸기 모델 없이도 잎 카메라 판정이 열린다
    await page.evaluate(() => localStorage.setItem("dg_wizard:yolo:1", JSON.stringify({ i: 9, done: [] })));
    await page.reload();
    await expect(page.getByRole("heading", { name: "카메라로 판정하기" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("웹캠 한 장을 잎 모델이 판정해요")).toBeVisible();
    await page.getByRole("button", { name: "웹캠 켜기" }).click();
    await expect(shoot).toBeEnabled({ timeout: 60_000 });
    await shoot.click();
    await expect(page.getByText("잎 질병 모드를 마쳤어요. STEP 2를 마쳤어요.")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("#model-status-leaf")).toHaveText(/^모델 [\d.]+% · 마침$/);
    let s = await readState(page);
    expect(s.camera_frames).toHaveLength(1);
    expect(s.camera_frames[0].note).not.toContain("익음");
    expect(s.camera_frames[0].file).toMatch(/^frame_\d{4}_leaf\.jpg$/);
    expect(s.stations.yolo.active).toBe(true); // 모드마다 따로 마친다 — 잎만 판정해도 STEP 2 완료
    expect(typeof s.stations.yolo.payload.accuracy).toBe("number");
    expect(s.stations.yolo.payload.ripenessAccuracy).toBeUndefined();
    await expect(page.getByText("잎 질병 모델", { exact: true })).toBeVisible();
    await expect(page.getByText("딸기 익음 모델", { exact: true })).toHaveCount(0);

    // 남은 딸기 모드로 — 저장할 작업이 없으니 묻지 않고, 잎 모델은 남는다
    let asked = "";
    page.once("dialog", (d) => {
      asked = d.message();
      return d.accept();
    });
    await page.getByRole("button", { name: "딸기 익음 모드도 해 보기(선택)" }).click();
    await expect(page.getByRole("button", { name: "딸기 익음 (3단계)", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: "견본 데이터 불러오기" })).toBeVisible();
    expect(asked).toBe("");
    await expect(page.locator("#model-status-leaf")).toHaveText(/^모델 [\d.]+% · 마침$/, { timeout: 90_000 });
    // 딸기: 견본 → ②(선택이라 찍지 않고 넘어감) → ③ → ④ → ⑤ → 바로 카메라 판정(데이터 실험 없음)
    await loadAll(["덜 익음", "반쯤 익음", "다 익음"]);
    await passWebcamStep(page);
    await trainAndGrade();
    // 딸기 모델이 저장되면 딸기 ⑤ 의 다음 버튼이 「카메라 판정하기 ›」. 새로고침으로 ⑤ 채점 화면이 사라져도 열려 있다
    await expect(toCamera).toBeEnabled();
    await expect(next).toHaveCount(0);
    page.once("dialog", (d) => d.accept()); // 새로고침 확인(불러온 사진이 지워져요)
    await page.reload();
    await expect(page.getByRole("heading", { name: "시험 평가(홀드아웃)" })).toBeVisible({ timeout: 60_000 });
    await expect(toCamera).toBeEnabled({ timeout: 90_000 });
    await toCamera.click();
    await expect(page.getByRole("heading", { name: "카메라로 판정하기" })).toBeVisible();
    await expect(page.getByRole("button", { name: "6단계 카메라 판정" })).toHaveAttribute("aria-current", "step");
    await expect(page.getByText("웹캠 한 장을 딸기 모델이 판정해요")).toBeVisible();
    const meta = await page.evaluate((room) => [
      JSON.parse(localStorage.getItem("dg_model_meta_leaf:" + room)!),
      JSON.parse(localStorage.getItem("dg_model_meta_ripeness:" + room)!),
    ], ROOM);
    expect(meta[0].task).toBe("leaf");
    expect(meta[1].task).toBe("ripeness");
    expect(meta[1].classNames).toEqual(["덜 익음", "반쯤 익음", "다 익음"]);
    expect(await page.evaluate(() => localStorage.getItem("dg_leaf_model_meta:1"))).toBeNull();

    // 잎 사진 한 장: 딸기 모델만 판정하고 학습 범위 밖 → 딸기 모드도 따로 마침
    await page.getByRole("button", { name: "웹캠 켜기" }).click();
    await expect(shoot).toBeEnabled({ timeout: 60_000 });
    await shoot.click();
    await expect(page.getByText("딸기 익음 모드를 마쳤어요. STEP 2를 마쳤어요.")).toBeVisible({ timeout: 60_000 });
    s = await readState(page);
    expect(s.camera_frames).toHaveLength(2);
    expect(s.camera_frames[1].file).toMatch(/_ripeness\.jpg$/);
    await expect(page.getByRole("cell", { name: s.camera_frames[0].file })).toHaveCount(0); // 이 화면 표는 지금 모드 줄만
    expect(s.camera_frames[1].note).toBe("판단보류 · 학습 범위 밖");
    await expect(page.getByText("학습한 사진들과 많이 달라 판단하지 않았어요.")).toBeVisible(); // 학습 범위 밖의 뜻(M3)
    await expect(page.getByText("잎 질병 모델", { exact: true })).toHaveCount(0);
    expect(s.stations.yolo.active).toBe(true);
    expect(s.stations.yolo.payload.accuracy).toBe(meta[0].accuracy);
    expect(s.stations.yolo.payload.ripenessAccuracy).toBe(meta[1].accuracy);
    await expect(page.locator("dd").getByText(/익음 점수 \d+점/)).toHaveCount(0);
    await expect(page.getByText("딸기 익음 모드에서도", { exact: false })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "STEP 2 끝 · STEP 3로 ›" })).toHaveAttribute("href", "/control/sensor"); // 딸기 익음은 부가 활동 — 바로 STEP 3

    // 딸기 사진 한 장: 단계로 판정하면 익음 정도가 붙고, 판단보류(신뢰도 미달·학습 범위 밖)면 익음 정도가 없다
    await page.evaluate(() => ((window as unknown as { __camSrc: string }).__camSrc = "/train-samples/ripe/ripe_01.jpg"));
    await page.waitForTimeout(500);
    await shoot.click();
    await expect.poll(async () => (await readState(page)).camera_frames.length, { timeout: 60_000 }).toBe(3);
    s = await readState(page);
    const ripeNote: string = s.camera_frames[2].note;
    expect(ripeNote).toMatch(/^((덜 익음|반쯤 익음|다 익음) [\d.]+% · 익음 점수 \d+점|(덜 익음~반쯤 익음|반쯤 익음~다 익음) 사이 · 익음 점수 \d+점|판단보류 [\d.]+%|판단보류 · 학습 범위 밖)$/);
    if (ripeNote.startsWith("판단보류")) await expect(page.locator("dd").getByText(/익음 점수 \d+점/)).toHaveCount(0);
    else await expect(page.locator("dd").getByText(/익음 점수 \d+점/)).toBeVisible();
  });

  // ② 촬영 거르기(captureGate): 견본과 너무 다른 사진은 학습에 넣지 않고 다시 찍게 하고, 연속 5번 막히면
  // 수업이 멈추지 않게 견본으로 이어 간다(막힌 사진은 끝까지 안 들어간다)
  test("② 견본과 너무 다른 사진(가짜 카메라 화면)은 학습에 넣지 않고, ② 는 선택이라 찍지 않아도 다음이 열린다", async ({ page }) => {
    test.setTimeout(360_000);
    await lockRoom(page);
    await page.goto("/control/yolo");
    for (const name of ["건강한 잎", "병해 잎"]) {
      const load = page.getByRole("button", { name: name + " 견본 불러오기", exact: true });
      await expect(load).toBeEnabled({ timeout: 90_000 });
      await load.click();
      await expect(load).toHaveAccessibleDescription("견본 불러오기 완료", { timeout: 180_000 });
    }
    const next = page.getByRole("button", { name: "다음 ›" });
    await next.click();
    await page.getByRole("button", { name: "웹캠 켜기" }).click();
    const shot = page.getByRole("button", { name: /건강한 잎으로 캡처$/ });
    for (let i = 1; i <= 5; i++) {
      await expect(shot).toBeEnabled({ timeout: 60_000 });
      await shot.click();
      if (i < 5) {
        await expect(page.getByText("잎이 화면을 채우게 다시 찍어요.")).toBeVisible({ timeout: 60_000 });
        await expect(next).toBeEnabled(); // ② 는 선택 — 찍지 않아도 다음으로 간다
      }
    }
    await expect(page.getByText("견본 사진으로 이어서 하고, 선생님께 알려 주세요.")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("건강한 잎 0/4")).toBeVisible();
    await expect(page.getByText("건강한 잎 100장", { exact: false })).toBeVisible();
    await expect(next).toBeEnabled();
    // ② 는 선택이라 ① 을 마쳤으면 ✓ (2026-10-30). ① 도 ✓
    await next.click();
    await expect(page.getByRole("heading", { name: "시험 문제 고르기" })).toBeVisible();
    await expect(page.getByRole("button", { name: "2단계 내 사진 찍기" }).locator("svg")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "1단계 견본 데이터" }).locator("svg")).toHaveCount(1);
  });

  test("② 견본과 닮은 사진(견본에 없는 딸기 잎)은 학습 데이터에 들어간다 · 잎 모드도 건강·병해를 골라 찍는다", async ({ page }) => {
    test.setTimeout(360_000);
    // 카메라 대신 ⑨ 시험용 건강한 잎(견본이 아닌 AI Hub 사진)을 흘려보낸다 — 앱은 가운데 정사각형을 자른다
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const img = new Image();
        img.src = "/train-samples/bias_test/leaf_01.jpg";
        await img.decode();
        const c = document.createElement("canvas");
        c.width = 640;
        c.height = 480;
        const ctx = c.getContext("2d")!;
        const draw = () => ctx.drawImage(img, 80, 0, 480, 480);
        draw();
        setInterval(draw, 100);
        return c.captureStream(10);
      };
    });
    await lockRoom(page);
    await page.goto("/control/yolo");
    for (const name of ["건강한 잎", "병해 잎"]) {
      const load = page.getByRole("button", { name: name + " 견본 불러오기", exact: true });
      await expect(load).toBeEnabled({ timeout: 90_000 });
      await load.click();
      await expect(load).toHaveAccessibleDescription("견본 불러오기 완료", { timeout: 180_000 });
    }
    await page.getByRole("button", { name: "다음 ›" }).click();
    await page.getByRole("button", { name: "웹캠 켜기" }).click();
    const shot = page.getByRole("button", { name: /건강한 잎으로 캡처$/ });
    await expect(shot).toBeEnabled({ timeout: 60_000 });
    await shot.click();
    await expect(page.getByText("건강한 잎 1/4")).toBeVisible({ timeout: 60_000 });
    // 잎 모드도 클래스를 골라 찍는다(2026-11-03) — 같은 잎을 병해 잎으로 찍으면 병해 잎 칸에 들어간다
    await page.getByRole("button", { name: /병해 잎으로 캡처$/ }).click();
    await expect(page.getByText("병해 잎 1/4")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("잎이 화면을 채우게 다시 찍어요.")).toHaveCount(0);
  });

  // 카메라가 막힌 자리(견본만 학습)는 견본 시험 사진의 14%가 범위 밖으로 걸렸다(익음 모드 측정). 견본에서 뗀 시험 사진은 학습 사진과
  // 같은 데이터라 ⑧ 무작위 진단이 「학습 범위 밖」 보류를 내지 않아야 한다(업로드·웹캠 사진은 계속 거른다).
  // ⑧ 진단은 이제 잎 모드에만 있어(딸기는 ⑤ 뒤 바로 카메라 판정) 잎 모드로 같은 길(predictEmbedding skipScope)을 본다
  test("견본 시험 사진은 범위 검사를 건너뛴다 (카메라 막힘, 잎 ⑧ 진단)", async ({ page }) => {
    test.setTimeout(420_000);
    await lockRoom(page);
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
    });
    await page.goto("/control/yolo");
    for (const name of ["건강한 잎", "병해 잎"]) {
      const load = page.getByRole("button", { name: name + " 견본 불러오기", exact: true });
      await expect(load).toBeEnabled({ timeout: 90_000 });
      await load.click();
      await expect(load).toHaveAccessibleDescription("견본 불러오기 완료", { timeout: 180_000 });
    }
    const next = page.getByRole("button", { name: "다음 ›" });
    await next.click();
    await page.getByRole("button", { name: "웹캠 켜기" }).click();
    await expect(next).toBeEnabled({ timeout: 30_000 });
    await next.click();
    await next.click();
    await page.locator("#yolo-config-cell").fill('config = {"epochs": 15, "learning_rate": 0.001}');
    await page.getByRole("button", { name: "실행", exact: true }).click();
    await expect(page.getByRole("button", { name: "다시 실행", exact: true })).toBeVisible({ timeout: 120_000 });
    await next.click();
    await page.getByRole("button", { name: "시험 채점 시작" }).click();
    await expect(page.getByRole("button", { name: "다시 채점하기" })).toBeVisible({ timeout: 60_000 });
    await next.click();
    await page.getByRole("button", { name: /실험 ①-A 시작/ }).click();
    await expect(next).toBeEnabled({ timeout: 120_000 });
    await next.click();
    await page.getByLabel("판단보류 기준 신뢰도 (50~95%)").press("End");
    await next.click();
    // 웹캠이 막힌 자리: 카메라 진단은 이유만 말하고, 데이터 사진 진단으로 ⑨ 까지 간다
    const denied = page.getByText("카메라 권한이 막혀 웹캠을 열 수 없어요. 선생님께 알려 주세요.");
    await expect(denied).toBeVisible();
    await page.getByRole("button", { name: "웹캠 다시 켜기" }).click();
    await expect(denied).toBeVisible();
    await expect(page.getByRole("button", { name: "카메라로 진단하기" })).toHaveCount(0);
    for (let i = 1; i <= 15; i++) {
      await page.getByRole("button", { name: "시험 사진 한 장 진단하기", exact: true }).click();
      await expect.poll(async () => (await readState(page)).diagnoses.length).toBe(i);
    }
    const labels: string[] = (await readState(page)).diagnoses.map((d: { label: string }) => d.label);
    expect(labels.filter((l) => l.includes("학습 범위 밖"))).toEqual([]);
    await next.click();
    await expect(page.getByRole("heading", { name: "데이터 편향 찾기" })).toBeVisible();
  });

  // F1 은 2TP÷(2TP+FP+FN): tp 가 0 이고 fp·fn 이 있으면 0%(예전 식 2PR÷(P+R)은 0÷0 이라 「NaN%」가 떴다).
  // 카메라가 막힌 자리의 「견본 사진으로 판정」은 ⑤ 시험 사진에서 고른다(학습 사진이면 외운 답이 실력처럼 보인다) — manifest 를 다시 안 읽는다
  test("STEP 2 F1 은 tp 0 이면 0% · 카메라가 막힌 자리의 견본 판정은 ⑤ 시험 사진에서 고른다", async ({ page }) => {
    test.setTimeout(420_000);
    await lockRoom(page);
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
    });
    let manifestReads = 0;
    await page.route("**/train-samples/manifest.json", (route) => {
      manifestReads++;
      return route.continue();
    });
    await page.goto("/control/yolo");
    for (const name of ["건강한 잎", "병해 잎"]) {
      const load = page.getByRole("button", { name: name + " 견본 불러오기", exact: true });
      await expect(load).toBeEnabled({ timeout: 90_000 });
      await load.click();
      await expect(load).toHaveAccessibleDescription("견본 불러오기 완료", { timeout: 180_000 });
    }
    const next = page.getByRole("button", { name: "다음 ›" });
    await next.click();
    await page.getByRole("button", { name: "웹캠 켜기" }).click();
    await expect(next).toBeEnabled({ timeout: 30_000 });
    await next.click();
    await next.click();
    await page.locator("#yolo-config-cell").fill('config = {"epochs": 15, "learning_rate": 0.001}');
    await page.getByRole("button", { name: "실행", exact: true }).click();
    await expect(page.getByRole("button", { name: "다시 실행", exact: true })).toBeVisible({ timeout: 120_000 });
    await next.click();
    await page.getByRole("button", { name: "시험 채점 시작" }).click();
    await expect(page.getByRole("button", { name: "다시 채점하기" })).toBeVisible({ timeout: 60_000 });

    // 혼동행렬을 tp 0 · fp 3 · fn 2 로 바꿔 넣는다(다른 탭이 바꾼 것처럼 storage 이벤트로 알린다)
    await page.evaluate((key) => {
      const s = JSON.parse(localStorage.getItem(key)!);
      s.yolo_tests = [
        ...Array(3).fill({ truth: "건강", pred: "병" }),
        ...Array(2).fill({ truth: "병", pred: "건강" }),
        ...Array(5).fill({ truth: "건강", pred: "건강" }),
      ];
      const v = JSON.stringify(s);
      localStorage.setItem(key, v);
      window.dispatchEvent(new StorageEvent("storage", { key, newValue: v }));
    }, STATE_KEY);
    await expect(page.getByText("# 내 결과: tp = 0, fp = 3")).toBeVisible();
    const runIn = (cellId: string) =>
      page.locator(`#${cellId}`).locator("xpath=ancestor::div[1]/parent::div").getByRole("button", { name: "실행", exact: true });
    await page.locator("#yolo-precision-cell").fill("precision = tp / (tp + fp)");
    await runIn("yolo-precision-cell").click();
    await page.locator("#yolo-recall-cell").fill("recall = tp / (tp + fn)");
    await runIn("yolo-recall-cell").click();
    await page.locator("#yolo-f1-cell").fill("f1 = 2 * precision * recall / (precision + recall)");
    await runIn("yolo-f1-cell").click();
    // 학생 식은 tp 0 이면 0÷0 이라, 0%로 보는 까닭을 함께 말한다
    await expect(page.getByText("f1 = 0%: 진짜 병해를 하나도 못 찾았어요. 위 식은 0÷0이 되어 값이 안 나오지만, 이럴 때 F1은 0%로 봐요.")).toBeVisible();
    await expect(page.getByText("f1 = NaN", { exact: false })).toHaveCount(0);

    // ⑩ 카메라 판정까지 새로고침 없이 간다(시험 묶음은 메모리에만 있다). 웹캠이 막혀 견본 사진으로 판정 —
    //   시험 사진에서 고르므로 manifest 를 다시 읽지 않는다
    await next.click();
    await page.getByRole("button", { name: /실험 ①-A 시작/ }).click();
    await expect(next).toBeEnabled({ timeout: 120_000 });
    await next.click();
    await page.getByLabel("판단보류 기준 신뢰도 (50~95%)").press("End");
    await next.click();
    await next.click();
    await expect(page.getByRole("heading", { name: "데이터 편향 찾기" })).toBeVisible();
    await page.getByRole("button", { name: "카메라 판정하기 ›" }).click();
    await expect(page.getByRole("heading", { name: "카메라로 판정하기" })).toBeVisible();
    await page.getByRole("button", { name: "웹캠 켜기" }).click();
    const fromSample = page.getByRole("button", { name: "견본 사진으로 판정" });
    await expect(fromSample).toBeEnabled({ timeout: 60_000 });
    manifestReads = 0;
    await fromSample.click();
    await expect.poll(async () => (await readState(page)).camera_frames.length, { timeout: 60_000 }).toBe(1);
    await expect(page.getByRole("img", { name: "방금 판정한 사진" })).toBeVisible();
    expect(manifestReads).toBe(0);
  });

  test("딸기 익음 모드: 3단계 학습·평가, 데이터 실험 없이 카메라 판정으로 · 딸기만 판정해도 STEP 2 완료", async ({ page }) => {
    test.setTimeout(420_000);
    await lockRoom(page);
    const leaderboardConfigured = await hasLeaderboardDatabase(page);
    if (!leaderboardConfigured) test.info().annotations.push({ type: "skip assertion", description: "DB 미설정: 익음 리더보드 요청 0건 검증 생략. 잎 경로도 요청하지 않는 환경이에요." });
    const scoreRequests: string[] = [];
    await page.route(/\/api\/score|\/rest\/v1\/room_scores/, (route) => {
      scoreRequests.push(route.request().url());
      return route.fulfill({ json: { posted: true } });
    });
    await page.goto("/control/yolo");
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({ timeout: 90_000 });
    await page.getByRole("button", { name: "딸기 익음 (3단계)", exact: true }).click();
    for (const name of ["덜 익음", "반쯤 익음", "다 익음"]) {
      const load = page.getByRole("button", { name: name + " 견본 불러오기", exact: true });
      await expect(load).toBeEnabled();
      await load.click();
      await expect(load).toHaveAccessibleDescription("견본 불러오기 완료", { timeout: 180_000 });
    }
    const next = page.getByRole("button", { name: "다음 ›" });
    await next.click();
    await passWebcamStep(page);
    await next.click();
    await next.click();
    // 빈칸(___) 그대로 실행하면 익음 모드의 기본 권장 epoch(15)를 안내한다
    await page.getByRole("button", { name: "실행", exact: true }).click();
    await expect(page.getByText("기본 권장은 15예요", { exact: false })).toBeVisible();
    await page.locator("#yolo-config-cell").fill('config = {"epochs": 5, "learning_rate": 0.001}');
    await page.getByRole("button", { name: "실행", exact: true }).click();
    await expect(page.getByRole("button", { name: "다시 실행", exact: true })).toBeVisible({ timeout: 120_000 });
    await next.click();
    await page.getByRole("button", { name: "시험 채점 시작" }).click();
    await expect(page.getByRole("button", { name: "다시 채점하기" })).toBeVisible({ timeout: 60_000 });
    // ⑤ 참고 수치(30회 평균) — epoch 5 로 학습했으니 같은 조건이 아니라고 말한다
    await expect(page.getByText("90번 재면 시험 정확도가 평균 92%예요(82.7~100%)", { exact: false })).toBeVisible();
    await expect(page.getByText("학습 설정(epoch·learning_rate)을 바꿔서 조건이 달라", { exact: false })).toBeVisible();
    const state = await readState(page);
    expect(state.yolo_tests.length).toBeGreaterThan(0);
    for (const row of state.yolo_tests) {
      expect(["익음", "아직"]).toContain(row.truth);
      expect(["익음", "아직"]).toContain(row.pred);
    }
    if (leaderboardConfigured) expect(scoreRequests).toHaveLength(0);
    const meta = await page.evaluate((room) => JSON.parse(localStorage.getItem("dg_model_meta_ripeness:" + room)!), ROOM);
    expect(meta.task).toBe("ripeness");
    expect(meta.classNames).toEqual(["덜 익음", "반쯤 익음", "다 익음"]);
    // 실험 ④ 기록·학습률 과대 미션·epoch 기록 표는 잎 모드에서만
    expect(state.yolo_runs).toEqual([]);
    expect(state.yolo_loss_runs).toEqual([]);
    // ⑤ 다음은 바로 카메라 판정 — 잎 모델이 없어도 딸기 모델로 찍는다. 딸기만 판정해도 STEP 2 완료(모드마다 따로)
    await page.getByRole("button", { name: "카메라 판정하기 ›" }).click();
    await expect(page.getByRole("heading", { name: "카메라로 판정하기" })).toBeVisible();
    await page.getByRole("button", { name: "웹캠 켜기" }).click();
    const shoot = page.getByRole("button", { name: "촬영 · 판정" });
    await expect(shoot).toBeEnabled({ timeout: 60_000 });
    await shoot.click();
    await expect(page.getByText("딸기 익음 모드를 마쳤어요. STEP 2를 마쳤어요.")).toBeVisible({ timeout: 60_000 });
    const judged = await readState(page);
    expect(judged.camera_frames).toHaveLength(1);
    expect(judged.stations.yolo.active).toBe(true);
    expect(judged.stations.yolo.payload.ripenessAccuracy).toBe(meta.accuracy);
    expect(judged.stations.yolo.payload.accuracy).toBeUndefined();
    await expect(page.locator("#model-status-ripeness")).toHaveText(/ · 마침$/);
    if (leaderboardConfigured) expect(scoreRequests).toHaveLength(0);
    // 남은 잎 모드로 가는 길 — 딸기 모델은 ⑤ 로 저장했으니 묻지 않고 잎 모드로 바뀐다(H5)
    await page.getByRole("button", { name: "잎 질병 모드로 가기" }).click();
    await expect(page.getByRole("button", { name: "잎 질병 (2가지)", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: "견본 데이터 불러오기" })).toBeVisible();
  });

  test("3. STEP 2 — 위저드 8단계 순회·진짜 전이학습·홀드아웃 평가·리더보드 upsert·품질 실험·판단보류 실험·진단", async ({
    page,
  }) => {
    // 실제 학습(tfjs 임베딩 추출 + Python train.py)이 도는 테스트 — CPU 백엔드 폴백까지 감안해 여유 있게
    test.setTimeout(420_000);
    const tfjsFallback = watchTfjsFallback(page);
    await lockRoom(page);
    // 리더보드 쓰기는 서버(/api/score)를 거친다 — 라우트 목으로 결정적으로 검증하고,
    // 실측 점수가 라이브 리더보드에 올라가는 것도 막는다(서버가 아예 돌지 않는다).
    const leaderboardConfigured = await hasLeaderboardDatabase(page);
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
    await expect(page.getByText("100장", { exact: true })).toHaveCount(1, {
      timeout: 180_000,
    });
    await page.getByRole("button", { name: "병해 잎 견본 불러오기" }).click();
    await expect(page.getByText("100장", { exact: true })).toHaveCount(2, {
      timeout: 180_000,
    });

    // 샘플이 채워지면 다음 버튼이 열린다 → 2단계(내 사진 찍기)는 선택이라 찍지 않아도 열려 있다
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();
    await passWebcamStep(page);
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();

    // 위저드 3단계(시험 문제 고르기) — 기본 자동 선택이라 다음 버튼이 바로 열린다
    await expect(
      page.getByRole("heading", { name: "시험 문제 고르기" })
    ).toBeVisible();
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();

    // 위저드 4단계(학습) — F3: epoch·learning_rate 코드 셀(Python)이 빈칸(___) 게이트로 뜬다
    await expect(page.getByRole("heading", { name: "학습", exact: true })).toBeVisible();
    const configCell = page.locator("#yolo-config-cell");
    await expect(configCell).toHaveValue(
      'config = {"epochs": ___, "learning_rate": 0.001}'
    );
    await expect(nextBtn).toBeDisabled(); // 학습 전에는 잠김
    const runCellBtn = page.getByRole("button", { name: "실행", exact: true });

    // F3 — ___ 그대로 실행하면 빈칸을 직접 채우라는 안내가 뜬다
    await runCellBtn.click();
    await expect(
      page.getByText("___ 자리에 반복 횟수(5~30)를 직접 써 넣어요", { exact: false })
    ).toBeVisible();

    // 판서 그대로 15를 타이핑 — 자바스크립트 습관(세미콜론)은 checkEduSql과 같은 엄격성으로 짚는다
    await configCell.fill('config = {"epochs": 15, "learning_rate": 0.001};');
    await runCellBtn.click();
    await expect(page.getByText("파이썬은 문장 끝에 세미콜론(;)을 쓰지 않아요.")).toBeVisible();
    // 자바스크립트식 키 이름도 파이썬식(밑줄)으로 고치라고 짚는다
    await configCell.fill('config = {"epochs": 15, "learningRate": 0.001}');
    await runCellBtn.click();
    await expect(page.getByText("파이썬에서는 learning_rate처럼 소문자와 밑줄(_)로 이어 써요", { exact: false })).toBeVisible();

    // 판서 그대로 완성해 실행 → train.py 학습 완료까지 대기 (epoch당 최소 0.5초 페이싱 포함)
    await configCell.fill('config = {"epochs": 15, "learning_rate": 0.001}');
    await runCellBtn.click();
    await expect(page.getByRole("button", { name: "다시 실행" })).toBeVisible({
      timeout: 120_000,
    });
    expect(tfjsFallback, "STEP 2 학습은 Python(train.py)으로 돈다").toEqual([]);

    // Colab풍 epoch 로그 — 마지막 epoch 줄까지 실제 fit 값(val 포함)으로 찍힌다
    const epochLog = page.getByRole("log", { name: "epoch별 학습 로그" });
    await expect(epochLog).toBeVisible();
    await expect(epochLog).toContainText("Epoch 15/15");
    await expect(epochLog).toContainText("val_acc");
    // 학습률 과대 미션(learningRate 0.1)은 ⑤ 채점 전에는 안 보인다 — 이때 0.1 로 학습하면 그게 진짜 모델이 된다
    await expect(page.getByText("미션: learning_rate를 0.1로", { exact: false })).toHaveCount(0);

    // 대표 숫자는 검증 정확도: 훈련 정확도는 보조 표기(「홀드아웃」은 ⑤에서만)
    await expect(page.getByText("검증 정확도", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("훈련 정확도", { exact: true })).toBeVisible();

    // 위저드 5단계(홀드아웃 평가) → 혼동행렬 표시
    await nextBtn.click();
    await expect(
      page.getByRole("heading", { name: "시험 평가(홀드아웃)" })
    ).toBeVisible();
    await expect(nextBtn).toBeDisabled(); // 채점 전에는 잠김
    await page.getByRole("button", { name: "시험 채점 시작" }).click();
    await expect(page.getByRole("button", { name: "다시 채점하기" })).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByText("실제 \\ 판정")).toBeVisible();
    await expect(page.getByText(/^시험 정확도 [\d.]+%$/)).toBeVisible();
    // ⑤ 참고 수치(30회 평균) — 기본 설정·필수 웹캠 2장씩이면 같은 조건으로 견준다
    await expect(page.getByText("90번 재면 시험 정확도가 평균 93%예요(84~100%)", { exact: false })).toBeVisible();
    await expect(page.getByText(/^내 점수 [\d.]+%(도 이 범위 안이에요|는 이 범위보다 낮아요)/)).toBeVisible();

    let state = await readState(page);
    // 홀드아웃: 클래스별 100장의 25% = 25장씩, 총 50건의 혼동행렬 기록
    expect(state.yolo_tests).toHaveLength(50);
    for (const t of state.yolo_tests) {
      expect(["건강", "병"]).toContain(t.truth);
      expect(["건강", "병"]).toContain(t.pred);
    }
    // 실험 로그 1건 (epoch 15, 실측 정확도 0~100)
    expect(state.yolo_runs).toHaveLength(1);
    expect(state.yolo_runs[0].epoch).toBe(15);
    expect(state.yolo_runs[0].accuracy).toBeGreaterThanOrEqual(0);
    expect(state.yolo_runs[0].accuracy).toBeLessThanOrEqual(100);
    // STEP 2 완료는 잎·딸기 카메라 판정을 둘 다 한 뒤 — 잎 ⑤ 만으로는 아직이다
    expect(state.stations.yolo.active).toBe(false);

    // 리더보드 upsert — 방 1의 실측 검증 정확도가 %(0~100)로 서버에 POST 된다
    //   (0~1 real 변환·최고 기록 비교는 이제 서버가 한다 — app/api/score/route.ts)
    //   (교육용 Supabase env 미설정 빌드는 요청 자체가 없으므로 이 검증만 생략)
    if (leaderboardConfigured) {
      expect(rsPosts).toHaveLength(1);
      expect(rsPosts[0].room).toBe(1);
      expect(rsPosts[0].valAccPct as number).toBeCloseTo(state.yolo_runs[0].accuracy, 5);
      expect(rsPosts[0].samples).toBe(120); // 견본 200장 − 시험 50장 − 검증 30장
      await expect(
        page.getByText("우리 방 기록이 리더보드에 올라갔어요", { exact: false })
      ).toBeVisible();
    } else {
      console.log("교육용 Supabase env 미설정 빌드 — 리더보드 upsert 검증 생략");
    }

    // F4(심화) — 정밀도 코드 셀: 정답 문장이 그대로 통과해야 한다
    //   (3차 베타 회귀 방지 — fp 토큰이 'fp);'로 통째로 잡혀 정답조차 통과 불가였다.
    //    성공 문구는 실측 혼동행렬에 따라 두 갈래 — 병 판정 0장이면 0 나누기 안내)
    //   셀이 셋(정밀도→재현율→F1)이라 "실행" 버튼도 셋이다 — 셀 안으로 범위를 좁혀서 누른다
    const runIn = (cellId: string) =>
      page
        .locator(`#${cellId}`)
        .locator("xpath=ancestor::div[1]/parent::div")
        .getByRole("button", { name: "실행", exact: true });
    const precisionCell = page.locator("#yolo-precision-cell");
    await precisionCell.fill("precision = tp / (tp + fp)");
    await runIn("yolo-precision-cell").click();
    await expect(
      page.getByText(/위 화면의 정밀도와 일치해요|0으로 나누게 돼요/)
    ).toBeVisible();

    // 재현율 — 정밀도를 통과해야 열린다. 오답(fp)은 어긋난 토큰 하나만 짚는다
    const recallCell = page.locator("#yolo-recall-cell");
    await expect(recallCell).toBeVisible();
    await recallCell.fill("recall = tp / (tp + fp)");
    await runIn("yolo-recall-cell").click();
    // 조사는 낱말을 읽는 소리로 고른다 — fn=에프엔이라 "fn가"가 아니라 "fn이"
    await expect(page.getByText("fn이 와야 해요")).toBeVisible();
    await recallCell.fill("recall = tp / (tp + fn)");
    await runIn("yolo-recall-cell").click();
    await expect(page.getByText(/찾아냈어요|0으로 나누게 돼요/)).toBeVisible();

    // F1 — 재현율을 통과해야 열린다
    const f1Cell = page.locator("#yolo-f1-cell");
    await expect(f1Cell).toBeVisible();
    await f1Cell.fill("f1 = 2 * precision * recall / (precision + recall)");
    await runIn("yolo-f1-cell").click();
    await expect(page.getByText(/F1은 둘 다 좋아야 높아요|F1도 나오지 않아요|F1은 0%로 봐요/)).toBeVisible();

    // 위저드 6단계(데이터 품질 실험) — 실험 A를 돌리기 전에는 다음이 잠긴다
    await nextBtn.click();
    await expect(page.getByRole("heading", { name: "실험 ① · 데이터 양과 라벨" })).toBeVisible();
    await expect(nextBtn).toBeDisabled();

    // 실험 A — 클래스당 4장으로 다시 학습(임시 헤드), 실측 비교 숫자가 나란히 뜬다
    await page.getByRole("button", { name: /실험 ①-A 시작/ }).click();
    // 학습 중에는 epoch 진행 막대와 「학습 중…」 칸, 끝나면 둘 다 사라지고 점수
    const expBar = page.getByRole("progressbar", { name: "비교 학습 진행" });
    await expect(expBar).toBeVisible();
    await expect(page.getByText("학습 중…", { exact: true })).toBeVisible();
    // 결론 문구는 결과에 따라 갈린다 — 정확도가 떨어졌으면 "배울 재료가 부족해요",
    // 올랐으면 "이번 판은 적은 데이터가 더 나았네요…", 같으면 "두 모델의 점수가 같았어요…". 홀드아웃이 50장뿐이라
    // 뒤의 둘도 나올 수 있으므로 셋 중 하나가 뜨는 것으로 검증한다.
    await expect(
      page
        .getByText(/데이터가 적으면 모델이 배울 재료가 부족해요|이번 판은 적은 데이터가 더 나았네요|이번 판은 두 모델의 점수가 같았어요/)
        .first()
    ).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText("전체 데이터 120장")).toBeVisible(); // 견본 200장 − 시험 50장 − 검증 30장(②에서 가짜 카메라 화면은 막힘)
    await expect(expBar).toHaveCount(0);
    await expect(page.getByText("학습 중…", { exact: true })).toHaveCount(0);
    // 나란히 비교 라벨 — 실험 기록 표에도 같은 문구가 있어 first()로 짚는다
    await expect(page.getByText("클래스당 4장", { exact: true }).first()).toBeVisible();

    // 실험 기록이 방 스토어에 실측치로 저장된다 (기준 = 지금 모델의 검증 정확도, ⑤ 시험 정확도와 다른 사진)
    state = await readState(page);
    expect(state.yolo_quality).toHaveLength(1);
    expect(state.yolo_quality[0].kind).toBe("양");
    expect(state.yolo_quality[0].baseAcc).toBeGreaterThanOrEqual(0);
    expect(state.yolo_quality[0].baseAcc).toBeLessThanOrEqual(100);
    expect(state.yolo_quality[0].expAcc).toBeGreaterThanOrEqual(0);
    expect(state.yolo_quality[0].expAcc).toBeLessThanOrEqual(100);
    // 화면의 실험 정확도 = 저장된 실측치 그대로
    await expect(page.getByText(`${state.yolo_quality[0].expAcc}%`).first()).toBeVisible();

    // 실험 A를 마치면 게이트가 열린다 → 7단계(판단보류 기준 실험)
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();
    await expect(
      page.getByRole("heading", { name: "실험 ② · 판단보류 기준" })
    ).toBeVisible();
    await expect(nextBtn).toBeDisabled(); // 슬라이더를 움직이기 전에는 잠김

    // 기준 50%로 — 2클래스 최고 확률은 항상 50% 이상이라 학습 범위 안 사진은 전부 판정된다.
    //   학습 범위 밖 사진은 기준과 상관없이 보류로 센다(⑤와 같은 집계). 분할에 따라 0~몇 장이라 읽어서 비교한다
    const thSlider = page.getByLabel("판단보류 기준 신뢰도 (50~95%)");
    await thSlider.press("Home");
    await expect(thSlider).toHaveValue("50");
    const thStat = page.getByText(/\d+\/30장 판정 · \d+장 판단보류/); // ⑦ 은 검증 사진 30장
    const judgedNow = async () => {
      const [, judged, held] = /(\d+)\/30장 판정 · (\d+)장/.exec((await thStat.textContent()) ?? "") ?? [];
      expect(Number(judged) + Number(held)).toBe(30);
      return Number(judged);
    };
    const judgedAt50 = await judgedNow();
    // 전부 판정하면 "판정한 것 중 정확도" = 실험 ①-A 의 기준 검증 정확도와 같은 실측치(같은 검증 사진 30장)
    if (judgedAt50 === 30) await expect(page.getByText(`${state.yolo_quality[0].baseAcc}%`).first()).toBeVisible();

    // 기준 95%로 — 표시 기준·판정 통계가 즉시 갱신된다(판정 장수는 줄거나 같다)
    await thSlider.press("End");
    await expect(thSlider).toHaveValue("95");
    expect(await judgedNow()).toBeLessThanOrEqual(judgedAt50);
    await expect(nextBtn).toBeEnabled(); // 슬라이더를 움직였으므로 게이트 해제
    // 슬라이더와 코드 셀은 같은 기준을 보인다
    const thCell = page.locator("#yolo-threshold-cell");
    await expect(thCell).toHaveValue("threshold = 0.95");
    // 0.1% 단위 — 끝값에서 「+」는 멈추고, 「−」·화살표는 0.1%씩 움직이며 코드 칸도 소수 셋째 자리로 따라온다
    await expect(page.getByRole("button", { name: "기준 0.1% 올리기" })).toBeDisabled();
    await page.getByRole("button", { name: "기준 0.1% 내리기" }).click();
    await expect(thSlider).toHaveValue("94.9");
    await expect(thCell).toHaveValue("threshold = 0.949");
    await thSlider.press("ArrowLeft");
    await expect(thSlider).toHaveValue("94.8");
    await expect(page.getByText("94.8%", { exact: true })).toBeVisible();

    // F5(심화) threshold 코드 셀 — 슬라이더와 같은 기준을 코드로도 바꿀 수 있다.
    // 정답이 실제로 통과하는지 단언해 둔다(회귀 그물의 사각이었다)
    await thCell.fill("threshold = 0.75;");
    await runIn("yolo-threshold-cell").click();
    await expect(page.getByText("파이썬은 문장 끝에 세미콜론(;)을 쓰지 않아요.")).toBeVisible();
    await thCell.fill("threshold = 0.7531");
    await runIn("yolo-threshold-cell").click();
    await expect(page.getByText("기준은 소수 셋째 자리까지 써요 (예: 0.753).")).toBeVisible();
    await thCell.fill("threshold = 0.753");
    await runIn("yolo-threshold-cell").click();
    await expect(thSlider).toHaveValue("75.3");
    await expect(page.getByText("75.3%", { exact: true })).toBeVisible();
    await thCell.fill("threshold = 0.75");
    await runIn("yolo-threshold-cell").click();
    await expect(thSlider).toHaveValue("75");

    // 위저드 8단계(진단) — 새 잎 사진 진단 5회, 실제 모델 판정 결과가 DB에 쌓인다
    await nextBtn.click();
    await expect(page.getByRole("heading", { name: "진단해 보기" })).toBeVisible();
    const diagBtn = page.getByRole("button", { name: "시험 사진 한 장 진단하기" });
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
        expect(d.label.startsWith("판단보류")).toBe(true);
      }
    }

    // ⑧ 카메라로 진단 — ② 와 같은 웹캠. 가짜 카메라(캔버스)에 견본 잎을 비추면 학습 범위 안, 빈 화면이면 학습 범위 밖
    await page.evaluate(() => {
      const w = window as unknown as { __camSrc: string };
      w.__camSrc = "/train-samples/healthy/healthy_01.jpg";
      navigator.mediaDevices.getUserMedia = async () => {
        const c = document.createElement("canvas");
        c.width = 640;
        c.height = 480;
        const ctx = c.getContext("2d")!;
        const img = new Image();
        let cur = "";
        const draw = async () => {
          if (!w.__camSrc) return void ctx.fillRect(0, 0, 640, 480);
          if (cur !== w.__camSrc) {
            cur = w.__camSrc;
            img.src = cur;
            await img.decode().catch(() => undefined);
          }
          ctx.drawImage(img, 80, 0, 480, 480);
        };
        await draw();
        setInterval(draw, 100);
        return c.captureStream(10);
      };
    });
    await expect(page.getByRole("button", { name: "카메라로 진단하기" })).toHaveCount(0); // 웹캠을 켜야 찍는다
    await page.getByRole("button", { name: "웹캠 켜기" }).click();
    const camDiagBtn = page.getByRole("button", { name: "카메라로 진단하기" });
    await expect(camDiagBtn).toBeEnabled({ timeout: 30_000 });
    await camDiagBtn.click();
    await expect.poll(async () => (await readState(page)).diagnoses.length, { timeout: 30_000 }).toBe(6);
    state = await readState(page);
    const camDiag = state.diagnoses[5];
    expect(DIAG_LABELS).toContain(camDiag.label);
    expect(camDiag.label).not.toBe("판단보류 · 학습 범위 밖");
    expect(camDiag.confidence).toBeGreaterThanOrEqual(0);
    await expect(page.getByAltText("방금 진단한 잎 사진")).toBeVisible();
    await expect(page.getByRole("cell", { name: `${camDiag.confidence}%`, exact: true }).first()).toBeVisible(); // diagnoses 표에 쌓였다
    await page.evaluate(() => ((window as unknown as { __camSrc: string }).__camSrc = ""));
    await page.waitForTimeout(500);
    await camDiagBtn.click();
    await expect.poll(async () => (await readState(page)).diagnoses.length, { timeout: 30_000 }).toBe(7);
    state = await readState(page);
    expect(state.diagnoses[6]).toMatchObject({ crop: "딸기", label: "판단보류 · 학습 범위 밖", confidence: null });
    await expect(page.getByText("학습한 사진들과 많이 달라 판단하지 않았어요.")).toBeVisible();

    // 19장 학습률 과대 실험: ⑤까지 마친 뒤 learningRate 0.1 로 다시 학습해도 임시 학습이라 ⑤ 결과·⑨ 잠금은 그대로
    await page.getByRole("button", { name: "4단계 학습" }).click();
    await expect(page.getByText("미션: learning_rate를 0.1로", { exact: false })).toBeVisible(); // ⑤ 채점 뒤라 이제 보인다
    await configCell.fill('config = {"epochs": 5, "learning_rate": 0.1}');
    await page.getByRole("button", { name: "다시 실행" }).click();
    await expect(page.getByText("실험 학습이라 ⑤에서 채점한 내 모델은 그대로예요.")).toBeVisible({ timeout: 60_000 });
    expect((await readState(page)).yolo_tests).toHaveLength(50);
    await page.getByRole("button", { name: "8단계 진단" }).click();

    // 위저드 9단계(편향 찾기): 비스듬히 찍힌 건강한 잎 새 사진 판정 → 정답 보기 → 여러 각도 건강한 잎 보충 → 다시 학습·채점
    await nextBtn.click();
    await expect(page.getByRole("heading", { name: "데이터 편향 찾기" })).toBeVisible();
    await page.getByRole("button", { name: "내 모델로 판정하기" }).click();
    // 0장이면 「모두 병해라고 했어요」 문장이 나온다(보완 전 평균 0.5장이라 흔하다)
    const biasResult = page.getByText(/건강한 잎으로 맞혔어요|장 모두 병해라고 했어요/);
    await expect(biasResult).toBeVisible({ timeout: 60_000 });
    // 병해로 고른 사진 가운데 판단보류인 장수: 있을 때만 한 줄, 장수는 병해로 고른 장수 이하
    const biasText = (await biasResult.textContent()) ?? "";
    const biasCorrect = /모두 병해/.test(biasText) ? 0 : /모두 건강한 잎으로/.test(biasText) ? 10 : Number(/중 (\d+)장만/.exec(biasText)?.[1]);
    const heldLine = page.getByText(/^다만 그중 \d+장은 확신이 판단보류 기준에 못 미치거나 학습 범위 밖이라, 실제 진단에서는 판단보류로 나와요\.$/);
    if ((await heldLine.count()) > 0) {
      const n = Number(/그중 (\d+)장/.exec((await heldLine.textContent()) ?? "")?.[1]);
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(10 - biasCorrect);
    }
    // 골라 온 10장이라는 범위를 결과 옆에 말한다
    await expect(page.getByText("이 10장은 AI가 틀리기 쉬운 사진을 골라 온 것이에요. 미리 재 본 모델들은 따로 모은 건강한 잎 9,720장 가운데 약 7%만 병해로 잘못 골랐어요.")).toBeVisible();
    await page.getByRole("button", { name: "생각해 봤으면 정답 보기" }).click();
    await expect(page.getByRole("heading", { name: "3. 데이터 편향" })).toBeVisible();
    await expect(page.getByText("찍은 모양(거리·바탕·앞뒷면)", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "여러 각도로 찍은 건강한 잎 더하기" }).click();
    await expect(page.getByRole("button", { name: "여러 각도 건강한 잎 20장 더했어요" })).toBeVisible({ timeout: 60_000 });
    const addedTitle = page.getByText("건강한 잎 상자에 더한 사진 20장", { exact: true });
    await expect(addedTitle).toBeVisible();
    await expect(addedTitle.locator("xpath=following-sibling::div[1]//img")).toHaveCount(20);
    await page.getByRole("button", { name: "다시 학습하고 채점하기" }).click();
    await expect(page.getByText("건강한 잎 새 사진", { exact: true })).toBeVisible({ timeout: 120_000 });
    // 나아지지 않은 판은 다시 하라고 권하지 않는다
    await expect(page.getByText(/찍은 모양이 다른 건강한 잎을 병해로 답하는 일이 줄었어요|학습할 때마다 결과가 조금씩 달라요/)).toBeVisible();
    await expect(page.getByText("한 번 더 다시 학습해 보세요", { exact: false })).toHaveCount(0);
    expect(await heldLine.count()).toBeLessThanOrEqual(1); // 판단보류 줄은 「판정 전」 결과에만
    // 다시 학습한 모델도 ⑤와 같은 길로 채점·기록된다 (실험 로그 2건, 혼동행렬은 이번 모델 50건)
    await expect.poll(async () => ((await readState(page))?.yolo_runs ?? []).length, { timeout: 30_000 }).toBe(2);
    expect((await readState(page)).yolo_tests).toHaveLength(50);

    // 위저드 위치는 방별로 저장. 새로고침해도 9단계(편향 찾기)에서 이어진다
    await page.reload();
    await expect(page.getByRole("heading", { name: "데이터 편향 찾기" })).toBeVisible();
    // 견본·학습 상태는 사라져도 저장된 모델은 남아 있다 — ⑨·⑤가 「아직 안 했어요」라고 하지 않는다
    await expect(page.getByText("에서 그대로 쓸 수 있어요", { exact: false })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("⑤ 시험 평가를 마치면 열려요.")).toHaveCount(0);
    await page.getByRole("button", { name: "5단계 시험 평가" }).click();
    await expect(page.getByText("에서 그대로 쓸 수 있어요", { exact: false })).toBeVisible();
    await expect(page.getByText("학습 단계를 마치면 시험을 볼 수 있어요.")).toHaveCount(0);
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
    // 방 번호 순(순위가 아니라 실험 기록) — 1번 방이 맨 위, 3번 방이 그다음
    const rows = page.locator("tbody tr").filter({ hasText: "번 방" });
    await expect(rows.first()).toContainText("1번 방");
    await expect(rows.first()).toContainText("87.5%");
    await expect(rows.nth(1)).toContainText("3번 방");
    await expect(rows.nth(1)).toContainText("91.7%");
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

  // 홀드아웃의 맞힌 장수가 같으면 여러 방의 정확도가 동점일 수 있다.
  //   인덱스를 등수로 쓰던 동안, 100.0% 가 둘이어도 한 방만 1등·초록이고 다른 방은 2등이었다.
  //   그리고 표가 떠 있는 채로 갱신만 멈추면(401·503·순단) 화면이 아무 말도 하지 않아,
  //   교사는 멈춘 표를 현재 상태로 읽었다.
  test("3e. 선생님 화면 — 방 번호 순·순위 열 없음, 갱신이 멈추면 표 위에서 그 사실을 말한다", async ({
    page,
  }) => {
    const now = new Date().toISOString();
    let fail = false;
    await page.route("**/rest/v1/room_scores**", (route) =>
      fail
        ? route.fulfill({ status: 503, json: { message: "unavailable" } })
        : route.fulfill({
            json: [
              { room: 7, val_acc: 1, samples: 8, updated_at: now },
              { room: 10, val_acc: 1, samples: 8, updated_at: now },
              { room: 3, val_acc: 0.875, samples: 8, updated_at: now },
            ],
          })
    );
    await page.goto("/teacher");
    await expect(page.getByRole("heading", { name: "방별 리더보드" })).toBeVisible();
    if (await page.getByText("교육용 데이터베이스가 설정되지 않은").isVisible()) {
      test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — env 설정 시 검증");
    }

    const rows = page.locator("tbody tr").filter({ hasText: "번 방" });
    await expect(rows).toHaveCount(3);
    // 방 번호 순이고 순위 열·1등 강조가 없다 — 동점이어도 「실험 기록」으로 나란히 읽힌다
    await expect(rows.nth(0)).toContainText("3번 방");
    await expect(rows.nth(1)).toContainText("7번 방");
    await expect(rows.nth(2)).toContainText("10번 방");
    await expect(page.getByRole("columnheader", { name: "순위" })).toHaveCount(0);
    for (let i = 0; i < 3; i++) await expect(rows.nth(i)).not.toHaveClass(/bg-g5/);
    // 기록을 올린 방과 아직 없는 방을 분모와 함께 말한다
    await expect(page.getByText("15개 방 중 3개 방이 기록을 올렸어요")).toBeVisible();
    await expect(page.getByText("아직 없는 방", { exact: false })).toBeVisible();

    // 표가 떠 있는 채로 폴링이 실패하면 — 예전에는 아무 표시도 없었다
    fail = true;
    await expect(page.getByText("리더보드 갱신이 멈췄어요", { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    await expect(rows).toHaveCount(3); // 마지막으로 받은 표는 지우지 않는다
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

    // 오류 UI 없이 담백한 안내만 — 다만 "기록이 아직 없다"가 아니라 **표가 없다**고 말해야 한다.
    //   둘을 구분하지 않으면, 방들이 이미 평가를 마쳤는데도 교사 화면은 계속
    //   "마치면 올라와요"라고 해서 교사가 할 일(migration 실행)을 알 수 없다.
    await expect(
      page.getByText("리더보드 표(room_scores)가 데이터베이스에 아직 없어요", { exact: false })
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("migration-003-explore.sql", { exact: false })).toBeVisible();
    await expect(page.getByText("아직 올라온 기록이 없어요", { exact: false })).toHaveCount(0);
    await expect(page.getByText(/오류|실패/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "실습실로 ›" })).toBeVisible();
  });

  test("3f. 선생님 화면 /teacher — 「이 PC 정리」가 서버 초기화 패널과 분리돼 있고 두 버튼이 실제로 동작한다", async ({
    page,
  }) => {
    // 4번 방에 진행 상태를 하나 심어 둔다 — 「모든 방 초기화」가 실제로 지우는지 확인용
    await lockRoom(page, "4");
    await page.addInitScript((key) => {
      localStorage.setItem(
        key as string,
        JSON.stringify({
          stations: {
            weather: { active: true, payload: { region: "서울", temp: 25, sky: "맑음" } },
            yolo: { active: false, payload: null },
            sensor: { active: false, payload: null },
            camera: { active: false, payload: null },
          },
          weather_cache: [],
          diagnoses: [],
          sensor_readings: [],
          camera_frames: [],
          yolo_runs: [],
          yolo_tests: [],
          camera_summary: "",
          automation_rules: [],
          quiz: null,
        })
      );
    }, "dg_sim_state:4");
    await page.goto("/teacher");

    // 「이 PC 정리」는 위 「실습 데이터 초기화」(서버·PIN) 패널과 별개 구역이다 —
    //   같은 구역에 섞여 있으면 서버 초기화 버튼처럼 보인다.
    // hasText 만으로는 부족하다 — 위 「실습 데이터 초기화」 패널의 안내 문구가 이 구역
    //   이름을 그대로 인용해서, section 텍스트 부분일치로는 두 구역이 다 걸린다.
    const localSection = page.locator("section").filter({
      has: page.getByRole("heading", { name: "이 PC 정리 (선생님용)", exact: true }),
    });
    await expect(localSection.getByRole("button", { name: "모든 방 초기화 (선생님용)" })).toBeVisible();
    await expect(localSection.getByRole("button", { name: "방 배정 다시 하기 (선생님용)" })).toBeVisible();
    // PIN 을 넣어야 하는 서버 초기화 버튼("초기화 실행")은 이 구역 안에 없다
    await expect(localSection.getByRole("button", { name: "초기화 실행" })).toHaveCount(0);

    // "모든 방 초기화" — 이 PC 의 4번 방 진행 상태가 실제로 비워지는지 확인
    page.on("dialog", (dialog) => dialog.accept());
    await localSection.getByRole("button", { name: "모든 방 초기화 (선생님용)" }).click();
    await expect(page.getByText("이 PC의 15개 방 기록과 학습 모델, 테스트 모드를 지웠어요", { exact: false })).toBeVisible();
    await page.getByRole("link", { name: "실습실로 ›" }).click();
    await expect(page.getByText("0 / 4")).toBeVisible(); // 방 잠금(4번)은 유지, 진행만 초기화
    await expect(page.getByText("4번 방 · 보드 esp32-04").first()).toBeVisible();

    // "방 배정 다시 하기" — 방 잠금이 풀려 진입 화면으로 돌아간다
    await page.goto("/teacher");
    await page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "이 PC 정리 (선생님용)", exact: true }) })
      .getByRole("button", { name: "방 배정 다시 하기 (선생님용)" })
      .click();
    await page.getByRole("link", { name: "실습실로 ›" }).click();
    await expect(
      page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")
    ).toBeVisible();
  });

  test("3g. STEP 2 실험④ 「설정 바꿔 보기」 — 학습마다 기록표에 자동 적재·최저 loss 배지·새로고침 유지·방 초기화 후 삭제", async ({
    page,
  }) => {
    test.setTimeout(420_000);
    await lockRoom(page);
    // 테스트 모드 — 웹캠·홀드아웃은 기본값 그대로 두고 학습 단계로 바로 간다
    // (실험④는 canTrain=샘플 수 조건만 보므로, 시험 문제는 자동 선택된 기본값으로 충분하다)
    await enableTestMode(page, TEST_PIN);
    await page.goto("/control/yolo");
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({
      timeout: 120_000,
    });
    await expect(page.getByText("이 PC는 테스트 모드예요", { exact: false })).toBeVisible();

    await page.getByRole("button", { name: "1단계 견본 데이터" }).click();
    await page.getByRole("button", { name: "건강한 잎 견본 불러오기" }).click();
    await expect(page.getByText("100장", { exact: true })).toHaveCount(1, {
      timeout: 180_000,
    });
    await page.getByRole("button", { name: "병해 잎 견본 불러오기" }).click();
    await expect(page.getByText("100장", { exact: true })).toHaveCount(2, {
      timeout: 180_000,
    });

    await page.getByRole("button", { name: "4단계 학습" }).click();
    await expect(page.getByRole("heading", { name: "학습", exact: true })).toBeVisible();

    // 학습 전에는 아직 기록표 카드 자체가 없다 (순수 추가 — lossRuns.length > 0 게이트)
    await expect(page.getByRole("table", { name: /학습 시도 기록/ })).toHaveCount(0);

    const configCell = page.locator("#yolo-config-cell");
    // 실행/다시 실행 — 라벨이 바뀌어도 같은 셀(root) 안의 버튼은 하나뿐이라 그대로 짚을 수 있다
    const runCellBtn = configCell.locator("xpath=ancestor::div[2]").getByRole("button");

    // 1회차 — epochs 15, learningRate 0.001
    await configCell.fill('config = {"epochs": 15, "learning_rate": 0.001}');
    await runCellBtn.click();
    await expect(page.getByRole("button", { name: "다시 실행" })).toBeVisible({
      timeout: 120_000,
    });

    // 학습을 실행하자마자(평가 전에도) 기록표에 1행이 자동으로 쌓인다 — 학생이 따로 안 적어도 된다
    const lossTable = page.getByRole("table", { name: /학습 시도 기록/ });
    await expect(lossTable).toBeVisible();
    await expect(lossTable.locator("tbody tr")).toHaveCount(1);

    let state = await readState(page);
    expect(state.yolo_loss_runs).toHaveLength(1);
    expect(state.yolo_loss_runs[0].epochs).toBe(15);
    expect(state.yolo_loss_runs[0].learningRate).toBe(0.001);
    expect(state.yolo_loss_runs[0].trainLoss).toBeGreaterThanOrEqual(0);
    expect(state.yolo_loss_runs[0].valAcc).toBeGreaterThanOrEqual(0);
    expect(state.yolo_loss_runs[0].valAcc).toBeLessThanOrEqual(100);
    // 아직 ⑤ 홀드아웃 평가를 안 했으므로 이 행의 홀드아웃 정확도는 없다("있으면"만 채워짐)
    expect(state.yolo_loss_runs[0].holdoutAcc).toBeUndefined();

    // 2회차 — 서로 다른 값(epochs 30)으로 다시 학습
    await configCell.fill('config = {"epochs": 30, "learning_rate": 0.001}');
    await runCellBtn.click();
    await expect(page.getByRole("button", { name: "다시 실행" })).toBeVisible({
      timeout: 120_000,
    });
    await expect(lossTable.locator("tbody tr")).toHaveCount(2);

    state = await readState(page);
    expect(state.yolo_loss_runs).toHaveLength(2);
    expect(state.yolo_loss_runs[1].epochs).toBe(30);

    // 최저 loss 배지 — 실측치(두 행의 trainLoss) 기준으로 정확히 그 행에만 붙는다
    const minLossIdx =
      state.yolo_loss_runs[0].trainLoss <= state.yolo_loss_runs[1].trainLoss ? 0 : 1;
    // 검증 정확도가 같으면 「최고」는 loss 최저 판에 붙는다
    const [v0, v1] = [state.yolo_loss_runs[0].valAcc, state.yolo_loss_runs[1].valAcc];
    const maxValAccIdx = v0 === v1 ? minLossIdx : v0 > v1 ? 0 : 1;
    await expect(lossTable.getByText("최저", { exact: true })).toHaveCount(1);
    await expect(
      lossTable.locator("tbody tr").nth(minLossIdx).getByText("최저", { exact: true })
    ).toBeVisible();
    await expect(lossTable.getByText("최고", { exact: true })).toHaveCount(1);
    await expect(
      lossTable.locator("tbody tr").nth(maxValAccIdx).getByText("최고", { exact: true })
    ).toBeVisible();

    // 반전 발견 문구는 조건부 — 두 배지가 같은 행이면 다른 문구, 다른 행이면 반전 문구
    // (둘 중 정확히 하나만 뜬다. 거짓을 참으로 말하지 않는다는 요구를 실측치로 확인한다)
    if (minLossIdx !== maxValAccIdx) {
      await expect(
        page.getByText("훈련 loss가 가장 낮은 판이 검증 정확도도 가장 높지는 않았어요", {
          exact: false,
        })
      ).toBeVisible();
      await expect(page.getByText("지금까지는 훈련 loss가 가장 낮은 판이", { exact: false })).toHaveCount(0);
    } else {
      await expect(page.getByText("지금까지는 훈련 loss가 가장 낮은 판이 검증 정확도도 가장 높아요.")).toBeVisible();
    }

    // ⑤ 홀드아웃 평가를 마치면 방금 학습(2회차) 행의 홀드아웃 정확도가 뒤늦게 채워진다
    await page.getByRole("button", { name: "5단계 시험 평가" }).click();
    await expect(page.getByRole("heading", { name: "시험 평가(홀드아웃)" })).toBeVisible();
    await page.getByRole("button", { name: "시험 채점 시작" }).click();
    await expect(page.getByRole("button", { name: "다시 채점하기" })).toBeVisible({
      timeout: 60_000,
    });
    state = await readState(page);
    expect(state.yolo_loss_runs).toHaveLength(2);
    expect(state.yolo_loss_runs[0].holdoutAcc).toBeUndefined(); // 1회차는 그대로 비어 있다
    expect(state.yolo_loss_runs[1].holdoutAcc).toBeGreaterThanOrEqual(0);
    expect(state.yolo_loss_runs[1].holdoutAcc).toBeLessThanOrEqual(100);

    // 새로고침해도 남는다(방별 저장) — 위저드 위치는 마지막으로 보던 단계(⑤)에서 이어진다
    await page.reload();
    await expect(page.getByRole("heading", { name: "시험 평가(홀드아웃)" })).toBeVisible();
    // 기록표 자체는 ④ 학습 단계 카드라 거기로 돌아가 확인한다 — 데이터(저장)는 이미 남아 있다
    await page.getByRole("button", { name: "4단계 학습" }).click();
    await expect(page.getByRole("heading", { name: "학습", exact: true })).toBeVisible();
    await expect(page.getByRole("table", { name: /학습 시도 기록/ }).locator("tbody tr")).toHaveCount(2);

    // 「이 방 초기화」 후에는 사라진다 (초기화는 방 선택 화면으로 돌아간다)
    await page.goto("/control");
    page.on("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "이 방 초기화 (처음부터 다시)" }).click();
    await expect(page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")).toBeVisible();
    state = await readState(page);
    expect(state.yolo_loss_runs).toEqual([]);
  });

  // 실험 ④ 결론 — 검증 정확도는 시험 문제 25장 남짓이라 4%p 단위로 동점이 잦다. loss 최저 판의 검증 정확도가 최고와 같으면
  // 「반전」이라 하지 않고 「최고」 배지도 그 판에 붙는다. 엄격히 낮을 때만 반전 문구(민지 H2)
  test("3h. STEP 2 실험④ — 검증 정확도 동점이면 반전이라 하지 않는다", async ({ page }) => {
    await lockRoom(page);
    const runs = (a: number, b: number) => [
      { epochs: 15, learningRate: 0.001, trainLoss: 0.2, valAcc: a },
      { epochs: 30, learningRate: 0.001, trainLoss: 0.1, valAcc: b },
    ];
    await page.addInitScript(
      ([key, state]) => {
        if (!localStorage.getItem(key as string)) localStorage.setItem(key as string, JSON.stringify(state));
      },
      [STATE_KEY, { ...seededState(), yolo_loss_runs: runs(92, 92) }] as const
    );
    await enableTestMode(page, TEST_PIN);
    await page.goto("/control/yolo");
    const table = page.getByRole("table", { name: /학습 시도 기록/ });
    const reversal = page.getByText("훈련 loss가 가장 낮은 판이 검증 정확도도 가장 높지는 않았어요", { exact: false });
    await page.getByRole("button", { name: "4단계 학습" }).click();
    // STEP 3 SQL 칸의 따라 치기 안내(ghost)는 이 코드 칸에 없다 — 입력 칸은 그대로(가로 스크롤)
    await expect(page.locator("#yolo-config-cell")).toHaveAttribute("wrap", "off");
    await expect(page.locator("[data-ghost]")).toHaveCount(0);
    await expect(table.locator("tbody tr").nth(1).getByText("최고", { exact: true })).toBeVisible();
    await expect(table.getByText("최고", { exact: true })).toHaveCount(1);
    await expect(page.getByText("지금까지는 훈련 loss가 가장 낮은 판이 검증 정확도도 가장 높아요.")).toBeVisible();
    await expect(reversal).toHaveCount(0);

    await page.evaluate(([key, r]) => {
      const st = JSON.parse(localStorage.getItem(key as string)!);
      localStorage.setItem(key as string, JSON.stringify({ ...st, yolo_loss_runs: r }));
    }, [STATE_KEY, runs(96, 92)] as const);
    await page.reload();
    await page.getByRole("button", { name: "4단계 학습" }).click();
    await expect(reversal).toBeVisible();
    await expect(table.locator("tbody tr").nth(0).getByText("최고", { exact: true })).toBeVisible();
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
    await expect(page.getByRole("button", { name: "물 주기 (펌프 10초)" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "환기팬 켜기" })).toHaveCount(0);
    await page.getByRole("button", { name: "측정값 1회 전송" }).click();

    // 진행 배지 '센서' 완료 (ProgressBadge: 아이콘 + 낭독용 「완료」)
    await expect(page.getByText("센서 완료")).toBeVisible();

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

    // 습도 기준을 끝값(100)에 두고 자동측정을 켠 채 ③으로 — 자동측정은 ②를 떠나면 꺼진다(2026-10-22 하은 M6)
    await page.getByLabel("습도 (0~100퍼센트)").fill("100");
    await page.getByRole("button", { name: "자동측정 시작" }).click();

    // 위저드 3단계 — 이상치 탐정 화면 진입
    await nextBtn.click();
    await expect(page.getByRole("heading", { name: "이상치 탐정" })).toBeVisible();
    const sentBefore = ((await readState(page))?.sensor_readings ?? []).length;
    await page.waitForTimeout(2000); // 자동측정 간격(1.5초)보다 길게
    expect(((await readState(page))?.sensor_readings ?? []).length).toBe(sentBefore);

    // 탐정이 도는 동안 그래프는 이번 판 16개만, 가로축 1~16 순번(2026-10-22 H1).
    // 습도 기준 100 은 중간값으로 되돌아가 튄 값이 보인다(태윤).
    const xTicks = page.locator(".recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value");
    const sixteen = Array.from({ length: 16 }, (_, i) => String(i + 1));
    const playRound = async () => {
      await expect(page.getByText("습도가 튄 건 몇 번째였나요?")).toBeVisible({ timeout: 20_000 });
      await expect(xTicks).toHaveText(sixteen);
      const hums: number[] = (await readState(page)).sensor_readings.slice(-16).map((r: { hum: number }) => r.hum);
      const sorted = [...hums].sort((a, b) => a - b);
      expect(sorted[15] - sorted[7]).toBeGreaterThanOrEqual(15);
      return hums.indexOf(sorted[15]) + 1;
    };
    await page.getByRole("button", { name: "탐정 시작" }).click();
    const spike = await playRound();
    await page.getByRole("button", { name: String(spike), exact: true }).click();
    await expect(page.getByText(`정답: ${spike}번째에서 습도가 확 튀었어요`)).toBeVisible();
    // 다시 하기 → 곧바로 새 판, 그래프도 새 판 16개만
    await page.getByRole("button", { name: "다시 하기" }).click();
    await expect(page.getByText(/측정값을 보내는 중/)).toBeVisible();
    await playRound();

    // 위저드 4단계 — F6(U3-1): 내 데이터 SQL로 조회하기 (마지막 단계, 뒤 게이트 없음)
    await nextBtn.click();
    await expect(
      page.getByRole("heading", { name: "내 데이터 SQL로 조회하기" })
    ).toBeVisible();
    const sqlInput = page.getByLabel("SELECT 조회 SQL 입력");
    const runSqlBtn = page.getByRole("button", { name: "실행", exact: true });
    // 따라 치기 안내(2026-10-22): 빈 칸이면 판서(30장) 세 줄이 회색, ___ 에 값을 치면 그 뒤 안내가 이어지고,
    // 오타 줄은 회색이 숨고, 「select c」부터는 한 걸음 더 COUNT(*) 안내로 바뀐다.
    // 안내는 판서대로 키워드 대문자(2026-10-22 운영자)지만 소문자로 쳐도 회색이 이어진다
    const selectGhost = page.locator('[data-ghost="select-sql-input"] [data-ghost-rest]');
    await expect(selectGhost).toHaveText([
      "SELECT hum, soil, created_at",
      "FROM public.sensor_readings WHERE device_id = 'esp32-___'",
      "ORDER BY created_at DESC LIMIT ___;",
    ]);
    await sqlInput.fill("SELECT hum, soil, created_at\nFROM public.sensor_readings WHERE device_id = 'esp32-01");
    await expect(selectGhost).toHaveText(["", "'", "ORDER BY created_at DESC LIMIT ___;"]);
    await sqlInput.fill("SELCT hum");
    await expect(selectGhost).toHaveText(["", "FROM public.sensor_readings WHERE device_id = 'esp32-___'", "ORDER BY created_at DESC LIMIT ___;"]);
    await sqlInput.fill("select c");
    await expect(selectGhost).toHaveText(["OUNT(*) FROM public.sensor_readings WHERE device_id = 'esp32-___';", "", ""]);
    // (오류) 남의 보드 조회 거부
    await sqlInput.fill(
      "SELECT hum, soil, created_at FROM public.sensor_readings WHERE device_id = 'esp32-05' ORDER BY created_at DESC LIMIT 5;"
    );
    await runSqlBtn.click();
    await expect(
      page.getByText("내 보드(esp32-01)만 조회할 수 있어요", { exact: false })
    ).toBeVisible();
    // (정상) 판서(24장) 그대로 세 줄로 — Enter 는 줄바꿈일 뿐 실행하지 않고, Ctrl/⌘+Enter 로 실행하면
    // 방금 만든 내 행이 결과로 돌아온다 (2026-10-21 수업 시연: 판서는 여러 줄인데 앱이 한 줄만 받았다)
    const selectFound = page.getByText(/SELECT \d+: \d+개 행을 찾았어요/);
    await sqlInput.fill("");
    await sqlInput.pressSequentially(
      "SELECT hum, soil, created_at\nFROM public.sensor_readings WHERE device_id = 'esp32-01'\nORDER BY created_at DESC LIMIT 5;"
    );
    await expect(sqlInput).toHaveValue(/created_at\nFROM .*\nORDER BY/);
    await expect(selectGhost).toHaveText(["", "", ""]);
    await expect(selectFound).toHaveCount(0);
    await sqlInput.press("ControlOrMeta+Enter");
    await expect(selectFound).toBeVisible();

    // 소문자 키워드도 받는다(판서는 대문자, 2026-10-22 운영자 결정) → count 카드
    const countCard = page.getByText("COUNT(*)", { exact: true });
    await sqlInput.fill("select count(*) from public.sensor_readings where device_id = 'esp32-01';");
    await runSqlBtn.click();
    await expect(countCard).toBeVisible();
    // 줄 끝마다 ; → 다른 검사보다 먼저 짚고, 이전 결과(count 카드)는 지운다
    const brokenSql = "SELECT COUNT(*);\nFROM public.sensor_readings\nWHERE device_id = 'esp32-01';";
    await sqlInput.fill(brokenSql);
    await runSqlBtn.click();
    await expect(page.getByText("세미콜론(;)은 문장 맨 끝에 한 번만 붙여요.")).toBeVisible();
    await expect(countCard).toHaveCount(0);
    // ②에 다녀와도 SQL 칸 글이 남는다
    await page.getByRole("button", { name: "2단계 측정 실험" }).click();
    await expect(page.getByRole("heading", { name: "측정값 보내기" })).toBeVisible();
    await page.getByRole("button", { name: /^4단계 SQL 조회/ }).click();
    await expect(sqlInput).toHaveValue(brokenSql);
  });

  test("4b. STEP 3 실물 모드 — SQL 콘솔 엄격 검사(세미콜론·컬럼·남의 보드 거부, 소문자 키워드 허용)와 정상 실행·GPIO 채점", async ({
    page,
  }) => {
    // 교육용 Supabase REST를 라우트 목으로 대체해 실물 모드를 결정적으로 재현한다.
    //   (환경변수가 없는 빌드에서는 요청 자체가 없어 체험 모드가 되므로 skip)
    await lockRoom(page);
    const deviceId = REAL_DEVICE_ID;
    const patches: Record<string, unknown>[] = [];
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
    // 따라 치기 안내(판서 28장): 빈 칸이면 전체가 회색, 앞부분을 치면 나머지만, 이름(___)을 치고
    // 이어 치면 안내가 이어지고(소문자로 쳐도 대문자 안내가 이어진다), 오타가 나오면 그 줄 회색은 숨는다.
    // 회색 층은 스크린리더에서 빠지고 값은 그대로
    const lcdGhostLayer = page.locator('[data-ghost="lcd-sql-input"]');
    const lcdGhost = lcdGhostLayer.locator("[data-ghost-rest]").first();
    await expect(lcdGhost).toHaveText("UPDATE public.devices SET lcd_name = '___' WHERE id = 'esp32-___';");
    await lcdInput.fill("UPDATE public.devices SET ");
    await expect(lcdGhost).toHaveText("lcd_name = '___' WHERE id = 'esp32-___';");
    await lcdInput.fill("update public.devices set lcd_name = 'SEOYEON' wh");
    await expect(lcdGhost).toHaveText("ERE id = 'esp32-___';");
    await lcdInput.fill("UPDATE public.devices SAT");
    await expect(lcdGhost).toHaveText("");
    await expect(lcdGhostLayer).toHaveAttribute("aria-hidden", "true");
    await expect(lcdInput).toHaveValue("UPDATE public.devices SAT");

    // (오류 1) 판서 줄마다 세미콜론 → 다른 검사보다 먼저 「맨 끝에 한 번만」(2026-10-22 서연 M1)
    await lcdInput.fill(`UPDATE public.devices;\nSET lcd_name = 'HANA';\nWHERE id = '${deviceId}';`);
    await runBtn.click();
    await expect(page.getByText("세미콜론(;)은 문장 맨 끝에 한 번만 붙여요.")).toBeVisible();
    // (오류 2) 세미콜론 누락 거부
    await lcdInput.fill(`UPDATE public.devices SET lcd_name = 'HANA' WHERE id = '${deviceId}'`);
    await runBtn.click();
    await expect(page.getByText("세미콜론(;)으로 끝나야 해요")).toBeVisible();
    // (오류 3) 허용 외 컬럼 거부 — 임의 SQL 실행 차단
    await lcdInput.fill(`UPDATE public.devices SET led_name = 'HANA' WHERE id = '${deviceId}';`);
    await runBtn.click();
    await expect(page.getByText("lcd_name만 바꿀 수 있어요")).toBeVisible();
    // (오류 4) 남의 보드 거부
    await lcdInput.fill(`UPDATE public.devices SET lcd_name = 'HANA' WHERE id = 'esp32-05';`);
    await runBtn.click();
    await expect(page.getByText(`내 보드(${deviceId})만 바꿀 수 있어요`)).toBeVisible();
    // 오류 4건 동안 PATCH 요청은 한 건도 나가지 않았다
    expect(patches.filter((p) => "lcd_name" in p || "probe_pin" in p)).toHaveLength(0);

    // 정상 실행 → 성공 줄 + lcd_name PATCH 1건 (중간에 줄을 바꿔 써도 같은 문장으로 읽는다).
    // 키워드는 소문자도 받고(판서는 대문자, 2026-10-22), 따옴표 안 값은 친 글자 그대로 보낸다
    await lcdInput.fill(`update public.devices set lcd_name = 'HANA'\nwhere id = '${deviceId}';`);
    await runBtn.click();
    await expect(page.getByText("UPDATE 1: 1개 행이 바뀌었어요")).toBeVisible();
    expect(patches.filter((p) => p.lcd_name === "HANA")).toHaveLength(1);
    await nextBtn.click();

    // 위저드 3단계 — GPIO 탐구: 후보 밖 핀 거부 → 미배선 핀(26)으로 정상 실행 → 관찰·채점
    await expect(
      page.getByRole("heading", { name: "GPIO 탐구", exact: true })
    ).toBeVisible();
    const probeInput = page.getByLabel("GPIO 신호 보내기 SQL 입력");
    const probeGhost = page.locator('[data-ghost="probe-sql-input"] [data-ghost-rest]').first();
    await expect(probeGhost).toHaveText("UPDATE public.devices SET probe_pin = ___ WHERE id = 'esp32-___';");
    await probeInput.fill("UPDATE public.devices SET probe_pin = 18");
    await expect(probeGhost).toHaveText("WHERE id = 'esp32-___';");
    await probeInput.fill(`UPDATE public.devices SET probe_pin = 99 WHERE id = '${deviceId}';`);
    await runBtn.click();
    await expect(page.getByText("핀만 시험할 수 있어요")).toBeVisible();
    await probeInput.fill(`UPDATE public.devices SET probe_pin = 26 WHERE id = '${deviceId}';`);
    await runBtn.click();
    await expect(page.getByText("UPDATE 1: 1개 행이 바뀌었어요")).toBeVisible();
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
    await expect(page.getByText("무엇을 연결했는지(배선)", { exact: false })).toBeVisible();
  });

  test("4c. STEP 3 실물 모드 — migration-003 미적용 DB 폴백: LCD·GPIO 활동이 준비 안내로 잠긴다", async ({
    page,
  }) => {
    // lcd_name·probe_pin 컬럼이 없는 구 DB를 재현 — 확장 셀렉트에는 400, pump 셀렉트에는 정상 응답
    await lockRoom(page);
    const deviceId = REAL_DEVICE_ID;
    await page.route("**/rest/v1/sensor_readings**", (route) =>
      route.fulfill({ json: freshReadings() })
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

  // ━━━ STEP 3 ⑤ 물 주기 완료 판정 (2026-10-21) ━━━
  //   pump_on 을 false 로 되돌리는 것은 보드(급수 4초 뒤)와 migration-010 매분 정리(명령 시각부터 2분 넘게 안 가져간 명령) 둘이다.
  //   정리는 명령 시각(cmd_at)도 비우고 보드는 pump_on 만 되돌리므로, cmd_at 이 비면 바로 취소다. cmd_at 이 남았거나 칸이 없는
  //   DB(migration-010 전, cmdCol:false)면 펌웨어가 급수하고 pump_on 을 되돌린 다음에 측정값을 보내므로 그 뒤 측정값이 오는지로 가른다.
  //   보드·DB 는 전부 목이고, 30초·50초·3분 30초 기다림은 page.clock 으로 민다.
  //   pendingFor 를 주면 그만큼 묵은 급수 명령이 남은 채(다른 화면이 보냈거나 새로고침) 열고 누르지 않는다.
  async function openPumpStep(page: Page, { pendingFor, cmdCol = true, noPress = false }: { pendingFor?: number; cmdCol?: boolean; noPress?: boolean } = {}) {
    const cmdAt = new Date(Date.now() - (pendingFor ?? 0)).toISOString();
    const board = { pumpOn: pendingFor != null, newestId: 100, readingAt: Date.now(), cmdAt: pendingFor != null ? cmdAt : (null as string | null) };
    const pumpSends: unknown[] = [];
    await page.clock.install();
    await lockRoom(page);
    await page.addInitScript(() => localStorage.setItem("dg_gpiograded:1", "1")); // ③ 게이트를 지난 방
    await page.route("**/rest/v1/sensor_readings**", (route) =>
      route.fulfill({
        json: Array.from({ length: 5 }, (_, i) => ({
          id: board.newestId - i,
          device_id: REAL_DEVICE_ID,
          temp: 24,
          hum: 60,
          soil: 55,
          created_at: new Date(board.readingAt - i * 2000).toISOString(),
        })),
      })
    );
    await page.route("**/rest/v1/devices**", (route) =>
      route.fulfill({
        json: [deviceRow({ pump_on: board.pumpOn, lcd_name: "HANA", ...(pendingFor != null && { updated_at: cmdAt }), ...(cmdCol && { cmd_at: board.cmdAt }) })],
      })
    );
    await page.route("**/api/device", (route) => {
      const { patch } = route.request().postDataJSON() as { patch: Record<string, unknown> };
      if (patch.pump_on === true) {
        pumpSends.push(patch);
        board.pumpOn = true;
        board.cmdAt = new Date().toISOString();
      }
      return route.fulfill({ json: [deviceRow({ pump_on: board.pumpOn, lcd_name: "HANA", ...(cmdCol && { cmd_at: board.cmdAt }) })] });
    });
    await page.goto("/control/sensor");
    const realBadge = page.getByText("실물 모드").first();
    const powerBtn = page.getByRole("button", { name: /전원 (켜|끄)기/ });
    await expect(realBadge.or(powerBtn).first()).toBeVisible({ timeout: 30_000 });
    if (!(await realBadge.isVisible())) {
      test.skip(true, "교육용 Supabase 환경변수 미설정 빌드 — env 설정 시 검증");
    }
    const heading = page.getByRole("heading", { name: "실물 기계 움직여보기" });
    for (let i = 0; i < 6 && !(await heading.isVisible()); i++) {
      await page.getByRole("button", { name: "다음 ›" }).click();
    }
    await expect(heading).toBeVisible();
    if (pendingFor != null || noPress) return { board, pumpSends };

    // 보드가 막 꺼진 채(새 측정값 없음) 물 주기를 누르고 30초가 지난다
    board.readingAt = Date.now() - 5_000;
    // ROOM 1 은 펌프 힘이 약한 보드라 10초(lib/automation pumpRunMs, 펌웨어 config_edu.h 와 같은 목록)
    await page.getByRole("button", { name: "물 주기 (펌프 10초)" }).click();
    await expect(page.getByRole("button", { name: "급수 중… (10초)" })).toBeDisabled();
    await page.clock.fastForward(31_000);
    // 다시 보내지 않는다(true→true 는 새 명령이 아니다): 버튼은 잠긴 채 사실만 알린다
    await expect(page.getByRole("button", { name: "보드 응답 기다리는 중" })).toBeDisabled();
    await expect(page.getByRole("status").filter({ hasText: "아직 보드가 명령을 가져가지 않았어요" })).toBeVisible();
    expect(pumpSends).toHaveLength(1);
    return { board, pumpSends };
  }
  const pumpStatus = (page: Page) => page.getByRole("status").filter({ hasText: /급수|취소/ });

  test("4d. STEP 3 ⑤ 물 주기 — 응답 없던 보드가 다시 붙어 급수하면(측정값이 뒤따라 옴) 「급수를 마쳤어요」, 곧바로 다시 누르면 쉬는 중이라 보내지 않는다", async ({ page }) => {
    const { board, pumpSends } = await openPumpStep(page);
    await page.clock.fastForward(69_000); // 첫 누름 100초 뒤에야 붙는다(첫 누름 기준 95초 가드는 이미 지난 때)
    board.pumpOn = false; // 보드가 급수하고(1번 방은 10초) 스스로 되돌렸다(cmd_at 은 남는다)
    await expect(pumpStatus(page)).toContainText("보드가 급수했는지 확인하는 중이에요", { timeout: 10_000 });
    // 확인하는 동안에도 23번 탐구·캡스톤 가드가 닫혀 있게 급수 시각을 지금으로 찍는다
    expect(await page.evaluate(() => Date.now() - Number(localStorage.getItem("dg_pumpat:1")))).toBeLessThan(5_000);
    await page.waitForTimeout(3_000);
    board.newestId = 101; // 그다음에 측정값을 보낸다(firmware/src/main.cpp loop)
    board.readingAt = Date.now();
    await expect(pumpStatus(page)).toContainText("급수를 마쳤어요", { timeout: 10_000 });
    // 가드는 확인을 시작할 때(pump_on false 관측) 찍은 값 그대로다. 측정값 도착 시각으로 다시 찍어 늘리지 않는다
    expect(await page.evaluate(() => Date.now() - Number(localStorage.getItem("dg_pumpat:1")))).toBeGreaterThanOrEqual(2_500);
    // 보드 쿨다운은 방금 급수한 때부터라, 가드도 급수를 확인한 때부터 다시 센다
    await page.getByRole("button", { name: "물 주기 (펌프 10초)" }).click();
    await expect(page.getByRole("status").filter({ hasText: "쉬는 중이에요" })).toBeVisible();
    expect(pumpSends).toHaveLength(1);
  });

  test("4e. STEP 3 ⑤ 물 주기 — 매분 정리가 명령 시각까지 지우면 바로 「물을 주지 않았어요」, 그 뒤 켜진 보드의 첫 측정값을 급수로 보지 않는다", async ({ page }) => {
    const { board, pumpSends } = await openPumpStep(page);
    await page.clock.fastForward(94_000); // 첫 누름 125초 뒤 정리가 지웠다
    board.pumpOn = false;
    board.cmdAt = null;
    await expect(pumpStatus(page)).toContainText("명령이 취소돼 물을 주지 않았어요", { timeout: 10_000 });
    await expect(pumpStatus(page)).not.toContainText("확인하는 중");
    // 막 켜진 보드는 남은 명령이 없어 급수하지 않고 측정값만 보낸다(firmware/src/main.cpp loop)
    board.newestId = 101;
    board.readingAt = Date.now();
    await page.waitForTimeout(5_000);
    await expect(pumpStatus(page)).toContainText("명령이 취소돼 물을 주지 않았어요");
    // 가드를 다시 걸지 않았으니 바로 보낼 수 있다(쉬는 중 아님)
    await page.getByRole("button", { name: "물 주기 (펌프 10초)" }).click();
    await expect(page.getByRole("button", { name: "급수 중… (10초)" })).toBeDisabled();
    expect(pumpSends).toHaveLength(2);
  });

  test("4e-3. STEP 3 ⑤ 물 주기 — 누르고 30초 안에 선생님 초기화가 명령 시각까지 비우면 「급수를 마쳤어요」가 아니라 「물을 주지 않았어요」", async ({ page }) => {
    const { board, pumpSends } = await openPumpStep(page, { noPress: true });
    await page.getByRole("button", { name: "물 주기 (펌프 10초)" }).click();
    await expect(page.getByRole("button", { name: "급수 중… (10초)" })).toBeDisabled();
    await page.clock.fastForward(2_000);
    board.pumpOn = false; // /api/reset 이 서비스 키로 pump_on·cmd_at 을 비웠다(보드는 아직 안 가져감)
    board.cmdAt = null;
    await expect(pumpStatus(page)).toContainText("명령이 취소돼 물을 주지 않았어요", { timeout: 10_000 });
    await expect(pumpStatus(page)).not.toContainText("급수를 마쳤어요");
    expect(pumpSends).toHaveLength(1);
  });

  test("4e-2. STEP 3 ⑤ 물 주기 — 명령 시각 칸이 없는 DB(migration-010 전)에서 남은 명령이 지워지면(측정값 없음) 50초 뒤 「자동으로 취소됐어요」", async ({ page }) => {
    const { board } = await openPumpStep(page, { cmdCol: false });
    board.pumpOn = false; // 정리가 지웠다. 보드는 여전히 꺼져 있다
    await expect(pumpStatus(page)).toContainText("보드가 급수했는지 확인하는 중이에요", { timeout: 10_000 });
    await page.clock.fastForward(21_000);
    await expect(pumpStatus(page)).toContainText("보드가 급수했는지 확인하는 중이에요"); // 측정값이 45초까지 늦을 수 있어 20초로는 판정하지 않는다
    await page.clock.fastForward(30_000);
    await expect(pumpStatus(page)).toContainText("자동으로 취소됐어요", { timeout: 10_000 });
    await expect(page.getByRole("button", { name: "물 주기 (펌프 10초)" })).toBeEnabled();
  });

  test("4f. STEP 3 ⑤ 물 주기 — 묵은 명령이 남은 채 열면 바로 「보드 응답 기다리는 중」, 3분 30초 넘게 그대로면 「선생님께 알려 주세요」", async ({ page }) => {
    const { pumpSends } = await openPumpStep(page, { pendingFor: 40_000 });
    await expect(page.getByRole("button", { name: "보드 응답 기다리는 중" })).toBeDisabled();
    await expect(page.getByText("△ 보드 응답 없음")).toBeVisible();
    await page.clock.fastForward(211_000); // 매분 정리가 돌지 않는다(pg_cron 꺼짐)
    await expect(page.getByRole("status").filter({ hasText: "자동 취소가 되지 않았어요. 선생님께 알려 주세요." })).toBeVisible();
    await expect(page.getByRole("button", { name: "보드 응답 기다리는 중" })).toBeDisabled();
    expect(pumpSends).toHaveLength(0);
  });

  test("4f-2. STEP 3 ⑤ 물 주기 — 명령 시각부터 4분 넘게 남은 명령으로 열면 곧바로 「선생님께 알려 주세요」", async ({ page }) => {
    const { pumpSends } = await openPumpStep(page, { pendingFor: 600_000 });
    await expect(page.getByRole("status").filter({ hasText: "자동 취소가 되지 않았어요. 선생님께 알려 주세요." })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("button", { name: "보드 응답 기다리는 중" })).toBeDisabled();
    expect(pumpSends).toHaveLength(0);
  });

  // 권한 줄은 권한 거부(NotAllowedError)일 때만: 카메라가 없으면(NotFoundError) 붙지 않는다(G3-1)
  for (const [err, denied] of [["NotAllowedError", true], ["NotFoundError", false]] as const) {
    test(`5b-2. 웹캠 ${err}: STEP 2 ② 오류에 권한 줄이 ${denied ? "있다" : "없다"}`, async ({ page }) => {
      await lockRoom(page, "12");
      await page.addInitScript((name) => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("e2e", name as string));
      }, err);
      // ② 는 견본을 불러와야 열린다 — 테스트 모드 칩으로 바로 간다(「웹캠 켜기」는 견본과 상관없이 눌린다)
      await enableTestMode(page, TEST_PIN);
      const deniedLine = page.getByText("카메라 권한이 막혀 웹캠을 열 수 없어요. 선생님께 알려 주세요.");
      await page.goto("/control/yolo");
      await page.getByRole("button", { name: "2단계 내 사진 찍기" }).click();
      await page.getByRole("button", { name: "웹캠 켜기" }).click();
      if (denied) await expect(deniedLine.first()).toBeVisible();
      else {
        await expect(page.getByText("웹캠을 열 수 없어요. 선생님께 알려 주세요.", { exact: true })).toBeVisible();
        await expect(deniedLine).toHaveCount(0);
      }
    });
  }


  test("7. 퀴즈 — 문항 10개·임의 답 선택 후 채점 동작", async ({ page }) => {
    await lockRoom(page);
    await page.goto("/control/quiz");

    const QUIZ_COUNT = 10;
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
    await expect(page.getByText(/^최고 점수/)).toHaveCount(0); // 첫 채점엔 이번 점수만
  });

  test("7b. 퀴즈 — 다시 풀어 낮게 나와도 최고 점수가 남고, 선생님 확인에도 최고 점수", async ({ page }) => {
    await lockRoom(page);
    await page.addInitScript(
      ([key, state]) => localStorage.setItem(key as string, JSON.stringify(state)),
      [STATE_KEY, { ...seededState(), quiz: { score: 9, total: 10, at: new Date().toISOString() } }] as const
    );
    await page.goto("/control/quiz");
    await expect(page.getByText("최고 점수 9/10")).toBeVisible();
    const fieldsets = page.locator("fieldset");
    for (let i = 0; i < 10; i++) await fieldsets.nth(i).locator("label").first().click(); // 1번 첫 보기 O 는 오답 → 9점 이하
    await page.getByRole("button", { name: "채점하기" }).click();
    await expect(page.getByText("이번 점수")).toBeVisible();
    await expect(page.getByText("최고 점수 9/10")).toBeVisible();
    expect((await readState(page)).quiz.score).toBe(9);
    await page.getByRole("button", { name: "선생님 확인" }).click();
    await expect(page.getByText("최고 9/10")).toBeVisible();
  });

  test("8. 초기화 — 키·상태 시드 후 '이 방 초기화'로 모두 삭제, 방 잠금도 풀려 방 선택 화면으로", async ({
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

    // 방 잠금이 풀려 방 선택 화면으로 돌아온다 — 다음 반은 방 번호부터 다시 고른다
    await expect(page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("dg_sim_room"))).toBeNull();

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
    expect(Object.keys(state.stations).sort()).toEqual(["auto", "sensor", "weather", "yolo"]);
    expect(state.quiz).toBeNull();

    // 같은 방을 다시 고르면 빈 허브(0/4)로 시작한다
    await page.getByRole("button", { name: `${ROOM}번 방`, exact: true }).click();
    await expect(page.getByText("0 / 4")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("dg_sim_room"))).toBe(ROOM);
  });

  // 초기화가 놓치던 것들 — 지울 키를 손으로 나열하던 시절에 새 활동이 추가될 때마다
  // 하나씩 빠졌다. 특히 dg_wizard:<스텝>:<방>:<variant> 는 방 번호가 키 **중간**에 있어
  // 접두사 스윕에서도 살아남았고, 그 결과 초기화 직후 STEP 3 이 3단계에서 가짜 ✓ 와 함께
  // 열렸다. 방 이름표가 붙은 저장분이 하나도 안 남는지 통째로 단언한다.
  test("8b. 초기화 — 방 이름표가 붙은 저장분이 하나도 안 남는다 (위저드 variant 포함)", async ({
    page,
  }) => {
    await lockRoom(page);
    await page.addInitScript((room) => {
      const seed: Record<string, string> = {
        [`dg_kma_key:${room}`]: "TESTKEY1234567890ABCDEF",
        [`dg_urlparts:${room}`]: JSON.stringify(["protocol", "host"]),
        [`dg_farmvars:${room}`]: JSON.stringify({ soil: true, hum: true }), // 예전 캡스톤 저장분도 쓸려 나간다
        [`dg_automode:${room}`]: "virtual", // STEP 4 체험 모드 선택
        // 9회차 신설 — 마지막 급수 시각(두 화면 공용 시계)·체험 ② 전송 근거
        [`dg_pumpat:${room}`]: String(Date.now()),
        [`dg_sent:${room}:virtual`]: "1",
        [`dg_wizard:sensor:${room}`]: JSON.stringify({ i: 2, done: ["board", "lcd"] }),
        [`dg_wizard:sensor:${room}:real`]: JSON.stringify({ i: 5, done: ["board", "lcd", "gpio"] }),
        [`dg_wizard:sensor:${room}:virtual`]: JSON.stringify({ i: 2, done: ["power"] }),
        [`dg_wizard:weather:${room}`]: JSON.stringify({ i: 2, done: ["guide", "editor"] }),
        // 다른 방·전역 키는 남아야 한다
        "dg_wizard:sensor:11:real": JSON.stringify({ i: 3, done: ["board"] }),
        "dg_sim_state:11": JSON.stringify({ stations: {} }),
        dg_lang: "ko",
      };
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    }, ROOM);
    await page.goto("/control");

    page.on("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "이 방 초기화 (처음부터 다시)" }).click();
    await expect(page.getByText("선생님이 알려준 내 방 번호를 눌러 시작해요")).toBeVisible();

    const left = await page.evaluate(
      (room) =>
        Object.keys(localStorage).filter(
          (k) => k.startsWith("dg_") && (k.endsWith(`:${room}`) || k.includes(`:${room}:`))
        ),
      ROOM
    );
    // dg_sim_state:<방> 은 resetRoom 이 빈 상태로 다시 쓰므로 남는 것이 정상 — 그 외에는 없어야 한다
    expect(left).toEqual([STATE_KEY]);

    // 다른 방·전역 설정은 건드리지 않는다
    expect(
      await page.evaluate(() => [
        localStorage.getItem("dg_wizard:sensor:11:real"),
        localStorage.getItem("dg_sim_state:11"),
        localStorage.getItem("dg_lang"),
      ])
    ).not.toContain(null);
  });

  // 영어 화면 diagnoses 표는 저장값(한국어)을 표시만 바꾼다
  test("6f. 허브 — 영어 diagnoses 표의 crop·label 표시, STEP 2 카드는 두 모델 문구", async ({ page }) => {
    await lockRoom(page);
    await page.addInitScript(
      ([key, state]) => {
        localStorage.setItem(key as string, JSON.stringify(state));
      },
      [
        STATE_KEY,
        {
          ...seededState(),
          diagnoses: [
            { id: 1, created_at: new Date().toISOString(), crop: "딸기", label: "병해 의심", confidence: 91 },
            { id: 2, created_at: new Date().toISOString(), crop: "딸기", label: "다 익음 · 익음 정도 87%", confidence: 80 },
            { id: 3, created_at: new Date().toISOString(), crop: "딸기", label: "반쯤 익음~다 익음 사이 · 익음 점수 72점", confidence: 61 },
          ],
        },
      ] as const
    );
    await page.goto("/control");
    await expect(page.getByText("잎·딸기 AI 두 개를 학습시켜요")).toBeVisible();
    await page.evaluate(() => localStorage.setItem("dg_lang", "en"));
    await page.reload();
    await expect(page.getByText("Train leaf and strawberry AIs")).toBeVisible();
    const table = page.getByRole("table").filter({ hasText: "conf" });
    await expect(table.getByText("Strawberry")).toHaveCount(3);
    await expect(table.getByText("Possible disease")).toBeVisible();
    await expect(table.getByText(/^Ripe\s·\sripeness score 87$/)).toBeVisible(); // 옛 저장분 「익음 정도 87%」
    await expect(table.getByText(/^Between half-ripe and ripe\s·\sripeness score 72$/)).toBeVisible();
    await expect(table.getByText("딸기")).toHaveCount(0);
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

  test("10. STEP 1~4·AI 성능 대결 헤더에서 선생님 확인 화면을 바로 열 수 있다", async ({ page }) => {
    // 교사가 순회 없이 "다 같이 화면 들어보세요"를 하려면 학생이 허브로 돌아갈 필요가 없어야 한다
    await lockRoom(page);
    await page.route("**/rest/v1/**", (route) => route.abort());
    for (const path of [
      "/control/weather",
      "/control/yolo",
      "/control/sensor",
      "/control/auto",
      "/control/battle",
    ]) {
      await page.goto(path);
      await page.getByRole("button", { name: "선생님 확인" }).click();
      await expect(page.getByRole("dialog", { name: "선생님 확인 화면" })).toBeVisible();
      await expect(page.getByText("R01-", { exact: false })).toBeVisible();
      await page.getByRole("button", { name: "닫기" }).click();
    }
    // 대결 화면에도 방·스테이션 진행 배지가 붙었다
    await expect(page.getByText("방 01")).toBeVisible();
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

    // 학생 화면에는 테스트 모드 스위치가 없다 — /teacher 「이 PC 정리」로 옮겼다
    await expect(page.getByRole("button", { name: "테스트 모드", exact: true })).toHaveCount(0);

    // 테스트 모드 — 비밀번호는 서버(/api/test-mode)가 검사한다
    await page.goto("/teacher");
    const pinBox = page.getByLabel("테스트 모드 비밀번호");
    await pinBox.fill("틀린비번");
    await page.getByRole("button", { name: "테스트 모드 켜기" }).click();
    await expect(page.getByText("비밀번호가 맞지 않아요.")).toBeVisible();
    await pinBox.fill(TEST_PIN);
    await page.getByRole("button", { name: "테스트 모드 켜기" }).click();
    await expect(page.getByText("이 PC는 테스트 모드가 켜져 있습니다.")).toBeVisible();

    await page.goto("/control/sensor");
    await expect(nextBtn).toBeEnabled();
    await expect(step2Chip).toBeEnabled();

    // AI 성능 대결 게이트도 같은 규칙으로 풀린다 — 0/4 인데도 STEP 4 화면에 입구가 바로 생기고 화면이 열린다
    await page.goto("/control");
    await expect(page.getByRole("link", { name: "AI 성능 대결 →" })).toHaveCount(0);
    await page.goto("/control/auto");
    await page.getByRole("link", { name: "AI 성능 대결 →" }).click();
    await expect(page.getByRole("heading", { name: "AI 성능 대결", exact: true })).toBeVisible();
    await page.goto("/control/sensor");

    // 끄면 잠금이 그대로 돌아온다 — 끄기는 모든 화면 위 노란 띠에 있다
    await page.getByRole("button", { name: "테스트 모드 끄기" }).click();
    await expect(nextBtn).toBeDisabled();
    await expect(step2Chip).toBeDisabled();
  });
  test("12b. AI 성능 대결 게이트 — 허브에는 입구가 없고(4/4 여도), 4/4 전에는 직접 들어가도 잠기며, 4/4 면 열린다 · 옛 STEP 4 카메라 완료는 세지 않는다", async ({
    page,
  }) => {
    await lockRoom(page);
    await page.route("**/api/battle", (route) => route.fulfill({ json: { rows: [], max: { leaf: 100, ripeness: 90 } } }));
    await page.goto("/control");
    await expect(page.getByText("0 / 4")).toBeVisible();
    await expect(page.getByRole("link", { name: "AI 성능 대결 →" })).toHaveCount(0);
    // 4/4 전 허브의 주 버튼은 다음 STEP 으로 간다. 테스트 모드 스위치는 /teacher 에만 있다
    await expect(page.getByRole("link", { name: "STEP 1 시작 →" })).toBeVisible();
    await expect(page.getByRole("button", { name: "테스트 모드", exact: true })).toHaveCount(0);

    // 주소로 직접 들어가도 잠김 카드만 보인다
    await page.goto("/control/battle");
    await expect(page.getByRole("heading", { name: "AI 성능 대결은 아직 잠겨 있어요" })).toBeVisible();
    await expect(page.getByRole("button", { name: "대결 시작" })).toHaveCount(0);
    await page.getByRole("link", { name: "허브로 돌아가기 →" }).click();
    await expect(page).toHaveURL(/\/control$/);

    // 예전 저장분(STEP 4 = 카메라)은 네 번째 STEP 으로 세지 않는다 — 3/4, STEP 4 카드는 /control/auto
    const s = seededState();
    const old = { ...s, stations: { weather: s.stations.weather, yolo: s.stations.yolo, sensor: s.stations.sensor, camera: { active: true, payload: {} } } };
    await page.evaluate(([key, state]) => localStorage.setItem(key as string, JSON.stringify(state)), [STATE_KEY, old] as const);
    await page.reload();
    await expect(page.getByText("3 / 4")).toBeVisible();
    await expect(page.getByRole("link", { name: "STEP 4 시작 →" })).toHaveAttribute("href", "/control/auto");
    await expect(page.getByRole("link", { name: "AI 성능 대결 →" })).toHaveCount(0);

    // 4/4 시드 → 허브에는 여전히 입구가 없고(STEP 4 화면에 생긴다, e2e/auto.spec), 대결 화면은 열린다
    await page.evaluate(([key, state]) => localStorage.setItem(key as string, JSON.stringify(state)), [STATE_KEY, s] as const);
    await page.reload();
    await expect(page.getByText("4 / 4")).toBeVisible();
    await expect(page.getByRole("link", { name: "AI 성능 대결 →" })).toHaveCount(0);
    await page.goto("/control/battle");
    await expect(page.getByRole("heading", { name: "AI 성능 대결", exact: true })).toBeVisible();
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

    // 번들 견본을 한 장도 안 불러도, 업로드만으로 클래스당 5장(시험 1 · 검증 1 · 학습 3)을 채우면 학습이 열린다
    await fileInputs
      .first()
      .setInputFiles(["public/train-samples/healthy/healthy_04.jpg", "public/train-samples/healthy/healthy_05.jpg"]);
    await fileInputs.nth(1).setInputFiles([
      "public/train-samples/diseased/blight_04.jpg",
      "public/train-samples/diseased/blight_05.jpg",
      "public/train-samples/diseased/wilt_01.jpg",
      "public/train-samples/diseased/wilt_02.jpg",
      "public/train-samples/diseased/wilt_03.jpg",
    ]);
    await expect(page.getByRole("button", { name: "다음 \u203a" })).toBeEnabled({
      timeout: 60_000,
    });
  });

  // AI 엔진(MobileNet 2.7MB) 로딩에는 상한이 없었다 — 응답이 끝나지 않으면 「AI 엔진 준비 중…」
  // 한 줄만 남고 ① 견본 불러오기 버튼이 영영 안 열려 STEP 2(33분, 수업의 핵심)가 통째로 멈춘다.
  // 교실 AP 에서 15대가 동시에 받는 자리가 정확히 이 모양이다. 오래 걸린다는 사실을 말하고
  // 다시 받을 길을 주는지 단언한다. (6회차 STEP 4 카메라·1회차 STEP 2 웹캠과 같은 계열)
  test("13c. STEP 2 — AI 엔진 로딩이 끝나지 않으면 그 사실을 말하고 다시 받을 길을 준다", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await lockRoom(page);
    // 모델 파일 요청을 영원히 붙잡아 둔다 (fulfill·continue 를 부르지 않는다)
    await page.route("**/models/**", () => {});
    await page.goto("/control/yolo");

    // 처음에는 평범한 "준비 중" 배지 · ① 게이트는 잠겨 있다
    await expect(page.getByText("AI 엔진 준비 중", { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("button", { name: "건강한 잎 견본 불러오기" })).toBeDisabled();

    // 20초를 넘기면 사실대로 말하고 탈출로(다시 받기)를 준다
    await expect(
      page.getByText("AI 엔진 받아오기가 오래 걸리고 있어요", { exact: false })
    ).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: "AI 엔진 다시 받기" })).toBeEnabled();
    await expect(page.getByText("AI 엔진 준비 중", { exact: false })).toHaveCount(0);
  });

  // ① 내 사진 올리기도 ② 촬영과 같은 견본 거르기(captureGate)를 거친다 — 견본과 너무 다른 사진(여기서는 교실
  // 키트 사진)은 학습 데이터에 넣지 않고 장수를 한 줄로 알린다. 견본을 안 불러온 채라 견본 파일을 따로 받아 기준을 만든다.
  test("13e. STEP 2 ① — 견본과 너무 다른 사진(키트 사진)은 올려도 학습 데이터에 안 들어간다", async ({ page }) => {
    test.setTimeout(180_000);
    await lockRoom(page);
    await page.goto("/control/yolo");
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({ timeout: 120_000 });
    const healthyCard = page.locator("div").filter({ hasText: /^\u25cf건강한 잎/ }).first();
    await page
      .locator('input[type="file"]')
      .first()
      // public/deck 은 빌드 때 deck/ 에서 복사되는 생성물(.gitignore)이라 git 원본 deck/ 를 쓴다
      .setInputFiles(["deck/assets/img/kit-front.jpg", "public/train-samples/healthy/healthy_01.jpg"]);
    await expect(page.getByText("1장을 넣었어요. 1장은 견본과 너무 달라 넣지 않았어요.")).toBeVisible({ timeout: 120_000 });
    await expect(healthyCard.getByText("1장")).toBeVisible();
    await expect(page.getByText("내", { exact: true })).toHaveCount(1);
  });

  // ② 웹캠은 전원이 하는 필수 단계다. getUserMedia 가 실패하면 camBlocked 로 잠금이 풀리지만,
  // "열리기는 했는데 프레임이 안 오는" 자리(다른 앱이 카메라를 잡고 있는 PC, 가상 카메라 장치)는
  // 성공 경로로 들어와 놓고 첫 프레임이 없어 캡처 버튼이 끝내 안 열린다 — 학생이 영구히 멈춘다.
  // 첫 프레임 대기 시간을 넘기면 잠금이 풀리는지 실제로 확인한다.
  // ④ 「코드가 어려우면 슬라이더로」를 연 채 ③에 다녀와도 막힘 이유가 한 곳에 보여야 한다(A075 회귀)
  test("13f. STEP 2 ④: 슬라이더 칸을 연 채 ③에 다녀와도 막힘 이유가 한 번 보인다", async ({ page }) => {
    await lockRoom(page, "12");
    // 견본 없이 ④ 에서 연다(④ 는 앞 단계를 마쳐야 열려 테스트 모드 칩으로 간다). 막힘 이유는 「1단계 견본 데이터에서…」
    await enableTestMode(page, TEST_PIN);
    await page.goto("/control/yolo");
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({ timeout: 90_000 });
    await page.getByRole("button", { name: "4단계 학습" }).click();
    const reason = page.getByText("1단계 견본 데이터에서 클래스마다", { exact: false });
    await expect(reason.filter({ visible: true })).toHaveCount(1); // 닫힌 칸 안 문장은 DOM 에 있어도 안 보인다
    await page.getByText("코드가 어려우면 슬라이더로").click();
    await expect(reason.filter({ visible: true })).toHaveCount(1); // 닫힌 칸 안 문장은 DOM 에 있어도 안 보인다
    await page.getByRole("button", { name: "3단계 시험 문제" }).click();
    await page.getByRole("button", { name: "4단계 학습" }).click();
    await expect(reason.filter({ visible: true })).toHaveCount(1); // 닫힌 칸 안 문장은 DOM 에 있어도 안 보인다
  });

  // 인쇄물(docs/print/딸기익음_사진.html) 9장과 시험 문제에서 빼는 목록(PRINTED_SAMPLES)이 같아야 한다(A037)
  test("13g. 딸기 익음 인쇄 사진 9장 = 시험 문제 자동·다시 뽑기에서 빼는 목록", async () => {
    const { readFileSync } = await import("node:fs");
    const printed = [...readFileSync("docs/print/딸기익음_사진.html", "utf8").matchAll(/train-samples\/(\w+\/\w+)\.jpg/g)].map((m) => m[1]);
    const src = readFileSync("app/control/yolo/page.tsx", "utf8");
    const list = /const PRINTED_SAMPLES = new Set\(\s*\[([^\]]+)\]/.exec(src)?.[1] ?? "";
    const excluded = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(printed).size).toBe(9);
    expect([...excluded].sort()).toEqual([...new Set(printed)].sort());
  });

  test("13b. STEP 2 ② — 카메라가 열려도 프레임이 안 오면 그 사실을 말한다 · ② 는 선택이라 다음은 늘 열림", async ({
    page,
  }) => {
    test.setTimeout(360_000);
    await lockRoom(page);
    // 트랙이 없는 스트림 — getUserMedia 는 성공하지만 <video>는 첫 프레임을 못 받는다
    await page.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true,
        value: async () => new MediaStream(),
      });
    });
    await page.goto("/control/yolo");
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({
      timeout: 120_000,
    });

    // ① 견본을 채워 ②로 넘어간다
    await page.getByRole("button", { name: "건강한 잎 견본 불러오기" }).click();
    await expect(page.getByText("100장", { exact: true })).toHaveCount(1, { timeout: 180_000 });
    await page.getByRole("button", { name: "병해 잎 견본 불러오기" }).click();
    await expect(page.getByText("100장", { exact: true })).toHaveCount(2, { timeout: 180_000 });
    const nextBtn = page.getByRole("button", { name: "다음 ›" });
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();

    await expect(
      page.getByRole("heading", { name: "웹캠으로 내 데이터 만들기" })
    ).toBeVisible();
    await expect(nextBtn).toBeEnabled(); // ② 는 선택 — 한 장도 안 찍어도 다음으로 간다
    await page.getByRole("button", { name: "웹캠 켜기" }).click();

    // 첫 프레임이 끝내 안 와도 그 사실을 화면이 말해 줘야 한다
    await expect(page.getByText("카메라가 켜졌는데 화면이 안 들어와요")).toBeVisible({
      timeout: 30_000,
    });
    await expect(nextBtn).toBeEnabled();
  });

  // 실험③ 「AI는 어디를 봤을까」— 순수 추가 셀. 실험①(⑥ 데이터 실험)·②(⑦ 판단보류 실험)와
  // 같은 카드 문법·게이트(evaluated)를 쓴다. 테스트 모드로 단계 이동만 자유롭게 하고(웹캠
  // 촬영·홀드아웃 고르기는 실제로 하지 않아도 됨), 학습·평가는 실제로 돌려 진짜 모델로 검증한다.
  test("13d. STEP 2 실험③ — 게이트 상태 → 학습 완료 시드 후 셀 열림 → 히트맵 캔버스", async ({
    page,
  }) => {
    test.setTimeout(420_000);
    await lockRoom(page);
    // 테스트 모드 — 단계 잠금 없이 자유롭게 오가며 게이트 상태부터 확인한다
    await enableTestMode(page, TEST_PIN);
    await page.goto("/control/yolo");
    await expect(page.getByText("AI 준비 완료", { exact: false })).toBeVisible({
      timeout: 120_000,
    });
    await expect(page.getByText("이 PC는 테스트 모드예요", { exact: false })).toBeVisible();

    // ── 게이트 상태 — 학습·평가 전에는 잠긴 안내만 보이고, 실행 버튼·사진 그리드는 없다 ──
    await page.getByRole("button", { name: "7단계 판단보류 실험" }).click();
    await expect(
      page.getByRole("heading", { name: "실험 ③ · AI는 어디를 봤을까" })
    ).toBeVisible();
    await expect(
      page.getByText("학습·평가를 마치면 이 실험도 할 수 있어요", { exact: false })
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /실험 ③ 실행/ })).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "히트맵을 볼 사진 고르기" })
    ).toHaveCount(0);

    // ── 학습 완료 시드 — 견본을 채우고 실제로 학습·평가를 마친다 (테스트 모드라 웹캠
    //    촬영·홀드아웃 직접 고르기는 건너뛴다 — 실험③은 evaluated 만 보고 열린다) ──
    await page.getByRole("button", { name: "1단계 견본 데이터" }).click();
    await page.getByRole("button", { name: "건강한 잎 견본 불러오기" }).click();
    await expect(page.getByText("100장", { exact: true })).toHaveCount(1, {
      timeout: 180_000,
    });
    await page.getByRole("button", { name: "병해 잎 견본 불러오기" }).click();
    await expect(page.getByText("100장", { exact: true })).toHaveCount(2, {
      timeout: 180_000,
    });

    const nextBtn = page.getByRole("button", { name: "다음 ›" });
    await nextBtn.click(); // ① → ②(웹캠, 테스트 모드라 촬영 없이 통과)
    await expect(
      page.getByRole("heading", { name: "웹캠으로 내 데이터 만들기" })
    ).toBeVisible();
    await nextBtn.click(); // ② → ③(시험 문제, 기본 자동 선택 그대로)
    await expect(page.getByRole("heading", { name: "시험 문제 고르기" })).toBeVisible();
    await nextBtn.click(); // ③ → ④(학습)
    await expect(page.getByRole("heading", { name: "학습", exact: true })).toBeVisible();

    // epoch 최소값(5)으로 빠르게 — 값은 실측치, 실험③은 이 진짜 모델로 판정한다
    const configCell = page.locator("#yolo-config-cell");
    await configCell.fill('config = {"epochs": 5, "learning_rate": 0.001}');
    await page.getByRole("button", { name: "실행", exact: true }).click();
    await expect(page.getByRole("button", { name: "다시 실행" })).toBeVisible({
      timeout: 120_000,
    });

    await nextBtn.click(); // ④ → ⑤(평가)
    await expect(page.getByRole("heading", { name: "시험 평가(홀드아웃)" })).toBeVisible();
    await page.getByRole("button", { name: "시험 채점 시작" }).click();
    await expect(page.getByRole("button", { name: "다시 채점하기" })).toBeVisible({
      timeout: 60_000,
    });

    // ── 셀 열림 — 평가를 마치면(evaluated) 실험③이 사진 고르기로 바뀐다 ──
    await page.getByRole("button", { name: "7단계 판단보류 실험" }).click();
    await expect(
      page.getByText("학습·평가를 마치면 이 실험도 할 수 있어요", { exact: false })
    ).toHaveCount(0);
    const photoGrid = page.getByRole("region", { name: "히트맵을 볼 사진 고르기" });
    await expect(photoGrid).toBeVisible();
    const runExpBtn = page.getByRole("button", { name: /실험 ③ 실행/ });
    await expect(runExpBtn).toBeDisabled(); // 아직 사진을 안 골랐다

    // ── 사진 선택·실행 ──
    const photoBtn = photoGrid.locator("button").first();
    await expect(photoBtn).toHaveAccessibleName(/이 사진으로 히트맵 만들기/);
    await photoBtn.click();
    await expect(photoBtn).toHaveAccessibleName(/지금 고른 사진/);
    await expect(runExpBtn).toBeEnabled();
    await runExpBtn.click();

    // ── 히트맵 캔버스가 그려짐 — 판정·신뢰도 표시 ──
    const canvas = page.getByRole("img", { name: /히트맵이 그려진 사진/ });
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    // 위치는 「AI가 본 자리」가 아니라 히트맵 색으로 말한다(칸 값이 모두 같으면 위치를 말하지 않는다)
    await expect(canvas).toHaveAccessibleName(/(히트맵에서 가장 빨간 자리는 사진 .+(이에요|예요)|히트맵: 위치별 차이 없음)$/);
    // 화면에 보이는 신뢰도 표시만 잡는다 — 같은 값이 sr-only 상태 문구
    // ("실험 ③ 결과 — …, 신뢰도 74.5%. 히트맵이 그려졌어요.")에도 들어 있어,
    // 텍스트만으로 고르면 낭독용 문단까지 함께 걸려 두 개가 매칭된다.
    await expect(
      page.getByText(/신뢰도 \d+(\.\d+)?%/).filter({ hasNotText: "히트맵이 그려졌어요" })
    ).toBeVisible();
    // 색 설명은 방식마다 다르다: 특징 반응 지도는 「표준 CAM·Grad-CAM은 아니에요」(아래에서 local-score 인지 확인한다)
    await expect(page.getByText(/표준 CAM·Grad-CAM은 아니에요/)).toBeVisible();
    await expect(page.getByText(/색은 사진 안에서 견준 값/)).toBeVisible();

    // 1순위(특징 반응 지도)가 됐는지 2순위(가림 실험) 폴백으로 떨어졌는지 — 알파채널 존재 여부만 보던
    // 예전 검사(캔버스가 원본 사진만으로도 항상 통과)와 달리, 실제로 판정 파이프라인(local-score/
    // occlusion 중 하나)이 결과를 냈는지를 값으로 확인한다.
    const resultBlock = page.locator("[data-cam-method]");
    await expect(resultBlock).toBeVisible();
    // 실측: 지금 모델(public/models/mobilenet_v2_050_224)·이 브라우저 환경에서는 항상 특징 반응 지도가
    // 된다(FEATURE_MAP_NODE 노드가 실제로 존재) — 느린 가림 실험 폴백으로 매번 떨어지는 회귀를
    // (occlusion 도 결과를 내므로 이전 검사로는 못 잡던 자리) 여기서 값으로 잡는다.
    await expect(resultBlock).toHaveAttribute("data-cam-method", "local-score");
    // 실험 ③ 은 학습 묶음 사진이라 범위 검사를 하지 않고(A012), 잎 모드 이름은 ⑧ 진단과 같다(「병해 잎」이 아니라 「병해 의심」)
    await expect(resultBlock).not.toContainText("학습 범위 밖");
    await expect(resultBlock.getByText(/^\s*(병해 의심|건강한 잎|판단보류)\s*$/).first()).toBeVisible();

    // 오버레이가 grid·opacity 값을 실제로 반영해 그려지는지 — 격자 칸 여러 자리를 표본으로
    // 찍어 RGBA를 비교한다. 오버레이를 칠하는 이중 for 루프를 통째로 지워도(예전 검사는 이걸
    // 못 잡았다) drawImage로 그린 원본 사진만 남아, 투명도를 바꿔도 픽셀이 안 바뀐다 — 그
    // 회귀를 여기서 잡는다.
    const samplePixels = () =>
      canvas.evaluate((el) => {
        const c = el as HTMLCanvasElement;
        const ctx = c.getContext("2d")!;
        const fracs = [0.15, 0.5, 0.85];
        const out: number[] = [];
        for (const fy of fracs) {
          for (const fx of fracs) {
            const x = Math.min(c.width - 1, Math.floor(fx * c.width));
            const y = Math.min(c.height - 1, Math.floor(fy * c.height));
            out.push(...Array.from(ctx.getImageData(x, y, 1, 1).data));
          }
        }
        return out;
      });
    const setOpacity = (val: string) =>
      opacitySlider.evaluate((el, v) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
        setter.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }, val);
    const opacitySlider = page.getByLabel("히트맵 오버레이 투명도 (0~100)");
    const atDefault = await samplePixels(); // 기본값(65%)

    await setOpacity("0"); // 완전 투명 — 원본 사진 그대로 보여야 함
    await expect.poll(samplePixels).not.toEqual(atDefault);
    const atZero = await samplePixels();

    await setOpacity("100"); // 완전 불투명 — 히트맵 색만 보여야 함
    await expect.poll(samplePixels).not.toEqual(atZero);
    const atFull = await samplePixels();

    // grid가 칸마다 다른 값을 냈다면(정상) 표본 9곳 중 최소 두 색은 달라야 한다 — grid가
    // 전부 0/동일값으로 고장 나면(정규화의 무분산 폴백) 표본 전부가 한 색으로 나와 여기서 잡힌다
    const distinctColors = new Set<string>();
    for (let i = 0; i < atFull.length; i += 4) {
      distinctColors.add(`${atFull[i]},${atFull[i + 1]},${atFull[i + 2]}`);
    }
    expect(distinctColors.size).toBeGreaterThan(1);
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
    await expect(page.getByRole("link", { name: "Final quiz" })).toBeVisible();
    await expect(page.getByText("마무리 퀴즈")).toHaveCount(0);

    // ③ 다시 한국어로 — 토글 라벨은 "누르면 바뀔 언어"를 보여준다
    await page.getByRole("button", { name: "한국어로 전환" }).click();
    await expect(page.getByRole("link", { name: "마무리 퀴즈" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "ko"); // 되돌아오는 방향도

    // ④ ?lang=en 파라미터 — 1회 소비 후 주소에서 사라지고 언어만 남는다
    await page.goto("/control?lang=en");
    await expect(page.getByRole("link", { name: "Final quiz" })).toBeVisible();
    await expect(page).not.toHaveURL(/lang=/);
    expect(await page.evaluate(() => localStorage.getItem("dg_lang"))).toBe("en");
  });

  // JSX 텍스트 조각 안에 HTML 엔티티(&apos; 등)가 있으면 **그 조각의 선행 공백이 유실된다.**
  // 1회차에 전 화면 15곳을 고쳤는데 7회차에 새 문구를 쓰면서 3곳이 다시 생겼다
  // (en 실화면: "is not respondingright now" · "rule simulatorabove"). 눈으로만 잡히는
  // 결함이라 소스 수준 그물을 둔다 — 렌더 없이 결정적으로 잡힌다.
  test("16. JSX 엔티티 선행공백 — 엔티티가 든 텍스트 조각이 공백으로 시작하지 않는다", async () => {
    const tsxFiles: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith(".tsx")) tsxFiles.push(p);
      }
    };
    walk("app");
    expect(tsxFiles.length).toBeGreaterThan(0);

    // >…< 또는 }…{ 사이의 순수 텍스트 조각을 뽑아, 엔티티를 품은 채 공백으로 시작하는 것을 찾는다
    // [^<>{}] 가 개행도 포함하므로 s 플래그는 필요 없다 (구 target 에서 컴파일 오류)
    const chunk = /(?<=[>}])([^<>{}]+)(?=[<{])/g;
    const entity = /&[a-zA-Z]+;|&#\d+;/;
    const bad: string[] = [];
    for (const file of tsxFiles) {
      const src = readFileSync(file, "utf-8");
      for (const m of src.matchAll(chunk)) {
        const g = m[1];
        if (entity.test(g) && g.startsWith(" ")) {
          const line = src.slice(0, m.index).split("\n").length;
          bad.push(`${file}:${line}  ${g.trim().slice(0, 60)}`);
        }
      }
    }
    expect(bad, `선행 공백이 유실될 조각 — {" "} 로 명시하세요:\n${bad.join("\n")}`).toEqual([]);
  });

  // GPIO 후보 핀의 제시 순서는 방마다 달라야 한다 — 먼저 끝낸 학생이 "세 번째가 펌프"라고
  //   말해도 옆자리가 그대로 쓸 수 없어야 시험이 시험으로 남는다. 이 성질은 화면에 순서로만
  //   나타나 tsc·lint·사람 눈 어느 것도 못 잡고, 실제로 조용히 깨진 채 한 회차를 돌았다
  //   (옛 해시에서 15방 중 14방이 18·19·23·26·27 로 같았다).
  test("17. GPIO 후보 핀 — 방마다 순서가 다르다 (섞임이 실제로 동작한다)", async () => {
    const { GPIO_PINS, stablePinOrder } = await import("../app/control/sensor/stablePinOrder");
    // 방 번호는 lib/sim 의 ROOMS 와 같은 1~15
    const orders = Array.from({ length: 15 }, (_, i) => stablePinOrder(String(i + 1)));

    // 모든 방이 같은 다섯 핀을 한 번씩 갖는다 (섞기가 값을 잃거나 늘리지 않는다)
    for (const o of orders) expect([...o].sort((a, b) => a - b)).toEqual([...GPIO_PINS]);
    // 같은 방은 항상 같은 순서 (결정적)
    expect(stablePinOrder("7")).toEqual(stablePinOrder("7"));

    // 서로 다른 순서가 충분히 나온다 — 항등순열로 되돌아가면 여기서 걸린다
    const distinct = new Set(orders.map((o) => o.join("-")));
    expect(distinct.size, `방별 순서 가짓수: ${distinct.size} / ${orders.length}`).toBeGreaterThanOrEqual(8);
    // 오름차순(=정답표와 같은 순서)인 방이 절반을 넘지 않는다
    const ascending = orders.filter((o) => o.join("-") === [...GPIO_PINS].join("-")).length;
    expect(ascending).toBeLessThanOrEqual(Math.floor(orders.length / 2));
    // 펌프(23)가 특정 자리에 몰리지 않는다 — 옛 해시에서는 14방이 세 번째였다
    const pumpAt = new Map<number, number>();
    for (const o of orders) pumpAt.set(o.indexOf(23), (pumpAt.get(o.indexOf(23)) ?? 0) + 1);
    expect(Math.max(...pumpAt.values())).toBeLessThanOrEqual(Math.ceil(orders.length / 2));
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
      "/control/auto",
      "/control/battle",
      "/control/quiz",
      "/teacher",
      "/teacher/board",
    ];
    // 영어 화면에 한국어로 남아 있는 것이 맞는 것들
    const ALLOWED = new Set([
      "한국어", // 언어 토글은 "누르면 바뀔 언어"를 그 언어로 보여준다
      "[aria-label] 한국어로 전환",
      "[alt] 서울로봇인공지능과학관", // 기관 고유명사
    ]);
    // 한국 사이트에 그대로 쳐 넣어야 하는 고유명사 — 번역하면 검색이 안 된다 (STEP 1 인증키 발급 절차)
    const ALLOWED_PATTERNS = [/기상청_단기예보 조회서비스/];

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
      hits
        .filter((h) => !ALLOWED.has(h) && !ALLOWED_PATTERNS.some((re) => re.test(h)))
        .forEach((h) => offenders.push(`${path} — ${h}`));
    }

    expect(offenders, `영어 모드에 한국어가 남아 있어요:\n${offenders.join("\n")}`).toEqual([]);
  });
});
