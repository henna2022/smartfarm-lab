export type KitTelemetry = {
  firmware: string;
  temperature: number | null;
  humidity: number | null;
  soil: number | null;
  light: number | null;
};
export type PersonalKit = { id: string; name: string; lastSeen: string | null; telemetry: KitTelemetry | null };
export type KitSession = { configured: boolean; device: PersonalKit | null };
export const KIT_CODE_PATTERN = /^SF[0-9A-F]{32}$/;
export const normalizeKitCode = (code: string) => code.toUpperCase().replace(/[\s-]/g, "");
export function kitIsOnline(kit: PersonalKit, now = Date.now()) {
  const age = kit.lastSeen ? now - Date.parse(kit.lastSeen) : Infinity;
  return Number.isFinite(age) && age >= -5000 && age < 20000;
}
