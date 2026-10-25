/** KMA sky and precipitation codes are categorical values, not continuous measurements. */
export interface SkyForecastItem {
  category: string;
  fcstDate: string;
  fcstTime: string;
  fcstValue: string;
}

export const UNKNOWN_SKY = "확인 불가";
export type SkySource = "observation" | "forecast" | "unknown";

export function nearestForecastSky(items: SkyForecastItem[]): string | null {
  const first = items
    .filter((item) => item.category === "SKY" && /^\d{8}$/.test(item.fcstDate) && /^\d{4}$/.test(item.fcstTime))
    .sort((a, b) => `${a.fcstDate}${a.fcstTime}`.localeCompare(`${b.fcstDate}${b.fcstTime}`))[0];
  return first ? ({ "1": "맑음", "3": "구름많음", "4": "흐림" } as Record<string, string>)[first.fcstValue] ?? null : null;
}

/** Missing, sentinel, or unsupported PTY values must never become “no precipitation”. */
export function precipitationCode(value: unknown): number | null {
  if (typeof value !== "string" || !/^[0123567]$/.test(value.trim())) return null;
  return Number(value);
}

export function observedPrecipitation(code: number | null): string | null {
  return ({ 1: "비", 2: "비·눈", 3: "눈", 5: "빗방울", 6: "빗방울·눈날림", 7: "눈날림" } as Record<number, string>)[code as number] ?? null;
}

export function resolveWeatherSky(code: number | null, forecast: string | null): { sky: string; skySource: SkySource } {
  const observed = observedPrecipitation(code);
  if (observed) return { sky: observed, skySource: "observation" };
  if (code === 0 && forecast) return { sky: forecast, skySource: "forecast" };
  return { sky: UNKNOWN_SKY, skySource: "unknown" };
}
