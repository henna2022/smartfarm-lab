// ━━━ 「도움 받기」 미리 쓴 힌트(학습 성장 설계안 14-2, 1단계). 막힘 코드(process.ts sqlFailCode)마다 세 단계 ━━━
//   1 개념 다시 보기 → 2 틀린 곳 → 3 비슷한 다른 예. 정답 문장은 통째로 주지 않는다(예는 다른 표·칸으로).
//   2단계에서 AI 튜터가 이 자리를 대신한다. [한국어, 영어]
type Hint = [string, string];

const SIMILAR_UPDATE: Hint = [
  "비슷한 예: UPDATE public.pots SET color = 'red' WHERE id = 'pot-03'; 표·칸·값만 내 것으로 바꿔 봐요.",
  "A similar example: UPDATE public.pots SET color = 'red' WHERE id = 'pot-03'; Swap in your own table, column and value.",
];

export const SQL_HINTS: Record<string, Hint[]> = {
  empty: [
    [
      "먼저 위 「SQL 문장의 뼈대」 카드를 다시 봐요. 바꾸는 문장은 UPDATE, 읽는 문장은 SELECT로 시작해요.",
      "Look again at the 'shape of a SQL statement' card. Changing starts with UPDATE, reading with SELECT.",
    ],
    ["칸이 비어 있어요. 첫 낱말부터 쳐 봐요.", "The box is empty. Start with the first word."],
    SIMILAR_UPDATE,
  ],
  semicolon: [
    [
      "SQL 문장은 세미콜론(;)으로 끝나요. 줄을 바꿔도 세미콜론은 맨 끝에 한 번만 붙여요.",
      "A SQL statement ends with a semicolon (;). Even across lines, put it once at the very end.",
    ],
    [
      "문장 맨 끝을 봐요. 세미콜론이 빠졌거나, 중간에 하나 더 들어가 있어요.",
      "Check the very end. The semicolon is missing, or there is an extra one in the middle.",
    ],
    ["예: ... WHERE id = 'pot-03'; 따옴표를 닫은 바로 뒤에 붙여요.", "Example: ... WHERE id = 'pot-03'; It goes right after the closing quote."],
  ],
  comma: [
    [
      "칸을 여럿 쓸 때만 콤마(,)로 이어요. 콤마는 앞 칸에 붙이고 뒤에 한 칸 띄어요.",
      "Use a comma (,) only between several columns. Attach it to the column before and add one space after.",
    ],
    [
      "칸 이름 사이를 봐요. 콤마가 빠졌거나, 마지막 칸 뒤에 콤마가 하나 더 있거나, 콤마 뒤가 붙어 있어요.",
      "Look between the column names: a comma is missing, there is one after the last column, or there is no space after it.",
    ],
    ["예: SELECT name, color FROM ... 마지막 칸(color) 뒤에는 콤마가 없어요.", "Example: SELECT name, color FROM ... No comma after the last column (color)."],
  ],
  quote: [
    ["글자 값은 작은따옴표(')로 감싸고, 숫자 값은 따옴표 없이 써요.", "Wrap text values in single quotes ('); leave numbers bare."],
    [
      '값을 감싼 따옴표를 봐요. 한쪽만 있거나 큰따옴표(")를 썼을 수 있어요.',
      'Check the quotes around the value. One side may be missing, or you may have used double quotes (").',
    ],
    ["예: color = 'red' 는 글자, size = 25 는 숫자예요.", "Example: color = 'red' is text, size = 25 is a number."],
  ],
  bracket: [
    ["개수를 셀 때는 COUNT 뒤에 괄호와 별표를 붙여 써요.", "To count rows, write COUNT followed by brackets with a star."],
    ["COUNT 와 괄호 사이에 빈칸이 없어야 하고, 괄호 안에는 * 하나만 들어가요.", "No space between COUNT and the bracket, and only * goes inside."],
    ["예: SELECT COUNT(*) FROM public.pots; 표 이름만 내 것으로 바꿔요.", "Example: SELECT COUNT(*) FROM public.pots; Change only the table name."],
  ],
  spacing: [
    [
      "낱말 사이는 빈칸 한 칸, 등호(=) 앞뒤도 한 칸씩 띄어요. 수업에서 정한 표기 약속이에요.",
      "One space between words and on each side of =. That is the class writing style.",
    ],
    ["오류 문장에 칠해진 곳을 봐요. 빈칸이 둘이거나 붙어 있어요.", "Look at the highlighted part of the message. There are two spaces or none."],
    ["예: SET color = 'red' (SET 뒤 한 칸, = 앞뒤 한 칸)", "Example: SET color = 'red' (one space after SET, one on each side of =)"],
  ],
  device: [
    ["WHERE 는 「어느 줄」을 고르는 곳이에요. 내 보드 줄만 고를 수 있어요.", "WHERE picks which row. You can only pick your own board's row."],
    [
      "WHERE 뒤 값을 봐요. 내 보드 id 는 esp32- 뒤에 내 자리 번호 두 자리예요.",
      "Check the value after WHERE. Your board id is esp32- plus your two-digit seat number.",
    ],
    ["예: 3번 자리면 'esp32-03', 12번 자리면 'esp32-12'.", "Example: seat 3 is 'esp32-03', seat 12 is 'esp32-12'."],
  ],
  table: [
    [
      "표 이름 앞에는 public. 을 붙여요. 보드 설정은 devices 표, 측정값은 sensor_readings 표에 있어요.",
      "Put public. before the table name. Board settings live in devices, readings in sensor_readings.",
    ],
    ["UPDATE 나 FROM 바로 뒤 낱말을 봐요. 표 이름의 철자를 확인해요.", "Check the word right after UPDATE or FROM. Check the table name's spelling."],
    ["예: UPDATE public.pots ... / FROM public.pots ...", "Example: UPDATE public.pots ... / FROM public.pots ..."],
  ],
  where: [
    [
      "WHERE 가 없으면 표의 모든 줄이 바뀌어요. 그래서 이 수업에서는 꼭 WHERE 로 내 줄을 골라요.",
      "Without WHERE every row changes, so in this class always pick your row with WHERE.",
    ],
    ["값 뒤에 WHERE 가 있는지, 그 뒤가 「칸 = 값」 모양인지 봐요.", "Check that WHERE follows the value and is followed by 'column = value'."],
    ["예: ... SET color = 'red' WHERE id = 'pot-03';", "Example: ... SET color = 'red' WHERE id = 'pot-03';"],
  ],
  where_col: [
    [
      "WHERE 바로 뒤에는 줄을 고를 때 쓰는 칸 이름이 와요. 보드를 가리키는 칸 이름은 표마다 달라요.",
      "Right after WHERE comes the column used to pick a row. The column that names the board differs from table to table.",
    ],
    [
      "WHERE 바로 뒤 칸 이름을 봐요. UPDATE 나 FROM 뒤에 쓴 표에 있는, 보드를 가리키는 칸이어야 해요.",
      "Check the column name right after WHERE. It must be the board column of the table you wrote after UPDATE or FROM.",
    ],
    [
      "예: 화분 표(pots)는 WHERE id = 'pot-03', 물 준 기록 표(waterings)는 WHERE pot_id = 'pot-03'",
      "Example: the pots table uses WHERE id = 'pot-03', the waterings table uses WHERE pot_id = 'pot-03'",
    ],
  ],
  keyword: [
    [
      "명령어 순서가 정해져 있어요. UPDATE 표 SET 칸 = 값 WHERE ..., SELECT 칸 FROM 표 WHERE ...",
      "Commands come in a fixed order: UPDATE table SET column = value WHERE ..., SELECT columns FROM table WHERE ...",
    ],
    ["오류 문장이 말한 자리 앞뒤의 명령어 철자와 순서를 봐요.", "Check the spelling and order of the commands around the place the message points to."],
    [
      "예: SELECT name FROM public.pots WHERE id = 'pot-03' ORDER BY name LIMIT 3;",
      "Example: SELECT name FROM public.pots WHERE id = 'pot-03' ORDER BY name LIMIT 3;",
    ],
  ],
  column: [
    [
      "SET 뒤에는 바꿀 칸 이름이 와요. 이번 활동에서 바꿀 수 있는 칸은 화면 설명에 적혀 있어요.",
      "The column to change comes after SET. The screen text above names the column for this activity.",
    ],
    ["칸 이름 철자를 봐요. 밑줄(_)이 빠지기 쉬워요.", "Check the column name's spelling. The underscore (_) is easy to miss."],
    ["예: SET color = ... 처럼 칸 이름 하나만 써요.", "Example: write just one column name, like SET color = ..."],
  ],
  value: [
    [
      "글자 값은 따옴표 안에, 숫자 값은 그대로 써요. 이름, 핀 번호, LIMIT 숫자는 쓸 수 있는 값이 정해져 있어요.",
      "Text values go inside quotes, numbers as they are. Names, pin numbers and the LIMIT number each have a set of allowed values.",
    ],
    [
      "오류 문장이 말한 값을 봐요. 핀은 화면의 「시험할 수 있는 핀」 목록에 있는 번호, LIMIT은 1~20 사이 숫자, 이름은 영문·숫자 16자까지예요.",
      "Check the value the message points to. A pin must be in the 'Pins you can try' list on screen, LIMIT must be 1 to 20, a name can be up to 16 letters and digits.",
    ],
    [
      "예: 이름은 영문·숫자로 'HANA', 핀은 목록에 있는 숫자로 26, 개수는 LIMIT 3",
      "Example: a name in letters and digits like 'HANA', a pin as a listed number like 26, a row count like LIMIT 3",
    ],
  ],
  other: [
    ["위 「SQL 문장의 뼈대」 카드와 내 문장을 낱말 하나씩 맞대어 봐요.", "Compare your statement with the 'shape of a SQL statement' card word by word."],
    ["오류 문장에 칠해진 부분부터 고쳐요.", "Fix the highlighted part of the message first."],
    SIMILAR_UPDATE,
  ],
};

export const HINT_STEPS = 3;
