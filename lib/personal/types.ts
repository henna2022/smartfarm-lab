export type KitTelemetry = {
  firmware: string;
  temperature: number | null;
  humidity: number | null;
  soil: number | null;
  light: number | null;
};
export type PersonalKit = { id: string; name: string; lastSeen: string | null; telemetry: KitTelemetry | null };
export type KitSession = { configured: boolean; device: PersonalKit | null };
// 키트 연결코드: 8자리, 보여 줄 때 4-4(예: AB2C-DE34). 헷갈리는 0·O·1·I·L 은 쓰지 않는다(2026-11-03 본인 결정).
// 발급은 scripts/personal/create-kit.mjs. 소문자·하이픈 없음·공백도 받아서 맞춘다.
export const KIT_CODE_PATTERN = /^[2-9A-HJKMNP-Z]{8}$/;
export const normalizeKitCode = (code: string) => code.toUpperCase().replace(/[\s-]/g, "");
/** 입력칸 표시용: 8자까지 자르고 4자 뒤에 하이픈을 넣는다 */
export const formatKitCode = (code: string) => normalizeKitCode(code).slice(0, 8).replace(/^(.{4})(?=.)/, "$1-");
export function kitIsOnline(kit: PersonalKit, now = Date.now()) {
  const age = kit.lastSeen ? now - Date.parse(kit.lastSeen) : Infinity;
  return Number.isFinite(age) && age >= -5000 && age < 20000;
}
