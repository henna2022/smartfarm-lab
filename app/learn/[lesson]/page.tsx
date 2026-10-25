import { notFound } from "next/navigation";
// Curriculum data is passed through the client boundary; lookup happens there.
import LessonRoute from "../LessonRoute";
export default async function LessonPage({params}:{params:Promise<{lesson:string}>}){
 const {lesson}=await params;
 const allowed=["kit-intro","sensors","light","weather","rules","data","ai","python-ai","confidence","capstone"];
 if(!allowed.includes(lesson))notFound();
 return <LessonRoute id={lesson}/>;
}
