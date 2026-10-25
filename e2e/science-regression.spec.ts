import { test, expect } from "@playwright/test";
import Module from "node:module";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { nearestForecastSky, precipitationCode, resolveWeatherSky } from "../lib/kmaWeather";
import { MODEL_SCORE_NOTE, RIPENESS_INDEX_NOTE, ripenessPercent } from "../lib/leafModelConstants";

// Direct Node tests: all upstream calls are replaced, so no server, board, or production data is used.
type ResolveFilename = (this: unknown, request: string, ...rest: unknown[]) => string;
const moduleWithResolve = Module as unknown as { _resolveFilename: ResolveFilename };
const resolveFilename = moduleWithResolve._resolveFilename;
moduleWithResolve._resolveFilename = function (request, ...rest) {
  return resolveFilename.call(this, request.startsWith("@/") ? join(process.cwd(), request.slice(2)) : request, ...rest);
};

test("과학: 하늘 예보는 자정 경계에서 날짜와 시각 순으로 고른다", () => {
  const sky = nearestForecastSky([
    { category: "SKY", fcstDate: "20261026", fcstTime: "0000", fcstValue: "1" },
    { category: "SKY", fcstDate: "20261025", fcstTime: "2300", fcstValue: "4" },
  ]);
  expect(sky).toBe("흐림");
  expect(nearestForecastSky([{ category: "SKY", fcstDate: "20261025", fcstTime: "2300", fcstValue: "9" }])).toBeNull();
  expect(nearestForecastSky([])).toBeNull();
});

test("과학: 결측·잘못된 강수형태와 예보 실패는 맑음으로 바뀌지 않는다", () => {
  for (const value of [undefined, null, "", "garbage", "-999", "8", "1oops", "0.5"]) {
    expect(precipitationCode(value)).toBeNull();
    expect(resolveWeatherSky(precipitationCode(value), "맑음")).toEqual({ sky: "확인 불가", skySource: "unknown" });
  }
  expect(resolveWeatherSky(precipitationCode("0"), null)).toEqual({ sky: "확인 불가", skySource: "unknown" });
  expect(resolveWeatherSky(precipitationCode("0"), "구름많음")).toEqual({ sky: "구름많음", skySource: "forecast" });
  expect(resolveWeatherSky(2, null)).toEqual({ sky: "비·눈", skySource: "observation" });
  expect(resolveWeatherSky(6, null)).toEqual({ sky: "빗방울·눈날림", skySource: "observation" });
});

test("과학: 기존 익음 기록은 보존하며 한국어·영어 화면은 분류 지수로 표시한다", async () => {
  const { aiLabelText, noteDisplay, diagCellText } = await import("../app/control/displayMaps");
  const oldLabel = "다 익음 · 익음 정도 87%";
  expect(aiLabelText(oldLabel, "ko")).toBe("다 익음 · 익음 분류 지수 87/100");
  expect(aiLabelText(oldLabel, "en")).toBe("Ripe · ripeness index 87/100");
  expect(noteDisplay("ko", "다 익음 80% · 익음 정도 87%")).toBe("다 익음 80% · 익음 분류 지수 87/100");
  expect(noteDisplay("en", "다 익음 80% · 익음 정도 87%")).toBe("Ripe 80% · ripeness index 87/100");
  expect(diagCellText("confidence", 61, "ko", { label: "반쯤 익음~다 익음 사이 · 익음 정도 72%" })).toBe("-");
  expect(ripenessPercent([0.1, 0.3, 0.6])).toBe(75);
  expect(MODEL_SCORE_NOTE.en).toContain("not a calibrated probability");
  expect(RIPENESS_INDEX_NOTE.ko).toContain("실제 숙도나 당도를 측정한 값이 아니에요");
});

test.describe("과학: 기상청 프록시 결측 보존", () => {
  test.describe.configure({ mode: "serial" });
  const realFetch = globalThis.fetch;
  const savedKey = process.env.KMA_SERVICE_KEY;
  let kma: typeof import("../app/api/kma/route");
  let ncst: { category: string; obsrValue: string }[];
  let forecastFailure = false;
  let nx = 100;

  test.beforeAll(async () => {
    process.env.KMA_SERVICE_KEY = "local-test-key";
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname !== "apis.data.go.kr") throw new Error("Unexpected upstream URL");
      const isForecast = url.pathname.endsWith("getUltraSrtFcst");
      return Response.json({ response: {
        header: { resultCode: isForecast && forecastFailure ? "03" : "00" },
        body: { items: { item: isForecast ? [{ category: "SKY", fcstDate: "20261025", fcstTime: "2300", fcstValue: "1" }] : ncst } },
      } });
    }) as typeof fetch;
    kma = await import("../app/api/kma/route");
  });
  test.afterAll(() => {
    globalThis.fetch = realFetch;
    if (savedKey === undefined) delete process.env.KMA_SERVICE_KEY;
    else process.env.KMA_SERVICE_KEY = savedKey;
  });
  async function send() {
    return kma.POST(new NextRequest("http://localhost/api/kma", {
      method: "POST", headers: { "content-type": "application/json", "x-real-ip": "10.21.0.1" },
      body: JSON.stringify({ nx: ++nx, ny: 120 }),
    }));
  }
  test("강수 관측이 없으면 기온만 보존하고 하늘은 확인 불가", async () => {
    forecastFailure = false;
    ncst = [{ category: "T1H", obsrValue: "21.5" }];
    const response = await send();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ temp: 21.5, sky: "확인 불가", skySource: "unknown" });
  });
  test("비 없음 관측 뒤 예보 조회가 실패해도 맑음을 만들지 않는다", async () => {
    forecastFailure = true;
    ncst = [{ category: "T1H", obsrValue: "21.5" }, { category: "PTY", obsrValue: "0" }];
    const response = await send();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ sky: "확인 불가", skySource: "unknown", skyEstimated: true });
  });
  test("무효 기온은 실황 성공값으로 저장하지 않는다", async () => {
    ncst = [{ category: "T1H", obsrValue: "-999" }, { category: "PTY", obsrValue: "0" }];
    const response = await send();
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: "NO_DATA" });
  });
});
