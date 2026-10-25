import { disposePhotos, readPhotos, type Photo, type PhotoGroups } from "./photos";

type Example = { url: string; label: 0 | 1; name: string; sourceId: string };
type Manifest = { groups: Record<keyof PhotoGroups, Example[]> };
const roles = ["train", "validation", "test"] as const;

function validate(value: unknown): Manifest {
  const manifest = value as Manifest | null;
  const urls = new Set<string>();
  const sourceRoles = new Map<string, string>();
  for (const role of roles) {
    const rows = manifest?.groups?.[role];
    if (!Array.isArray(rows) || rows.length !== 100 || rows.filter(row => row?.label === 0).length !== 50 || rows.filter(row => row?.label === 1).length !== 50) throw new Error("예제 사진 목록의 장수나 정답 구성이 맞지 않아요.");
    for (const row of rows) {
      if (typeof row.url !== "string" || !new RegExp(`^/personal-python-examples/${role}/[a-z0-9_-]+\\.jpg$`).test(row.url) || typeof row.name !== "string" || typeof row.sourceId !== "string" || !row.sourceId || urls.has(row.url)) throw new Error("예제 사진 목록이 올바르지 않아요.");
      if (sourceRoles.has(row.sourceId) && sourceRoles.get(row.sourceId) !== role) throw new Error("예제 원본이 학습·검증·시험 사이에 겹쳐요.");
      urls.add(row.url); sourceRoles.set(row.sourceId, role);
    }
  }
  return manifest!;
}

/** Transactional: callers keep their current photos until all 300 are decoded. */
export async function loadExamples(signal: AbortSignal, progress: (count: number) => void): Promise<PhotoGroups> {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();
  const imported: Photo[] = [];
  const groups: PhotoGroups = { train: [], validation: [], test: [] };
  try {
    const response = await fetch("/personal-python-examples/manifest.json", { signal: controller.signal });
    if (!response.ok) throw new Error("기본 예제 목록을 불러오지 못했어요.");
    const manifest = validate(await response.json());
    for (const role of roles) {
      const rows = manifest.groups[role];
      for (let start = 0; start < rows.length; start += 8) {
        controller.signal.throwIfAborted();
        const batch = rows.slice(start, start + 8);
        const files = await Promise.all(batch.map(async row => {
          const result = await fetch(row.url, { signal: controller.signal });
          if (!result.ok) throw new Error("예제 사진을 불러오지 못했어요. 다시 시도해 주세요.");
          const blob = await result.blob();
          return new File([blob], `예제_${role}_${row.name}`, { type: "image/jpeg" });
        }));
        for (const [index, row] of batch.entries()) {
          const photos = await readPhotos([files[index]], row.label, imported, controller.signal);
          const photo: Photo = { ...photos[0], example: { sourceId: row.sourceId, url: row.url } };
          imported.push(photo); groups[role].push(photo);
          progress(imported.length);
        }
      }
    }
    controller.signal.throwIfAborted();
    return groups;
  } catch (error) {
    controller.abort(); disposePhotos(imported); throw error;
  } finally { signal.removeEventListener("abort", cancel); }
}
