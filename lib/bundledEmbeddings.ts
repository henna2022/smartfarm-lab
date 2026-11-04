"use client";

// 견본 사진의 미리 뽑은 특징(임베딩) — scripts/make_sample_embeddings.mjs 가 lib/trainer.ts embedImage 와 같은 계산으로 만든다.
//   딸기 익음 견본 786장을 교실 PC 에서 한 장씩 뽑으면 8~13분이 걸려(베타 10회차 실측 1장 0.66~1.0초) 미리 뽑아 둔다.
//   파일이 없거나(잎 견본) 받지 못했거나 견본 목록에 없는 사진이면 null — 호출부는 예전처럼 그 사진을 직접 뽑는다.

type Index = { dim: number; classes: Record<string, { file: string; files: string[] }> };
let index: Promise<Index | null> | null = null;
const classes = new Map<string, Promise<Map<string, Float32Array> | null>>();

function classRows(key: string) {
  let rows = classes.get(key);
  if (!rows) {
    rows = (async () => {
      index ??= fetch("/train-samples/embeddings.json").then((r) => (r.ok ? (r.json() as Promise<Index>) : null));
      const ix = await index;
      const c = ix?.classes[key];
      if (!ix || !c) return null;
      const res = await fetch(`/train-samples/${c.file}`);
      if (!res.ok) throw new Error(`${c.file} HTTP ${res.status}`);
      const flat = new Float32Array(await res.arrayBuffer());
      if (flat.length !== c.files.length * ix.dim) return null;
      return new Map(c.files.map((f, i) => [f, flat.subarray(i * ix.dim, (i + 1) * ix.dim)]));
    })().catch(() => {
      // 받지 못했으면(교실 와이파이 순단) 다음 호출에서 다시 받는다
      classes.delete(key);
      index = null;
      return null;
    });
    classes.set(key, rows);
  }
  return rows;
}

/** /train-samples/<클래스>/<파일> 견본의 미리 뽑은 특징. 없으면 null */
export async function bundledEmbedding(url: string): Promise<Float32Array | null> {
  const m = /^\/train-samples\/([^/]+)\/([^/]+)$/.exec(url);
  return (m && (await classRows(m[1]))?.get(m[2])) ?? null;
}
