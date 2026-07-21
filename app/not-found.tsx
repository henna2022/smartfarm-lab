import Link from "next/link";
import { Sprout } from "lucide-react";

export default function NotFound() {
  return (
    <main className="min-h-screen bg-bg-main flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-bg-card border border-brd rounded-3xl p-8 text-center shadow-sm">
        <div className="w-16 h-16 mx-auto mb-5 rounded-full bg-g5 border border-g4 flex items-center justify-center">
          <Sprout className="w-8 h-8 text-g1" />
        </div>
        <h1 className="text-xl font-extrabold text-g1 mb-3">
          페이지를 찾을 수 없어요
        </h1>
        <p className="text-sm text-txt2 leading-relaxed mb-6">
          주소가 잘못 입력됐거나 이동된 페이지예요.
          <br />
          아래 버튼으로 실습실로 돌아가면 계속 진행할 수 있어요.
        </p>
        <Link
          href="/control"
          className="inline-flex items-center justify-center gap-2 bg-g1 text-white text-base font-bold rounded-full px-6 py-3 hover:bg-g2 transition-colors"
        >
          실습실(/control)로 돌아가기
        </Link>
      </div>
    </main>
  );
}
