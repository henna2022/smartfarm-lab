"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { disposePhotos, readPhotos, type PhotoGroups } from "./photos";
import styles from "./photos.module.css";

type Props = {
  groups: PhotoGroups;
  onChange: (group: keyof PhotoGroups, photos: PhotoGroups[keyof PhotoGroups]) => void;
  onBusy: (busy: boolean) => void;
  disabled: boolean;
  reservedIds?: string[];
};
const GROUPS = [["train", "학습"], ["validation", "검증"], ["test", "시험"]] as const;

export default function PhotoDataset({ groups, onChange, onBusy, disabled, reservedIds = [] }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const current = useRef(groups);
  const busyCallback = useRef(onBusy);
  useEffect(() => { current.current = groups; }, [groups]);
  useEffect(() => { busyCallback.current = onBusy; }, [onBusy]);

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
    busyCallback.current(false);
  }, []);

  async function add(event: ChangeEvent<HTMLInputElement>, group: keyof PhotoGroups, label: 0 | 1) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length || disabled || active.current) return;
    const snapshot = current.current;
    if (snapshot[group].filter(photo => photo.label === label).length + files.length > 50) {
      setError("각 묶음에는 건강 사진 50장, 병해 사진 50장까지 추가할 수 있어요. 이번 선택은 추가하지 않았어요.");
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); onBusy(true); setError("");
    try {
      const photos = await readPhotos(files, label, [...Object.values(snapshot).flat(), ...(group === "test" ? reservedIds.map(id => ({ id })) : [])], controller.signal);
      if (controller.signal.aborted || current.current !== snapshot) {
        disposePhotos(photos);
        return;
      }
      // The parent owns accepted URLs and releases them when replaced or unmounted.
      onChange(group, [...snapshot[group], ...photos]);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "사진을 추가하지 못했어요.");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false); busyCallback.current(false);
      }
    }
  }

  function clear(group: keyof PhotoGroups, label: 0 | 1) {
    if (disabled || active.current) return;
    const removed = groups[group].filter(photo => photo.label === label);
    onChange(group, groups[group].filter(photo => photo.label !== label));
    disposePhotos(removed);
    setError("");
  }

  return <section className={styles.dataset} aria-label="직접 찍은 잎 사진 준비" aria-busy={busy}>
    <div className={styles.intro}>
      <h3>사진 묶음 확인 · 내 사진 올리기</h3>
      <p>기본 예제를 사용하거나 학습·검증·시험에 각각 건강 50장과 병해 50장, 총 300장을 직접 올릴 수 있어요. JPG·PNG·WEBP, 한 장당 10MB·2,500만 화소까지 사용할 수 있어요.</p>
      <p>학습은 모델을 가르치고, 검증은 설정을 비교하며, 시험은 마지막 실력을 확인하는 사진이에요. 시험에는 <strong>새로운 잎이나 다른 날 촬영한 사진</strong>을 사용하세요.</p>
      <p>같은 사진은 이름이나 메타데이터를 바꿔도 중복으로 막아요. 비슷한 사진·연속 촬영 사진까지 구분하지는 못하니 직접 나누어 주세요. 건강·병해 구분은 <strong>사용자가 정하는 정답</strong>이며 AI 진단이 아니에요.</p>
      <p className={styles.local}>사진은 이 브라우저에서만 처리하며 서버로 올리지 않아요. 새로고침하면 다시 선택해야 해요.</p>
    </div>
    <div className={styles.grid}>
      {GROUPS.map(([group, title]) => <fieldset key={group} className={styles.group} disabled={disabled || busy}>
        <legend>{title} 사진 <span>{groups[group].length} / 100장</span></legend>
        {([0, 1] as const).map(label => {
          const photos = groups[group].filter(photo => photo.label === label);
          const category = label === 0 ? "건강" : "병해";
          return <div className={styles.category} key={label}>
            <div className={styles.row}><strong>{category} {photos.length} / 50장</strong>
              <button type="button" onClick={() => clear(group, label)} disabled={disabled || busy || !photos.length} aria-label={`${title} ${category} 사진 모두 비우기`}>비우기</button>
            </div>
            <label className={styles.inputLabel}>{title} {category} 사진
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={event => void add(event, group, label)} disabled={disabled || busy || photos.length >= 50} />
            </label>
            {!!photos.length && <div className={styles.previews}>
              {photos.slice(0, 3).map(photo => <Image unoptimized key={photo.id} src={photo.preview} alt={`${category}: ${photo.name}`} width={52} height={52} />)}
              {photos.length > 3 && <span>외 {photos.length - 3}장</span>}
            </div>}
          </div>;
        })}
      </fieldset>)}
    </div>
    <div role="status" aria-live="polite" className={styles.status}>{busy ? "사진을 확인하고 있어요. 이번 선택에 문제가 있으면 모두 취소돼요." : "각 묶음은 건강·병해 사진 50장씩 사용해요. 채워진 묶음은 비운 뒤 내 사진으로 바꿀 수 있어요."}</div>
    {error && <p role="alert" className={styles.error}>{error} 이번에 선택한 사진은 추가하지 않았어요.</p>}
  </section>;
}
