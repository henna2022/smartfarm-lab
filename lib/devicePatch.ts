// ━━━ 키트 명령 값 검사 — 구버전 /api/device 와 신버전 /api/v2/device 가 같이 쓴다 ━━━
// firmware/src/main.cpp 화이트리스트 · supabase/migration-004 제약과 같은 목록
export const PROBE_PINS = [18, 19, 23, 26, 27];
// 1602 LCD 1행에 표시할 수 있는 값 (앱 SQL 검사기와 같은 규격)
export const LCD_NAME = /^[A-Za-z0-9 ]{1,16}$/;

// STEP 4 자동화 기준값(migration-011 check 제약과 같은 범위, 정수 %)
export const THRESHOLDS = ["light_th", "hum_th", "soil_th"] as const;

export type Patch = Partial<{
  led_on: boolean;
  fan_on: boolean;
  pump_on: boolean;
  window_open: boolean; // 창문 서보(자체 키트, migration-014·v2 schema). 켜는 쪽(true)은 아래 turnsOn 이 잠금 대상으로 센다
  lcd_name: string | null;
  probe_pin: number;
  auto_on: boolean;
  light_th: number;
  hum_th: number;
  soil_th: number;
}>;

/** 허용된 컬럼·값만 남긴다. 하나라도 규격을 벗어나면 통째로 거절. */
export function validatePatch(raw: unknown): { ok: true; patch: Patch } | { ok: false; why: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, why: "patch 가 객체가 아니에요." };
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) return { ok: false, why: "바꿀 값이 없어요." };

  const patch: Patch = {};
  for (const [key, value] of entries) {
    switch (key) {
      case "led_on":
      case "fan_on":
      case "pump_on":
      case "window_open":
      case "auto_on":
        if (typeof value !== "boolean") return { ok: false, why: `${key} 는 true/false 여야 해요.` };
        patch[key] = value;
        break;
      case "lcd_name":
        if (value === null) {
          patch.lcd_name = null;
        } else if (typeof value === "string" && LCD_NAME.test(value)) {
          patch.lcd_name = value;
        } else {
          return { ok: false, why: "lcd_name 은 영문·숫자 16자까지예요." };
        }
        break;
      case "probe_pin":
        if (typeof value === "number" && PROBE_PINS.includes(value)) {
          patch.probe_pin = value;
        } else {
          return { ok: false, why: `probe_pin 은 ${PROBE_PINS.join("·")} 중 하나예요.` };
        }
        break;
      case "light_th":
      case "hum_th":
      case "soil_th":
        if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 100) {
          return { ok: false, why: `${key} 는 0~100 정수예요.` };
        }
        patch[key] = value as number;
        break;
      default:
        return { ok: false, why: `${key} 는 바꿀 수 없는 항목이에요.` };
    }
  }
  return { ok: true, patch };
}


export const PUMP_PIN = 23;

/** 펌프를 움직이는 명령(물 주기·23번 탐구). 쿨다운은 이것만 본다 */
export const movesPump = (p: Patch) => p.pump_on === true || p.probe_pin === PUMP_PIN;

/** 켜는 쪽 명령인가(펌프 잠금 대상). 끄는 명령(false·LCD 지우기)은 열어 둔다. 자동화 기준값도 켜는 쪽으로 친다 */
export const turnsOn = (p: Patch) =>
  Object.entries(p).some(([k, v]) => v === true || (k === "lcd_name" && v !== null) || k === "probe_pin" || (THRESHOLDS as readonly string[]).includes(k));
