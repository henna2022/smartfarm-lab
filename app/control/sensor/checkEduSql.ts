// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SQL 검사기 — 학생이 처음부터 끝까지 직접 타이핑한 UPDATE 문을 엄격하게 검사한다
//   ▸ 정답 형태(값만 다름, 나머지는 글자 그대로):
//       UPDATE public.devices SET lcd_name = 'NAME' WHERE id = 'esp32-NN';
//       UPDATE public.devices SET probe_pin = PIN WHERE id = 'esp32-NN';
//   ▸ 코딩 수업이므로 관대하지 않다 — 띄어쓰기 한 칸·세미콜론까지 정확해야
//     통과하고, 처음 어긋난 지점을 짚어 주는 오류 메시지로 스스로 고치게 한다.
//     빈칸 개수·콤마 뒤 빈칸·세미콜론 붙여 쓰기는 SQL 문법이 아니라 수업 표기 약속이라(SQL 은 빈칸 수를
//     가리지 않는다) 그 안내 앞에는 「표기 약속: 」(en "Class style: ")을 붙인다. 검사 규칙은 같다.
//   ▸ SQL 키워드와 표·컬럼 이름은 대소문자를 가리지 않는다(SQL 과 같다, 운영자 결정 2026-10-22).
//     작은따옴표 안 값(이름·보드 id)은 글자 그대로 비교하고 그대로 보낸다.
//   ▸ 판서처럼 여러 줄로 나눠 써도 된다 — 줄바꿈(앞뒤 공백 포함)은 한 칸 공백으로 읽는다.
//     한 줄 안에서 띄어쓰기 두 칸은 표기 약속 위반으로 짚는다.
//   ▸ 보안: 임의 SQL은 절대 실행하지 않는다 — 검사에 통과한 두 형태만 값을 뽑아
//     같은 내용의 REST PATCH 로 바꿔 보낸다. 그 외에는 요청 자체가 나가지 않는다.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
import { pick, type Lang } from "@/lib/lang";
import { GPIO_PINS } from "./stablePinOrder";
import { normalizeSpaces, makeWord, makeSpaceAfter, fullwidthHint } from "@/lib/typedCode";

export type SqlCheck = { ok: true; value: string | null } | { ok: false; error: string };

// 줄바꿈과 그 앞뒤 공백(들여쓰기·줄 끝 빈칸)을 한 칸 공백으로 — 두 검사기가 공유한다.
// PPT에서 복사할 때 섞일 수 있는 줄바꿈 없는 공백(nbsp)도 일반 공백으로 (검사 완화 아님).
function joinLines(input: string): string {
  return normalizeSpaces(input).replace(/\s*\n\s*/g, " ").trim();
}

// 판서 줄마다 ; 를 붙이면 그 자리 낱말을 엉뚱하게 짚었다(2026-10-22 서연 M1) — 맨 끝이 아닌 ;
// (작은따옴표 밖)는 두 검사기 모두 다른 검사보다 먼저 짚는다. 따옴표 안 ; 는 값 검사가 짚는다.
function semicolonNotAtEnd(s: string): boolean {
  let quoted = false;
  for (let i = 0; i < s.length - 1; i++) {
    if (s[i] === "'") quoted = !quoted;
    else if (s[i] === ";" && !quoted) return true;
  }
  return false;
}
const SEMI_KO = "세미콜론(;)은 문장 맨 끝에 한 번만 붙여요.";
const SEMI_EN = "A statement has one semicolon (;), at the very end.";
// 빈칸 안내 앞말(위 머리 주석 참고)
const STYLE = { ko: "표기 약속: ", en: "Class style: " };

export function checkEduSql(
  input: string,
  column: "lcd_name" | "probe_pin",
  deviceId: string,
  lang: Lang = "ko"
): SqlCheck {
  const err = (error: string): SqlCheck => ({ ok: false, error });
  // ko 메시지는 글자 그대로 보존 — en은 병렬로 추가한 안내문
  const m = (ko: string, en: string): SqlCheck => err(pick(lang, ko, en));
  const s = joinLines(input);
  if (!s)
    return m("SQL 문장을 입력한 뒤 실행을 눌러요.", "Type the SQL statement, then press Run.");
  { const fw = fullwidthHint(s); if (fw) return m(fw[0], fw[1]); }
  if (semicolonNotAtEnd(s)) return m(SEMI_KO, SEMI_EN);

  const iRef = { i: 0 };
  const word = makeWord(s, iRef);
  const spaceAfter = makeSpaceAfter(s, iRef, lang, { style: STYLE });

  // 1) update
  {
    const w = word();
    if (w.toLowerCase() !== "update") {
      return m(
        `「${w}」는 알 수 없는 명령이에요. UPDATE로 시작해야 해요.`,
        `"${w}" isn't a command we know. It should start with UPDATE.`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("UPDATE");
    if (e) return err(e);
  }

  // 2) public.devices
  {
    const w = word();
    if (w.toLowerCase() !== "public.devices") {
      if (w.toLowerCase() === "devices")
        return m(
          `테이블은 public.devices라고 정확히 써요. 잘못된 부분: 「${w}」`,
          `Write the table exactly as public.devices. Wrong part: "${w}"`
        );
      return m(
        `devices 테이블이 아니에요. 잘못된 부분: 「${w}」`,
        `That's not the devices table. Wrong part: "${w}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("public.devices");
    if (e) return err(e);
  }

  // 3) set
  {
    const w = word();
    if (w.toLowerCase() !== "set") {
      return m(
        `public.devices 다음에는 SET이 와야 해요. 잘못된 부분: 「${w}」`,
        `SET should come after public.devices. Wrong part: "${w}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("SET");
    if (e) return err(e);
  }

  // 4) 바꿀 컬럼 — 이 실습에서 허용된 한 개만
  {
    const w = word();
    if (w.toLowerCase() !== column) {
      const bare = w.split("=")[0];
      if (bare.toLowerCase() === column && w.length > column.length)
        return m(
          `표기 약속: 등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 잘못된 부분: 「${w}」`,
          `Class style: Put one space on each side of the equals sign (=). Wrong part: "${w}"`
        );
      return m(
        `이 실습에서는 ${column}만 바꿀 수 있어요. 잘못된 부분: 「${bare || w}」`,
        `In this activity you can only change ${column}. Wrong part: "${bare || w}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter(column);
    if (e) return err(e);
  }

  // 5) =
  if (s[iRef.i] !== "=")
    return m(
      `${column} 다음에는 등호(=)가 와야 해요. 잘못된 부분: 「${word()}」`,
      `An equals sign (=) should come after ${column}. Wrong part: "${word()}"`
    );
  iRef.i += 1;
  {
    const e = spaceAfter("=");
    if (e) return err(e);
  }

  // 6) 값 — lcd_name은 'NAME' 외에 따옴표 없는 null(U3-2)도 정답으로 허용
  let value: string | null = "";
  if (column === "lcd_name") {
    if (s[iRef.i] !== "'") {
      const w = word();
      // word()는 빈칸에서만 끊기므로, where 절을 빠뜨린 줄에서는 "null;" 이 통째로 잡힌다.
      // 그대로 두면 "이름은 작은따옴표로 감싸요"가 되어 null 은 따옴표를 쓰지 않는다는
      // 이 단계의 가르침과 정면으로 어긋난다.
      const wBare = w.replace(/;+$/, "").toLowerCase();
      if (wBare === "null") {
        value = null;
        iRef.i += wBare.length;
      } else if (/^null[^;\s]/i.test(w)) {
        // null 바로 뒤에 빈칸 없이 다음 글자(주로 where)가 붙은 경우 — "따옴표로 감싸라"고
        // 안내하면, 학생이 그대로 따옴표를 씌워 358행의 "null은 따옴표를 쓰지 않아요"와
        // 서로 반대로 안내하는 무한 루프가 된다. 실제 원인(빈칸 누락)을 짚는다.
        return m(
          `NULL 다음에는 빈칸을 한 칸 띄우고 써요. 잘못된 부분: 「${w}」`,
          `Put a space after NULL. Wrong part: "${w}"`
        );
      } else {
        return m(
          `이름은 작은따옴표로 감싸요: 'HANA'. 잘못된 부분: 「${w}」`,
          `Wrap the name in single quotes: 'HANA'. Wrong part: "${w}"`
        );
      }
    } else {
      iRef.i += 1;
      const close = s.indexOf("'", iRef.i);
      if (close < 0) return m("작은따옴표(')를 닫아야 해요.", "Close the single quote (').");
      const raw = s.slice(iRef.i, close);
      if (raw === "null")
        return m(
          "NULL은 값이 없다는 뜻이라 따옴표를 쓰지 않아요.",
          "NULL means \"no value\", so don't wrap it in quotes."
        );
      if (!raw.trim())
        return m("이름을 한 글자 이상 적어요.", "Type at least one character for the name.");
      // 닫는 따옴표를 빠뜨리면 뒤 절이 통째로 이름 안으로 들어온다 — 이름 글자 규칙이 아니라
      // 따옴표를 짚어야 학생이 고칠 곳을 찾는다.
      if (/\bwhere\b|=/i.test(raw))
        return m(
          "이름 뒤의 닫는 작은따옴표(')가 빠졌어요. 이름 양쪽을 따옴표로 감싸요.",
          "The closing single quote (') after the name is missing. Wrap the name in quotes on both sides."
        );
      const bad = /[^A-Za-z0-9 ]/.exec(raw);
      if (bad)
        return m(
          `이름은 영문·숫자만 쓸 수 있어요. 잘못된 부분: 「${bad[0]}」`,
          `Names can only use English letters and numbers. Wrong part: "${bad[0]}"`
        );
      if (raw.length > 16)
        return m(
          `이름은 16자까지만 쓸 수 있어요. 지금 ${raw.length}자예요.`,
          `Names can be up to 16 characters. Yours is ${raw.length} characters.`
        );
      value = raw;
      iRef.i = close + 1;
    }
  } else {
    if (s[iRef.i] === "'")
      return m(
        "핀 번호는 숫자라서 따옴표 없이 써요. 예: probe_pin = 18",
        "Pin numbers are numbers, so write them without quotes. Example: probe_pin = 18"
      );
    const w = word();
    // where 절을 빠뜨리면 word()가 "18;" 을 통째로 잡아 "핀 번호는 숫자로 써요"가 뜬다 —
    // 학생은 분명히 18을 썼는데. 뒤딸린 세미콜론을 떼고 보고, 아래 where 가드로 넘긴다.
    const wNum = w.replace(/;+$/, "");
    // 숫자 뒤에 빈칸 없이 다음 글자(주로 where)가 바로 붙으면(예: "18where") 아래 정규식이
    // 통째로 탈락해 "숫자로 써요"라는, 이미 맞는 숫자를 다시 고치라는 오진이 나간다.
    // 앞쪽이 숫자로 시작하는지 먼저 갈라 실제 원인(빈칸 누락)을 짚는다.
    const numMatch = /^(\d+)([^\d;\s].*)?$/.exec(wNum);
    if (!numMatch)
      return m(`핀 번호는 숫자로 써요. 잘못된 부분: 「${w}」`, `Write the pin number as digits. Wrong part: "${w}"`);
    if (numMatch[2])
      return m(
        `핀 번호 다음에는 빈칸을 한 칸 띄우고 써요. 잘못된 부분: 「${w}」`,
        `Put a space after the pin number. Wrong part: "${w}"`
      );
    const numStr = numMatch[1];
    if (!GPIO_PINS.includes(Number(numStr) as (typeof GPIO_PINS)[number]))
      return m(
        `이 실습에서는 ${[...GPIO_PINS].join("·")} 핀만 시험할 수 있어요. 잘못된 부분: 「${numStr}」`,
        `In this activity you can only try pins ${[...GPIO_PINS].join("·")}. Wrong part: "${numStr}"`
      );
    value = numStr;
    iRef.i += numStr.length;
  }
  // 값 뒤에서 문장이 끝나 버렸다면 where 절을 통째로 빠뜨린 것이다. 그대로 spaceAfter 로
  // 넘기면 「값」 뒤에 빈칸을 띄우라는 반대 방향 안내가 나가고, 세미콜론을 지웠다 붙였다
  // 하는 사이를 오가게 된다. (값 뒤 ; 다음에 where 를 이어 쓴 경우는 맨 앞 세미콜론 검사가 짚는다.)
  if (iRef.i >= s.length || s[iRef.i] === ";")
    return m(
      "WHERE 절이 빠졌어요. WHERE가 없으면 반 전체 보드가 바뀌어요.",
      "The WHERE clause is missing. Without it, every board in the class would change."
    );
  {
    const e = spaceAfter("값", "value");
    // 「」 는 학생이 친 글자를 인용하는 표시라, 우리말 낱말 「값」이 들어가면 자기가 그렇게
    // 쳤다고 읽힌다 — 이 자리만 낫표를 벗긴다.
    if (e) return err(e.replace("「값」", "값").replace('"value"', "the value"));
  }

  // 7) where
  {
    const w = word();
    if (w.toLowerCase() !== "where") {
      return m(
        `값 다음에는 WHERE가 와야 해요. 잘못된 부분: 「${w}」`,
        `WHERE should come after the value. Wrong part: "${w}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("WHERE");
    if (e) return err(e);
  }

  // 8) id
  {
    const w = word();
    if (w.toLowerCase() !== "id") {
      const bare = w.split("=")[0].toLowerCase();
      if (bare === "id" && w.length > 2)
        return m(
          `표기 약속: 등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 잘못된 부분: 「${w}」`,
          `Class style: Put one space on each side of the equals sign (=). Wrong part: "${w}"`
        );
      // 학생이 ① 화면에서 처음 본 이름이 device_id 라서 여기서도 그렇게 쓰기 쉽다.
      // 두 표의 칸 이름이 다르다는 것 자체가 이 단계의 배울 거리다 — 교사 멘트(대본 L573)와
      // 같은 말을 화면도 해 준다.
      if (bare === "device_id")
        return m(
          "이 표(devices)에서 보드를 가리키는 칸은 id예요. device_id는 측정값 표(sensor_readings)의 칸 이름이에요.",
          "In this table (devices) the board column is id. device_id is the column in the readings table (sensor_readings)."
        );
      const typed = w.split("=")[0] || w;
      return m(
        `WHERE 다음에는 id가 와야 해요. 잘못된 부분: 「${typed}」`,
        `id should come after WHERE. Wrong part: "${typed}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("id");
    if (e) return err(e);
  }

  // 9) =
  if (s[iRef.i] !== "=")
    return m(
      `id 다음에는 등호(=)가 와야 해요. 잘못된 부분: 「${word()}」`,
      `An equals sign (=) should come after id. Wrong part: "${word()}"`
    );
  iRef.i += 1;
  {
    const e = spaceAfter("=");
    if (e) return err(e);
  }

  // 10) '내 보드 id'
  {
    if (s[iRef.i] !== "'")
      return m(
        `보드 이름은 작은따옴표로 감싸요: '${deviceId}'. 잘못된 부분: 「${word()}」`,
        `Wrap the board name in single quotes: '${deviceId}'. Wrong part: "${word()}"`
      );
    iRef.i += 1;
    const close = s.indexOf("'", iRef.i);
    if (close < 0) return m("작은따옴표(')를 닫아야 해요.", "Close the single quote (').");
    const idv = s.slice(iRef.i, close);
    if (idv !== deviceId)
      return m(
        `내 보드(${deviceId})만 바꿀 수 있어요. 잘못된 부분: 「${idv}」`,
        `You can only change your own board (${deviceId}). Wrong part: "${idv}"`
      );
    iRef.i = close + 1;
  }

  // 11) 세미콜론으로 끝
  if (iRef.i >= s.length)
    return m("문장은 세미콜론(;)으로 끝나야 해요.", "The statement must end with a semicolon (;).");
  if (s[iRef.i] !== ";") {
    if (s[iRef.i] === " ")
      return m(
        "표기 약속: 세미콜론(;)은 띄지 않고 따옴표 바로 뒤에 붙여 써요.",
        "Class style: Don't add a space before the semicolon (;). Put it right after the quote."
      );
    return m(
      `마지막은 세미콜론(;)이어야 해요. 잘못된 부분: 「${s.slice(iRef.i, iRef.i + 8)}」`,
      `The statement must end with a semicolon (;). Wrong part: "${s.slice(iRef.i, iRef.i + 8)}"`
    );
  }
  iRef.i += 1;
  if (iRef.i < s.length)
    return m(
      `세미콜론 뒤에는 아무것도 쓰지 않아요. 잘못된 부분: 「${s.slice(iRef.i).trim()}」`,
      `Don't write anything after the semicolon. Wrong part: "${s.slice(iRef.i).trim()}"`
    );

  return { ok: true, value };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SELECT 검사기 (U3-1, 심화 U3-3) — checkEduSql과 같은 엄격성으로 새 분기.
//   ▸ 정답 형태(방 07 예시, 컬럼 조합·limit 숫자만 달라도 됨):
//       SELECT hum, soil, created_at FROM public.sensor_readings WHERE device_id = 'esp32-07' ORDER BY created_at DESC LIMIT 5;
//   ▸ (심화) COUNT(*) 변형:
//       SELECT COUNT(*) FROM public.sensor_readings WHERE device_id = 'esp32-07';
//   ▸ 허용 변형: 컬럼은 temp·hum·soil·created_at 중 1개 이상 조합(콤마 뒤 한 칸, 순서 무관),
//     limit은 1~20, device_id는 내 보드(esp32-NN)만.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const SELECT_COLUMNS = ["temp", "hum", "soil", "created_at"] as const;
export type SelectColumn = (typeof SELECT_COLUMNS)[number];

export type SelectCheck =
  | { ok: true; kind: "select"; columns: SelectColumn[]; limit: number }
  | { ok: true; kind: "count" }
  | { ok: false; error: string };

export function checkEduSelectSql(input: string, deviceId: string, lang: Lang = "ko"): SelectCheck {
  const err = (error: string): SelectCheck => ({ ok: false, error });
  const m = (ko: string, en: string): SelectCheck => err(pick(lang, ko, en));
  const s = joinLines(input);
  if (!s)
    return m("SQL 문장을 입력한 뒤 실행을 눌러요.", "Type the SQL statement, then press Run.");
  { const fw = fullwidthHint(s); if (fw) return m(fw[0], fw[1]); }
  if (semicolonNotAtEnd(s)) return m(SEMI_KO, SEMI_EN);

  const iRef = { i: 0 };
  const word = makeWord(s, iRef);
  const spaceAfter = makeSpaceAfter(s, iRef, lang, { style: STYLE });

  // 1) select
  {
    const w = word();
    if (w.toLowerCase() !== "select") {
      return m(
        `「${w}」는 알 수 없는 명령이에요. SELECT로 시작해야 해요.`,
        `"${w}" isn't a command we know. It should start with SELECT.`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("SELECT");
    if (e) return err(e);
  }

  // 2) count(*) 또는 컬럼 목록
  let kind: "select" | "count" = "select";
  const columns: string[] = [];
  {
    const w0 = word();
    if (w0.toLowerCase() === "count(*)") {
      kind = "count";
      iRef.i += w0.length;
    } else if (w0.toLowerCase().startsWith("count")) {
      return m(
        `개수를 셀 때는 COUNT(*) 형태로 써요. 잘못된 부분: 「${w0}」`,
        `To count rows, write it as COUNT(*). Wrong part: "${w0}"`
      );
    } else {
      for (;;) {
        const raw = word();
        if (!raw)
          return m(
            "조회할 컬럼을 적어요 (temp·hum·soil·created_at 중에서).",
            "Write the columns to select (from temp, hum, soil, created_at)."
          );
        const hasComma = raw.endsWith(",");
        const name = hasComma ? raw.slice(0, -1) : raw;
        const key = name.toLowerCase(); // 컬럼 이름은 대소문자 무관, 결과 표 키는 소문자
        if (!name)
          return m(
            `콤마(,) 앞에 컬럼 이름이 있어야 해요. 잘못된 부분: 「${raw}」`,
            `There should be a column name before the comma. Wrong part: "${raw}"`
          );
        if (!(SELECT_COLUMNS as readonly string[]).includes(key)) {
          // 콤마 뒤에 공백 없이 다음 컬럼이 바로 붙은 경우(예: temp,soil) — word()가 콤마를
          // 토큰 끝이 아니라 중간에서 만나 name 전체가 통째로 무효 컬럼처럼 보인다.
          // 콤마 앞부분이 유효 컬럼이면 "무효 컬럼" 대신 진짜 원인(빈칸 누락)을 짚어준다.
          const mid = key.split(",");
          if (mid.length > 1 && (SELECT_COLUMNS as readonly string[]).includes(mid[0]))
            return m(
              `표기 약속: 콤마(,) 뒤에 빈칸 한 칸이 필요해요. 잘못된 부분: 「${name}」`,
              `Class style: Add one space after the comma (,). Wrong part: "${name}"`
            );
          // 마지막 컬럼 뒤에 콤마를 하나 더 붙이면 다음 낱말(from)이 컬럼 자리로 흘러온다 —
          // 그대로 두면 "from 은 쓸 수 없는 컬럼"이라며, 바로 다음 검사가 요구하는 낱말을
          // 학생에게 되돌려 준다(시킨 대로 고치면 더 멀어진다). 단, 이 예약어가 columns
          // 없이(루프 첫 반복, 즉 "select from …"처럼 컬럼을 하나도 안 쓴 경우) 나타나면
          // 콤마는 애초에 없다 — 그 경우는 "컬럼을 안 썼다"는 진짜 원인을 짚어준다.
          if (["from", "where", "order", "limit"].includes(key)) {
            if (columns.length === 0)
              return m(
                `「${name}」 앞에 조회할 컬럼이 없어요. temp·hum·soil·created_at 중에서 적어요.`,
                `There's no column before "${name}". Choose from temp, hum, soil, created_at.`
              );
            return m(
              `콤마(,)를 하나 더 썼어요. 마지막 컬럼 뒤에는 콤마를 붙이지 않아요.`,
              `You wrote one comma too many. Don't put a comma after the last column.`
            );
          }
          return m(
            `조회할 수 있는 컬럼은 temp·hum·soil·created_at뿐이에요. 잘못된 부분: 「${name}」`,
            `The only columns you can select are temp, hum, soil, and created_at. Wrong part: "${name}"`
          );
        }
        if (columns.includes(key))
          return m(
            `같은 컬럼을 두 번 쓰지 않아도 돼요: 「${name}」`,
            `You don't need to write the same column twice: "${name}"`
          );
        columns.push(key);
        iRef.i += raw.length;
        if (hasComma) {
          const e = spaceAfter(",", ",");
          if (e) return err(e);
          continue;
        }
        break;
      }
    }
  }
  {
    const label = kind === "count" ? "COUNT(*)" : columns[columns.length - 1];
    const e = spaceAfter(label);
    if (e) return err(e);
  }

  // 3) from
  {
    const w = word();
    // `select temp , hum` 처럼 콤마 앞을 띄우면 콤마가 여기까지 흘러와 "from 을 쓰라"는
    // 엉뚱한 안내가 된다(그대로 따르면 `select temp from , hum` 이 된다).
    if (w.startsWith(","))
      return m(
        "표기 약속: 콤마(,)는 앞 컬럼에 붙여 쓰고 뒤만 한 칸 띄어요: temp, hum",
        "Class style: Attach the comma (,) to the column before it and put one space after: temp, hum"
      );
    if (w.toLowerCase() !== "from") {
      // 컬럼 사이 콤마를 빠뜨리면 다음 컬럼이 여기까지 흘러온다 — 그대로 두면 판서에서
      // 그대로 옮겨 적은 유효 컬럼을 짚어 "여기에 from 을 쓰라"고 하고, 시킨 대로 고치면
      // 이번엔 테이블 이름 오진으로 주제까지 튄다.
      const bareCol = (w.endsWith(",") ? w.slice(0, -1) : w).toLowerCase();
      if (kind !== "count" && (SELECT_COLUMNS as readonly string[]).includes(bareCol))
        return m(
          `컬럼 사이는 콤마(,)로 이어요. 「${columns[columns.length - 1]}」 뒤에 콤마가 빠졌어요.`,
          `Join columns with a comma (,). The comma after "${columns[columns.length - 1]}" is missing.`
        );
      return m(
        `${kind === "count" ? "COUNT(*)" : "컬럼"} 다음에는 FROM이 와야 해요. 잘못된 부분: 「${w}」`,
        `FROM should come after ${kind === "count" ? "COUNT(*)" : "the columns"}. Wrong part: "${w}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("FROM");
    if (e) return err(e);
  }

  // 4) public.sensor_readings
  {
    const w = word();
    // word()는 빈칸에서만 끊기므로 where 절을 통째로 빠뜨린 줄(`… public.sensor_readings;`)이
    // 세미콜론까지 삼켜 "테이블 이름이 틀렸다"로 오진한다 — 진짜 문제는 where 누락이다.
    if (w.toLowerCase() === "public.sensor_readings;")
      return m(
        "WHERE 절이 빠졌어요. 내 보드만 골라야 해요.",
        "The WHERE clause is missing. You must select only your own board."
      );
    if (w.toLowerCase() !== "public.sensor_readings") {
      if (w.toLowerCase() === "sensor_readings")
        return m(
          `테이블은 public.sensor_readings라고 정확히 써요. 잘못된 부분: 「${w}」`,
          `Write the table exactly as public.sensor_readings. Wrong part: "${w}"`
        );
      return m(
        `sensor_readings 테이블이 아니에요. 잘못된 부분: 「${w}」`,
        `That's not the sensor_readings table. Wrong part: "${w}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("public.sensor_readings");
    if (e) return err(e);
  }

  // 5) where
  {
    const w = word();
    if (w.toLowerCase() !== "where") {
      return m(
        `public.sensor_readings 다음에는 WHERE가 와야 해요. 잘못된 부분: 「${w}」`,
        `WHERE should come after public.sensor_readings. Wrong part: "${w}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("WHERE");
    if (e) return err(e);
  }

  // 6) device_id
  {
    const w = word();
    if (w.toLowerCase() !== "device_id") {
      const bare = w.split("=")[0];
      if (bare.toLowerCase() === "device_id" && w.length > "device_id".length)
        return m(
          `표기 약속: 등호(=) 양옆에 빈칸을 한 칸씩 띄어요. 잘못된 부분: 「${w}」`,
          `Class style: Put one space on each side of the equals sign (=). Wrong part: "${w}"`
        );
      return m(
        `WHERE 다음에는 device_id가 와야 해요. 잘못된 부분: 「${bare || w}」`,
        `device_id should come after WHERE. Wrong part: "${bare || w}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("device_id");
    if (e) return err(e);
  }

  // 7) =
  if (s[iRef.i] !== "=")
    return m(
      `device_id 다음에는 등호(=)가 와야 해요. 잘못된 부분: 「${word()}」`,
      `An equals sign (=) should come after device_id. Wrong part: "${word()}"`
    );
  iRef.i += 1;
  {
    const e = spaceAfter("=");
    if (e) return err(e);
  }

  // 8) '내 보드 id'
  {
    if (s[iRef.i] !== "'")
      return m(
        `보드 이름은 작은따옴표로 감싸요: '${deviceId}'. 잘못된 부분: 「${word()}」`,
        `Wrap the board name in single quotes: '${deviceId}'. Wrong part: "${word()}"`
      );
    iRef.i += 1;
    const close = s.indexOf("'", iRef.i);
    if (close < 0) return m("작은따옴표(')를 닫아야 해요.", "Close the single quote (').");
    const idv = s.slice(iRef.i, close);
    if (idv !== deviceId)
      return m(
        `내 보드(${deviceId})만 조회할 수 있어요. 잘못된 부분: 「${idv}」`,
        `You can only query your own board (${deviceId}). Wrong part: "${idv}"`
      );
    iRef.i = close + 1;
  }

  if (kind === "count") {
    // count(*) — 따옴표 바로 뒤 세미콜론으로 끝 (컬럼 목록의 order by/limit 없음)
    if (iRef.i >= s.length)
      return m("문장은 세미콜론(;)으로 끝나야 해요.", "The statement must end with a semicolon (;).");
    if (s[iRef.i] !== ";") {
      if (s[iRef.i] === " ") {
        const tail = s.slice(iRef.i).trim().toLowerCase();
        if (tail.startsWith("order") || tail.startsWith("limit"))
          return m(
            "세는 문장에는 ORDER BY·LIMIT 을 쓰지 않아요.",
            "A counting query doesn't take ORDER BY or LIMIT."
          );
        return m(
          "표기 약속: 세미콜론(;)은 띄지 않고 따옴표 바로 뒤에 붙여 써요.",
          "Class style: Don't add a space before the semicolon (;). Put it right after the quote."
        );
      }
      return m(
        `마지막은 세미콜론(;)이어야 해요. 잘못된 부분: 「${s.slice(iRef.i, iRef.i + 8)}」`,
        `The statement must end with a semicolon (;). Wrong part: "${s.slice(iRef.i, iRef.i + 8)}"`
      );
    }
    iRef.i += 1;
    if (iRef.i < s.length) {
      // 컬럼 목록 문장의 습관대로 order by·limit 을 붙이는 실수 — 세는 문장에는 필요 없다.
      // 그냥 두면 "세미콜론 뒤에는 아무것도" 로 위치만 짚어 진짜 이유가 안 보인다.
      const tail = s.slice(iRef.i).trim().toLowerCase();
      if (tail.startsWith("order") || tail.startsWith("limit"))
        return m(
          "세는 문장에는 ORDER BY·LIMIT 을 쓰지 않아요.",
          "A counting query doesn't take ORDER BY or LIMIT."
        );
      return m(
        `세미콜론 뒤에는 아무것도 쓰지 않아요. 잘못된 부분: 「${s.slice(iRef.i).trim()}」`,
        `Don't write anything after the semicolon. Wrong part: "${s.slice(iRef.i).trim()}"`
      );
    }
    return { ok: true, kind: "count" };
  }

  // 9) order by created_at desc limit N (컬럼 목록일 때만)
  //   여기서 문장이 세미콜론으로 끝나 버렸다면 order by 절을 통째로 빠뜨린 것이다.
  //   그대로 spaceAfter 로 넘기면 「'esp32-01'」 뒤에 빈칸을 띄우라는 엉뚱한 안내가 나간다.
  //   (보드 id 뒤 ; 다음에 order by 를 이어 쓴 경우는 맨 앞 세미콜론 검사가 짚는다.)
  if (s[iRef.i] === ";")
    return m(
      "ORDER BY 절이 빠졌어요. 최신 것부터 보려면 정렬과 개수를 함께 적어요.",
      "The ORDER BY clause is missing. To see the newest rows first, add the sort and the row count."
    );
  {
    const e = spaceAfter(deviceId, deviceId);
    if (e) return err(e);
  }
  {
    const w = word();
    if (w.toLowerCase() !== "order") {
      return m(
        `'${deviceId}' 다음에는 ORDER BY가 와야 해요. 잘못된 부분: 「${w}」`,
        `ORDER BY should come after '${deviceId}'. Wrong part: "${w}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("ORDER");
    if (e) return err(e);
  }
  {
    const w = word();
    if (w.toLowerCase() !== "by") {
      return m(`ORDER 다음에는 BY가 와야 해요. 잘못된 부분: 「${w}」`, `BY should come after ORDER. Wrong part: "${w}"`);
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("ORDER BY");
    if (e) return err(e);
  }
  {
    const w = word();
    if (w.toLowerCase() !== "created_at") {
      return m(
        `ORDER BY 다음에는 created_at이 와야 해요. 잘못된 부분: 「${w}」`,
        `created_at should come after ORDER BY. Wrong part: "${w}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("created_at");
    if (e) return err(e);
  }
  {
    const w = word();
    if (w.toLowerCase() !== "desc") {
      // limit 절을 빠뜨리면 word()가 "desc;"를 잡아 "desc를 쓰라"고 학생이 방금 쓴 낱말을
      // 되돌려 준다 — 진짜 빠진 것은 limit 이다.
      if (w.toLowerCase() === "desc;")
        return m(
          "LIMIT 절이 빠졌어요. 몇 행까지 가져올지 적어요 (1~20).",
          "The LIMIT clause is missing. Say how many rows to fetch (1-20)."
        );
      return m(
        `created_at 다음에는 DESC가 와야 해요 (최신 순). 잘못된 부분: 「${w}」`,
        `DESC should come after created_at (newest first). Wrong part: "${w}"`
      );
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("DESC");
    if (e) return err(e);
  }
  {
    const w = word();
    if (w.toLowerCase() !== "limit") {
      return m(`DESC 다음에는 LIMIT이 와야 해요. 잘못된 부분: 「${w}」`, `LIMIT should come after DESC. Wrong part: "${w}"`);
    }
    iRef.i += w.length;
  }
  {
    const e = spaceAfter("LIMIT");
    if (e) return err(e);
  }

  let limit = 0;
  {
    // word()는 공백에서만 끊기므로, 바로 붙는 세미콜론(limit 5;)은 떼어내고 검사한다.
    // (limit 5;; 처럼 두 개 이상은 맨 앞 세미콜론 검사가 먼저 짚는다.)
    const raw = word();
    const w = raw.replace(/;+$/, "");
    if (!/^\d+$/.test(w))
      return m(`LIMIT은 숫자로 써요. 잘못된 부분: 「${w}」`, `Write LIMIT as digits. Wrong part: "${w}"`);
    const n = Number(w);
    if (n < 1 || n > 20)
      return m(
        `LIMIT은 1~20 사이 숫자로 써요. 잘못된 부분: 「${w}」`,
        `Write LIMIT as a number from 1 to 20. Wrong part: "${w}"`
      );
    limit = n;
    iRef.i += w.length;
  }

  // 10) 세미콜론으로 끝
  if (iRef.i >= s.length)
    return m("문장은 세미콜론(;)으로 끝나야 해요.", "The statement must end with a semicolon (;).");
  if (s[iRef.i] !== ";") {
    if (s[iRef.i] === " ")
      return m(
        "표기 약속: 세미콜론(;)은 띄지 않고 숫자 바로 뒤에 붙여 써요.",
        "Class style: Don't add a space before the semicolon (;). Put it right after the number."
      );
    return m(
      `마지막은 세미콜론(;)이어야 해요. 잘못된 부분: 「${s.slice(iRef.i, iRef.i + 8)}」`,
      `The statement must end with a semicolon (;). Wrong part: "${s.slice(iRef.i, iRef.i + 8)}"`
    );
  }
  iRef.i += 1;
  if (iRef.i < s.length)
    return m(
      `세미콜론 뒤에는 아무것도 쓰지 않아요. 잘못된 부분: 「${s.slice(iRef.i).trim()}」`,
      `Don't write anything after the semicolon. Wrong part: "${s.slice(iRef.i).trim()}"`
    );

  return { ok: true, kind: "select", columns: columns as SelectColumn[], limit };
}
