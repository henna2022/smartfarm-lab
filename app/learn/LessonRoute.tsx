"use client";
import { LESSONS } from "@/lib/learning";
import LessonWorkspace from "./LessonWorkspace";
export default function LessonRoute({id}:{id:string}){const lesson=LESSONS.find(l=>l.id===id)!;return <LessonWorkspace key={id} lesson={lesson}/>;}
