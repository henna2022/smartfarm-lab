import { expect, type Page } from "@playwright/test";

// ━━━ 방 배정 잠금 헬퍼 ━━━
//   방 번호는 이제 진입 화면에서 한 번 고르면 잠긴다(localStorage dg_sim_room).
//   테스트는 페이지 로드 전에 잠금을 미리 심어(addInitScript) 진입 화면을 건너뛰고
//   결정적으로 실습 화면에서 시작한다.
export const ROOM = "1";

export async function lockRoom(page: Page, room: string = ROOM) {
  await page.addInitScript((r) => {
    try {
      localStorage.setItem("dg_sim_room", r as string);
    } catch {
      /* 저장 제한 환경이면 앱의 메모리 폴백이 동작 */
    }
  }, room);
}

// ━━━ STEP 3 공용 헬퍼 — 어떤 환경에서든 "가상 모드 · 전원 꺼짐" 상태로 진입 ━━━
//   ▸ 프로덕션은 교육용 Supabase가 빌드에 들어 있어, 실물 보드(esp32-NN)가 살아 있으면
//     프로브("실물 보드를 찾는 중…") 후 실물 모드로 진입한다. 수업 당일엔 보드 15대가
//     전부 live일 수 있으므로, 실물 모드를 만나면 "가상 모드로 전환" 버튼으로 빠져나와
//     시뮬레이션 시나리오를 결정적으로 이어간다.
//   ▸ 실물 모드가 이미 첫 측정값을 받아 스테이션을 연결(전원 켜짐)했을 수 있으므로,
//     그 경우 '연결 해제'로 표준 시작 상태(전원 꺼짐)로 되돌린다.
export async function openVirtualSensorLab(page: Page) {
  await lockRoom(page); // 방 잠금이 없으면 /control 진입 화면으로 리다이렉트되므로 선행
  await page.goto("/control/sensor");

  const powerOnBtn = page.getByRole("button", { name: "전원 켜기" });
  const powerOffBtn = page.getByRole("button", { name: "전원 끄기" });
  const toVirtualBtn = page.getByRole("button", {
    name: "가상 모드로 전환 (시뮬레이션 실습)",
  });

  // 프로브 단계가 끝나면 가상 모드("전원 켜기") 또는 실물 모드("가상 모드로 전환")
  // 둘 중 하나가 나타난다 — 원격 Supabase 왕복을 감안해 여유 있게 대기.
  await expect(powerOnBtn.or(toVirtualBtn).first()).toBeVisible({ timeout: 30_000 });

  if (await toVirtualBtn.isVisible()) {
    await toVirtualBtn.click();
    // 가상 실습 화면 렌더 완료 대기 — 전원 버튼(켜기/끄기 중 하나)이 뜬다
    await expect(powerOnBtn.or(powerOffBtn).first()).toBeVisible();
    if (await powerOffBtn.isVisible()) {
      // 실물 모드에서 이미 연결됨 → 해제하면 전원도 꺼진 초기 상태로 돌아온다
      await page.getByRole("button", { name: "연결 해제" }).click();
    }
  }

  await expect(powerOnBtn).toBeVisible();
}
