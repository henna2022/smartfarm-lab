import { today } from "./roomAuth";

/** 학기 말 설문(A-02): KST 3~8월은 1학기, 9~2월은 2학기. 끝 시각은 미포함 */
export function schoolTerm(now = new Date()) {
  const [year, month] = today(now).split("-").map(Number);
  const first = month >= 3 && month <= 8;
  const startYear = month <= 2 ? year - 1 : year;
  return {
    term: `${startYear}-${first ? 1 : 2}`,
    since: new Date(`${startYear}-${first ? "03" : "09"}-01T00:00:00+09:00`).toISOString(),
    until: new Date(`${first ? startYear : startYear + 1}-${first ? "09" : "03"}-01T00:00:00+09:00`).toISOString(),
  };
}
