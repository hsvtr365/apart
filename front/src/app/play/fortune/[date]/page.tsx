import { notFound } from "next/navigation";
import cards from "../../../../../fortune/cards.json";
import Link from "next/link";
import { Share } from "../share";
import { ArrowLeft, Sparkles, ArrowRight } from "lucide-react";

const archive: Record<string, string[]> = cards;
type Props = { params: Promise<{ date: string }> };
export async function generateMetadata({ params }: Props) {
  const { date } = await params;
  const card = archive[date];
  return {
    title: card ? date + " · " + card[0] : "동네 운세",
    openGraph: {
      title: date + " · " + (card?.[0] ?? "동네 운세"),
      description: card?.[1],
    },
  };
}
export default async function Card({ params }: Props) {
  const { date } = await params;
  if (!Object.hasOwn(archive, date)) notFound();
  const [title, mission] = archive[date];
  return (
    <main className="fortune">
      <Link className="fortune-back" href="/play/fortune"><ArrowLeft size={18} aria-hidden="true" /> 운세 메뉴</Link>
      <article className="fortune-result fortune-daily-card"><Sparkles size={26} aria-hidden="true" />
        <small>{date} · 오늘의 동네 운세</small>
        <h1>{title}</h1>
        <p>오늘 이웃들과 함께 해볼 작은 미션</p>
        <strong>{mission}</strong>
      </article>
      <Share />
      <Link className="fortune-action" href="/play/fortune/today">오늘 카드 보기 <ArrowRight size={18} aria-hidden="true" /></Link>
      <details>
        <summary>어떻게 정하나요?</summary>한국 시간 정오의 기문둔갑 계산으로
        테마를 고르고, 그 테마가 돌아올 때마다 미션을 바꿉니다.
      </details>
    </main>
  );
}
