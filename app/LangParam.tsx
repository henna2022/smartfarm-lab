"use client";

// 다른 갈래 주소에서 넘겨받은 ?lang= 을 저장한다. 학생·선생님 첫 화면처럼 언어 설정을 읽지 않는 화면에서도 받아 두어야 뒤 화면이 그 언어로 뜬다
import { useEffect } from "react";
import { consumeLangParam } from "@/lib/lang";

export function LangParam() {
  useEffect(consumeLangParam, []);
  return null;
}
