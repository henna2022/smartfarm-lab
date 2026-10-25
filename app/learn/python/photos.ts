export type Photo = { id: string; name: string; blob: Blob; preview: string; label: 0 | 1; example?: { sourceId: string; url: string } };
export type PhotoGroups = { train: Photo[]; validation: Photo[]; test: Photo[] };
export const EMPTY_GROUPS: PhotoGroups = { train: [], validation: [], test: [] };

export function disposePhotos(photos: Photo[]) {
  for (const photo of photos) URL.revokeObjectURL(photo.preview);
}

function dimensions(bytes: Uint8Array, mime: string): [number, number] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start: number, length: number) => String.fromCharCode(...bytes.slice(start, start + length));
  if (mime === "image/png" && bytes.length >= 24 && bytes.slice(0, 8).every((value, i) => value === [137, 80, 78, 71, 13, 10, 26, 10][i]) && ascii(12, 4) === "IHDR") return [view.getUint32(16), view.getUint32(20)];
  if (mime === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216) {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset++] !== 255) break;
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 217 || marker === 218) break;
      if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
      if (offset + 2 > bytes.length) break;
      const size = view.getUint16(offset);
      if (size < 2 || offset + size > bytes.length) break;
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && size >= 8) return [view.getUint16(offset + 5), view.getUint16(offset + 3)];
      offset += size;
    }
  }
  if (mime === "image/webp" && bytes.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const kind = ascii(12, 4);
    const uint24 = (i: number) => bytes[i] + bytes[i + 1] * 256 + bytes[i + 2] * 65536;
    if (kind === "VP8X") return [1 + uint24(24), 1 + uint24(27)];
    if (kind === "VP8 " && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42) return [view.getUint16(26, true) & 16383, view.getUint16(28, true) & 16383];
    if (kind === "VP8L" && bytes[20] === 47) return [1 + ((bytes[21] | bytes[22] << 8) & 16383), 1 + ((bytes[22] >> 6 | bytes[23] << 2 | bytes[24] << 10) & 16383)];
  }
  throw new Error("파일 내용과 형식이 맞는 JPG, PNG, WEBP 사진만 사용할 수 있어요.");
}

/** All-or-nothing import. Returned object URLs belong to the caller. */
export async function readPhotos(files: File[], label: 0 | 1, existing: Pick<Photo, "id">[], signal?: AbortSignal): Promise<Photo[]> {
  const imported: Photo[] = [];
  const ids = new Set(existing.map(photo => photo.id));
  const check = () => signal?.throwIfAborted();
  try {
    check();
    // Validate every header before creating previews or decoding images.
    for (const file of files) {
      check();
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("JPG, PNG, WEBP 사진만 사용할 수 있어요.");
      if (!file.size || file.size > 10 * 1024 * 1024) throw new Error("사진 한 장은 10MB 이하여야 해요.");
      const [width, height] = dimensions(new Uint8Array(await file.arrayBuffer()), file.type);
      if (!width || !height || width > 16000 || height > 16000 || width * height > 25_000_000) throw new Error("사진은 2,500만 화소 이하, 가로·세로 각각 16,000px 이하여야 해요.");
    }
    for (const file of files) {
      check();
      const bitmap = await createImageBitmap(file, { resizeWidth: 224, resizeHeight: 224, resizeQuality: "high", imageOrientation: "from-image" });
      let blob: Blob;
      let id: string;
      try {
        check();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 224;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("사진을 읽을 수 없어요. 다른 브라우저에서 다시 시도해 주세요.");
        context.drawImage(bitmap, 0, 0, 224, 224);
        const pixels = context.getImageData(0, 0, 224, 224).data;
        const digest = await crypto.subtle.digest("SHA-256", pixels);
        id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        check();
        if (ids.has(id)) throw new Error(`이미 추가한 사진과 같은 사진이 있어요: ${file.name}`);
        blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("사진 변환에 실패했어요.")), "image/png"));
      } finally { bitmap.close(); }
      check();
      ids.add(id);
      imported.push({ id, name: file.name, blob, preview: URL.createObjectURL(blob), label });
    }
    check();
    return imported;
  } catch (error) {
    disposePhotos(imported);
    if (signal?.aborted) throw error;
    if (error instanceof Error && error.name === "Error") throw error;
    throw new Error("사진을 해석하지 못했어요. 손상되지 않은 JPG, PNG, WEBP 파일을 선택해 주세요.");
  }
}
