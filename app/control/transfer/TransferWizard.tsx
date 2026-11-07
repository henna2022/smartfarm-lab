"use client";

import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { StepWizard } from "../stepWizard";
import { CameraIcon, DocumentSearchIcon, DocumentTextIcon, FilterIcon, HourglassIcon, TelescopeIcon } from "../icons";
import { pick, useLang } from "@/lib/lang";

const MARKS = { eval: DocumentTextIcon, quality: FilterIcon, threshold: HourglassIcon, diagnose: DocumentSearchIcon, bias: TelescopeIcon, camera: CameraIcon };
const LABELS: Record<string, string> = { samples: "견본\n데이터", webcam: "내 사진\n찍기", eval: "시험 평가", quality: "데이터\n실험", threshold: "판단보류\n실험", camera: "카메라\n판정" };
type Slot = { key: string; mark: Element | null; label: Element | null };

/** Presentation slots for the shared wizard, which currently exposes no icon/label slots.
 * Portals leave its buttons, focus, navigation, storage and progress subscription intact.
 * Remove this adapter when the common wizard gains presentation slots. */
export function TransferWizard(props: ComponentProps<typeof StepWizard>) {
  const root = useRef<HTMLDivElement>(null);
  const lang = useLang();
  const [slots, setSlots] = useState<Slot[]>([]);
  const keys = props.steps.map((step) => step.key).join(",");
  useLayoutEffect(() => {
    const buttons = root.current?.querySelectorAll<HTMLButtonElement>(".lab-wizard-card");
    if (!buttons) return;
    const next = keys.split(",").map((key, i) => {
      const button = buttons[i];
      const mark = key in MARKS ? button.querySelector(".lab-state-mark") : null;
      const label = key in LABELS ? button.querySelector(":scope > span:last-child") : null;
      mark?.classList.add("transfer-mark-slot");
      label?.classList.add("transfer-label-slot");
      if (key === "eval") button.setAttribute("aria-label", pick(lang, `${i + 1}단계 시험 평가`, `Step ${i + 1} Test evaluation`));
      return { key, mark, label };
    });
    // DOM portal targets only exist after the shared wizard has mounted.
    setSlots(next);
  }, [keys, lang]);
  return <div ref={root} className="transfer-wizard">
    <StepWizard {...props} />
    {slots.map(({ key, mark, label }) => {
      const Icon = MARKS[key as keyof typeof MARKS];
      const step = props.steps.find((s) => s.key === key);
      return <span key={key} className="contents">
        {mark && createPortal(<span className="transfer-mark" aria-hidden="true"><Icon /></span>, mark)}
        {label && createPortal(<span className="transfer-label">{lang === "ko" ? LABELS[key] : key === "eval" ? "Test evaluation" : step?.label}</span>, label)}
      </span>;
    })}
  </div>;
}
