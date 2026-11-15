// ━━━ 주소별 갈래(2026-11-15 본인 결정) ━━━
//   personal·org·student·teacher·test.smartfarm-lab.com 이 각자 첫 화면을 갖는다. smartfarm-lab.com(www)은 네 갈래 고르기.
//   로컬은 personal.localhost:포트 처럼 앞에 붙여 같은 규칙으로 본다. 그 밖(localhost, *.vercel.app)은 갈래 없이 예전 그대로.
//   proxy.ts(서버)와 화면(브라우저)이 함께 쓰므로 react 를 들이지 않는다.
export const AREAS = ["personal", "org", "student", "teacher", "test"] as const;
export type Area = (typeof AREAS)[number];

export function areaOf(host: string): Area | "home" | null {
  const name = host.toLowerCase().split(":")[0];
  if (name === "smartfarm-lab.com" || name === "www.smartfarm-lab.com") return "home";
  const [sub, ...rest] = name.split(".");
  const base = rest.join(".");
  if (base !== "smartfarm-lab.com" && base !== "localhost") return null;
  return (AREAS as readonly string[]).includes(sub) ? (sub as Area) : null;
}

/** 각 갈래 첫 화면의 실제 경로. proxy 가 그 주소의 「/」를 여기로 다시 쓴다(개인은 「/」 그대로) */
export const AREA_HOME: Record<Area | "home", string> = { home: "/start", personal: "/", org: "/t", student: "/k", teacher: "/t", test: "/test" };

/** host 에서 다른 갈래로 가는 주소. smartfarm-lab.com·localhost 는 앞에 붙인 주소, 그 밖(미리보기)은 같은 서버의 경로 */
export function areaUrl(host: string, area: Area): string {
  const [name, port] = host.toLowerCase().split(":");
  if (name === "smartfarm-lab.com" || name.endsWith(".smartfarm-lab.com")) return `https://${area}.smartfarm-lab.com`;
  if (name === "localhost" || name.endsWith(".localhost")) return `http://${area}.localhost${port ? `:${port}` : ""}`;
  return AREA_HOME[area];
}

/** 학생에게 알려 줄 입장 주소의 host 부분(선생님·기관 주소에서 보면 student 주소) */
export function studentHost(host: string): string {
  const area = areaOf(host);
  return area && area !== "home" && area !== "test" ? host.replace(/^[^.]+/, "student") : host;
}
