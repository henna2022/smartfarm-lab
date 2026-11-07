import { test, expect } from "@playwright/test";
import { upgradeTransferState, legacyTransferStorageKey } from "../lib/transferLegacy";
import { blockWrites, lockRoom, seedModels, STATE_KEY } from "./helpers";

test("전이학습 이름 전환은 기존 기록을 보존하고 최신 기록을 우선한다", () => {
  const legacy = {
    stations: { yolo: { active: true, payload: { accuracy: 93 } }, weather: { active: true } },
    yolo_runs: [{ epoch: 15, accuracy: 93 }], yolo_tests: [{ truth: "건강", pred: "건강" }],
    yolo_quality: [{ kind: "양" }], yolo_loss_runs: [{ trainLoss: 0.1 }],
    camera_frames: [{ id: 1 }],
  };
  const upgraded = upgradeTransferState(legacy) as Record<string, unknown>;
  expect(upgraded.stations).toEqual({ transfer: legacy.stations.yolo, weather: legacy.stations.weather });
  expect(upgraded.transfer_runs).toEqual(legacy.yolo_runs);
  expect(upgraded.transfer_tests).toEqual(legacy.yolo_tests);
  expect(upgraded.transfer_quality).toEqual(legacy.yolo_quality);
  expect(upgraded.transfer_loss_runs).toEqual(legacy.yolo_loss_runs);
  expect(upgraded.camera_frames).toEqual(legacy.camera_frames);
  expect(upgraded).not.toHaveProperty("yolo_runs");
  expect(legacy).toHaveProperty("yolo_runs"); // input is not mutated
  expect(upgradeTransferState({ ...legacy, transfer_runs: [], stations: { ...legacy.stations, transfer: { active: false } } }))
    .toMatchObject({ transfer_runs: [], stations: { transfer: { active: false } } });
  expect(upgradeTransferState(upgraded)).toEqual(upgraded);
  expect(legacyTransferStorageKey("dg_wizard:transfer:7:ripeness")).toBe("dg_wizard:yolo:7:ripeness");
  expect(legacyTransferStorageKey("dg_wizard:sensor:7")).toBeNull();
});

test("예전 북마크·모드·진행 기록으로 새 전이학습 화면과 기존 모델을 연다", async ({ page }) => {
  await blockWrites(page);
  await lockRoom(page);
  await seedModels(page, { ripeness: [0, 0, 10] });
  await page.evaluate((key) => {
    const state = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...state,
      stations: { yolo: { active: true, payload: { ripenessAccuracy: 90, cameraTasks: { ripeness: true } } } },
      yolo_runs: [{ epoch: 15, accuracy: 90 }], yolo_tests: [], yolo_quality: [], yolo_loss_runs: [],
    }));
    localStorage.setItem("dg_yolo_task:1", "ripeness");
    localStorage.setItem("dg_wizard:yolo:1:ripeness", JSON.stringify({ i: 5, done: [] }));
  }, STATE_KEY);
  await page.goto("/control/yolo");
  await expect(page).toHaveURL(/\/control\/transfer$/);
  await expect(page.getByRole("heading", { name: "AI 비전 학습", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "카메라로 판정하기" })).toBeVisible();
  await expect(page.getByRole("button", { name: "웹캠 켜기" })).toBeEnabled({ timeout: 90_000 });
  await expect(page.locator("#model-status-ripeness")).toHaveText("검증 90% · 최종 시험 전");
  await expect(page.getByText("STEP 2를 마쳤어요.")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/yolo/i);
  const saved = await page.evaluate((key) => ({
    state: JSON.parse(localStorage.getItem(key)!),
    mode: localStorage.getItem("dg_transfer_task:1"), oldMode: localStorage.getItem("dg_yolo_task:1"),
    wizard: localStorage.getItem("dg_wizard:transfer:1:ripeness"), oldWizard: localStorage.getItem("dg_wizard:yolo:1:ripeness"),
  }), STATE_KEY);
  expect(saved.state.stations.transfer.active).toBe(true);
  expect(saved.state.stations).not.toHaveProperty("yolo");
  expect(saved.state.transfer_runs).toEqual([{ epoch: 15, accuracy: 90 }]);
  expect(saved.state).not.toHaveProperty("yolo_runs");
  expect(saved.mode).toBe("ripeness");
  expect(saved.oldMode).toBeNull();
  expect(saved.wizard).toBeTruthy();
  expect(saved.oldWizard).toBeNull();
  await page.reload();
  await expect(page.getByRole("button", { name: "웹캠 켜기" })).toBeEnabled({ timeout: 90_000 });
});
