"use client";
import { thumbnailUrl } from "@/lib/images";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useVillage } from "./store";
import { VillageMap } from "./village-map";
import { categories, type Post } from "@/lib/types";
import { sources } from "@/lib/sources";
import { InstagramEmbed } from "./instagram-embed";
import { PostLink } from "./post-link";
import { isTodayNews } from "@/lib/map-filter";
import { scheduleLabel } from "@/lib/schedule-label";
import {
  Bell,
  Building2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LayoutGrid,
  MapPin,
  Megaphone,
  Pause,
  Play,
  Utensils,
  Store,
  TrendingUp,
} from "lucide-react";
const noticeDate = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  timeZone: "Asia/Seoul",
});
const newsIcons = { FOOD: Utensils, MARKET: Store, NOTICE: Bell };

export function FeedTabs({ selected = "all" }: { selected?: string }) {
  return (
    <nav className="tabs" aria-label="피드 분류">
      {[["all", "전체"], ...Object.entries(categories)].map(([key, label]) => (
        <Link
          key={key}
          className={`tab category-${key.toLowerCase()}`}
          scroll={false}
          href={key === "all" ? "/feed" : "/feed/" + key.toLowerCase()}
          aria-current={
            selected.toUpperCase() === key.toUpperCase() ? "page" : undefined
          }
        >
          {key === "all" ? (
            <LayoutGrid size={18} aria-hidden="true" />
          ) : key === "FOOD" ? (
            <Utensils size={18} aria-hidden="true" />
          ) : key === "NOTICE" ? (
            <Building2 size={18} aria-hidden="true" />
          ) : (
            <Store size={18} aria-hidden="true" />
          )}
          {label}
        </Link>
      ))}
    </nav>
  );
}
function HomeNewsSection({ posts }: { posts: Post[] }) {
  const roller = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [canScroll, setCanScroll] = useState(false);
  const [scrollEdges, setScrollEdges] = useState({ start: true, end: false });
  const [range, setRange] = useState("");
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    setPlaying(!motion.matches);
    const stopForReducedMotion = () => {
      if (motion.matches) setPlaying(false);
    };
    motion.addEventListener("change", stopForReducedMotion);
    return () => motion.removeEventListener("change", stopForReducedMotion);
  }, []);
  useEffect(() => {
    const el = roller.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      setCanScroll(max > 1);
      setScrollEdges({
        start: el.scrollLeft <= 1,
        end: el.scrollLeft >= max - 1,
      });
      const bounds = el.getBoundingClientRect();
      const readable = Array.from(el.children).flatMap((card, index) => {
        const { left, right, width } = card.getBoundingClientRect();
        const visible =
          Math.min(bounds.right, right) - Math.max(bounds.left, left);
        return visible >= width / 2 ? [index + 1] : [];
      });
      const first = readable[0];
      const last = readable.at(-1);
      setRange(first === last ? String(first ?? "") : `${first}–${last}`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [posts.length]);
  function move(step: number, automatic = false) {
    const el = roller.current;
    if (!el) return;
    const first = el.children[0] as HTMLElement | undefined;
    const second = el.children[1] as HTMLElement | undefined;
    if (!first || !second) return;
    const stride = second.offsetLeft - first.offsetLeft;
    const max = el.scrollWidth - el.clientWidth;
    let next = Math.max(0, Math.min(max, el.scrollLeft + stride * step));
    if (automatic && step > 0 && el.scrollLeft >= max - 1) next = 0;
    el.scrollTo({
      left: next,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  useEffect(() => {
    if (!canScroll || !playing) return;
    const timer = setInterval(() => {
      const hovering =
        matchMedia("(hover: hover)").matches && roller.current?.matches(":hover");
      if (!document.hidden && !hovering) move(1, true);
    }, 5500);
    return () => clearInterval(timer);
  }, [canScroll, playing]);
  return (
    <section aria-labelledby="home-news-heading">
      <div className="home-section-heading">
        <h2 id="home-news-heading">
          <Megaphone size={23} strokeWidth={2.5} aria-hidden="true" />
          단지 소식
        </h2>
        {canScroll && (
          <div className="news-controls">
            <button
              type="button"
              className="carousel-arrow"
              aria-label="이전 소식"
              disabled={scrollEdges.start}
              onClick={() => {
                setPlaying(false);
                move(-1);
              }}
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <span className="carousel-count" aria-live={playing ? "off" : "polite"}>
              {range} / {posts.length}
            </span>
            <button
              type="button"
              className="carousel-arrow"
              aria-label="다음 소식"
              disabled={scrollEdges.end}
              onClick={() => {
                setPlaying(false);
                move(1);
              }}
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="carousel-toggle"
              aria-label={playing ? "자동 넘김 멈춤" : "자동 넘김 재생"}
              onClick={() => setPlaying((value) => !value)}
            >
              {playing ? (
                <Pause size={17} aria-hidden="true" />
              ) : (
                <Play size={17} aria-hidden="true" />
              )}
            </button>
          </div>
        )}
      </div>
      <div
        className="news-roller"
        ref={roller}
        onFocus={() => setPlaying(false)}
        onPointerDown={() => setPlaying(false)}
      >
        {posts.map((post) => {
          const CategoryIcon = newsIcons[post.category];
          const notice = post.category === "NOTICE";
          const schedule = notice ? "" : scheduleLabel(post);
          return (
            <PostLink
              postId={post.id}
              className={notice ? "news-card news-card-notice" : "news-card"}
              key={post.id}
            >
              <div className="news-card-copy">
                <span
                  className={`news-card-category news-${post.category.toLowerCase()}`}
                >
                  <CategoryIcon size={15} aria-hidden="true" />
                  {categories[post.category]}
                </span>
                <b className="news-card-title">{post.title}</b>
                {notice && post.noticeEndDate && (
                  <time dateTime={post.noticeEndDate} className="notice-card-date">
                    {noticeDate.format(new Date(post.noticeEndDate))}까지 게시
                  </time>
                )}
                {schedule && <span className="news-card-schedule">{schedule}</span>}
                <p className="news-card-body">{post.body}</p>
              </div>
              {notice ? (
                <ChevronRight className="notice-card-arrow" size={18} aria-hidden="true" />
              ) : (
                <span
                  className="news-card-image"
                  aria-hidden="true"
                  style={{
                    backgroundImage: `url("${thumbnailUrl(post.imageUrl) || (post.category === "MARKET" ? "/market.svg" : "/food.svg")}")`,
                  }}
                />
              )}
            </PostLink>
          );
        })}
      </div>
      {!posts.length && (
        <div className="empty">
          오늘 방문 일정과 게시 중인 공고가 없어요.{" "}
          <Link href="/feed" className="text-brand underline">지난 소식 보기</Link>
        </div>
      )}
    </section>
  );
}

export function Home() {
  const { data } = useVillage();
  if (!data) return null;
  const todayEligible =
    data.mode === "demo"
      ? data.posts.filter((p) => isTodayNews(p))
      : (data.todayPosts ?? []);
  const [firstVisit, ...otherVisits] = todayEligible
    .filter((post) => post.category !== "NOTICE")
    .slice(0, 8);
  const [firstNotice, ...otherNotices] = todayEligible
    .filter((post) => post.category === "NOTICE")
    .slice(0, 8);
  const news = [firstVisit, firstNotice, ...otherVisits, ...otherNotices].filter(
    (post): post is Post => post !== undefined,
  );
  function group(start: number, end: number) {
    return (
      <div className="grid md:grid-cols-2 md:gap-x-6">
        {sources.slice(start, end).map((s) => (
          <div key={s.name} className="min-w-0">
            <a
              className="row flex items-center justify-between gap-3"
              href={s.url}
              key={s.name}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>
                <b className="block">{s.name}</b>
                <small className="mt-1 block">{s.description}</small>
              </span>
              <ExternalLink size={18} aria-hidden="true" />
            </a>
            {s.url.startsWith("https://www.instagram.com/") && (
              <InstagramEmbed url={s.url} name={s.name} />
            )}
          </div>
        ))}
      </div>
    );
  }
  return (
    <>
      <div className="pt-4 text-sm leading-relaxed text-muted">
        <p>
          고양시 행신동 햇빛마을20단지의 먹거리·요일장 일정과 생활 공고를 이웃과
          나눕니다.
        </p>
        <Link className="underline" href="/about">
          생활정보 이용 안내·자주 묻는 질문
        </Link>
      </div>
      <HomeNewsSection posts={news} />
      <div className="pt-3">
        <VillageMap posts={todayEligible} />
      </div>
      <div className="home-section-heading">
        <h2>
          <TrendingUp size={23} strokeWidth={2.5} aria-hidden="true" />
          생활 피드
        </h2>
      </div>
      <div className="home-feed-filters">
        {[["all", "전체"], ...Object.entries(categories)].map(
          ([key, label]) => (
            <Link
              key={key}
              scroll={false}
              href={key === "all" ? "/feed" : "/feed/" + key.toLowerCase()}
              className={`home-feed-filter category-${key.toLowerCase()}`}
            >
              {key === "all" ? (
                <LayoutGrid size={19} aria-hidden="true" />
              ) : key === "FOOD" ? (
                <Utensils size={19} aria-hidden="true" />
              ) : key === "NOTICE" ? (
                <Building2 size={19} aria-hidden="true" />
              ) : (
                <Store size={19} aria-hidden="true" />
              )}
              {label}
            </Link>
          ),
        )}
      </div>
      <div className="home-section-heading">
        <h2>
          <MapPin size={23} strokeWidth={2.5} aria-hidden="true" />
          우리 동네 기관
        </h2>
      </div>
      {group(0, 4)}
      <details open>
        <summary className="min-h-11 cursor-pointer py-3">
          고양시 기관·문화 채널{" "}
          <small className="float-right">{sources.length - 4}곳</small>
        </summary>
        {group(4, sources.length)}
      </details>
    </>
  );
}
