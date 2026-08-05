// ━━━ 캡스톤 심화(E-4 ②) — 이중 경계(히스테리시스) 설계 검사기 ━━━
//   경계가 하나면 그 값 근처에서 규칙이 켜졌다 꺼졌다를 반복한다(채터링).
//   켜는 경계 < 끄는 경계로 두면 그 사이가 완충 구간이 된다 — 보일러 온도조절기와 같은 방법.
//   수치는 자유다. 정답을 알려주지 않고, 설계가 성립하지 않는 지점 하나만 짚는다.
import { type Lang, pick } from "@/lib/lang";

/** 완충 구간 최소 폭(%p) — 센서 값이 흔들리는 폭보다 넓어야 채터링이 실제로 멎는다 */
export const HYST_MIN_GAP = 3;

export type HysteresisCheck =
  | { ok: true; on: number; off: number }
  | { ok: false; error: string };

export function checkHysteresis(onRaw: string, offRaw: string, lang: Lang): HysteresisCheck {
  const err = (ko: string, en: string): HysteresisCheck => ({ ok: false, error: pick(lang, ko, en) });
  const num = (raw: string): number | null => {
    const s = raw.replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ").replace(/\s*%\s*$/, "").trim();
    if (!s || !/^\d+(\.\d+)?$/.test(s)) return null;
    return Number(s);
  };

  const on = num(onRaw);
  const off = num(offRaw);
  if (on === null || off === null)
    return err(
      "두 경계를 0~100 사이 숫자로 적어요.",
      "Write both thresholds as numbers between 0 and 100."
    );
  if (on < 0 || on > 100 || off < 0 || off > 100)
    return err(
      "토양수분은 0~100% 사이예요.",
      "Soil moisture runs from 0 to 100%."
    );
  if (on === off)
    return err(
      "두 경계가 같으면 완충 구간이 없어요 — 그 상태가 바로 채터링이에요.",
      "With both thresholds the same there's no buffer at all — that's exactly the chattering case."
    );
  if (on > off)
    return err(
      "마른 흙에서 켜고 젖으면 꺼야 하니, 켜는 경계가 끄는 경계보다 낮아야 해요.",
      "You turn it on when the soil is dry and off once it's wet — so the on-threshold must be the lower of the two."
    );
  if (off - on < HYST_MIN_GAP)
    return err(
      `완충 구간이 ${Math.round((off - on) * 10) / 10}%p로 너무 좁아요 — 센서 값이 흔들리는 폭보다 넓어야 채터링이 멎어요.`,
      `A ${Math.round((off - on) * 10) / 10}pp buffer is too narrow — it has to be wider than the sensor's own wobble to stop the chattering.`
    );
  return { ok: true, on, off };
}
