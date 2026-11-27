"use client";
import { thumbnailUrl } from "@/lib/images";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useVillage } from "./store";
import { VillageMap } from "./village-map";
import { categories, categoryKeys, isPublicationCategory, type Post } from "@/lib/types";
import { sources } from "@/lib/sources";
import { InstagramEmbed } from "./instagram-embed";
import { PostLink } from "./post-link";
import { categoryIcons } from "./category-icons";
import { isTodayNews } from "@/lib/map-filter";
import { scheduleLabel } from "@/lib/schedule-label";
import {
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ExternalLink,
  LayoutGrid,
  MapPin,
  Megaphone,
  Pause,
  Play,
  TrendingUp,
} from "lucide-react";
const noticeDate = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  timeZone: "Asia/Seoul",
});
const feedTabs = ["all", ...categoryKeys] as const;

export function FeedTabs({ selected = "all" }: { selected?: string }) {
  return (
    <nav className="tabs" aria-label="피드 분류">
      {feedTabs.map((key) => {
        const Icon = key === "all" ? LayoutGrid : categoryIcons[key];
        return (
          <Link
            key={key}
            className={`tab category-${key.toLowerCase()}`}
            scroll={false}
            href={key === "all" ? "/feed" : "/feed/" + key.toLowerCase()}
            aria-current={
              selected.toUpperCase() === key.toUpperCase() ? "page" : undefined
            }
          >
            <Icon size={18} aria-hidden="true" />
            {key === "all" ? "전체" : categories[key]}
          </Link>
        );
      })}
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
          const CategoryIcon = categoryIcons[post.category];
          const publication = isPublicationCategory(post.category);
          const schedule = publication ? "" : scheduleLabel(post);
          const categoryClass = "category-" + post.category.toLowerCase();
          return (
            <PostLink
              postId={post.id}
              className={`news-card ${categoryClass}${publication ? " news-card-publication" : ""}`}
              key={post.id}
            >
              <div className="news-card-copy">
                <span className="news-card-category">
                  <CategoryIcon size={15} aria-hidden="true" />
                  {categories[post.category]}
                </span>
                <b className="news-card-title">{post.title}</b>
                {publication && post.noticeEndDate && (
                  <time dateTime={post.noticeEndDate} className="news-card-end">
                    {noticeDate.format(new Date(post.noticeEndDate))}까지 게시
                  </time>
                )}
                {schedule && <span className="news-card-schedule">{schedule}</span>}
                <p className="news-card-body">{post.body}</p>
              </div>
              {publication ? (
                <ChevronRight className="news-card-arrow" size={18} aria-hidden="true" />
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
          오늘 방문 일정과 게시 중인 공고·생활 소식이 없어요.{" "}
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
    .filter((post) => !isPublicationCategory(post.category))
    .slice(0, 8);
  const [firstPublication, ...otherPublications] = todayEligible
    .filter((post) => isPublicationCategory(post.category))
    .slice(0, 8);
  const news = [firstVisit, firstPublication, ...otherVisits, ...otherPublications].filter(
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
        {feedTabs.map((key) => {
          const Icon = key === "all" ? LayoutGrid : categoryIcons[key];
          return (
            <Link
              key={key}
              scroll={false}
              href={key === "all" ? "/feed" : "/feed/" + key.toLowerCase()}
              className={`home-feed-filter category-${key.toLowerCase()}`}
            >
              <Icon size={18} aria-hidden="true" />
              {key === "all" ? "전체" : categories[key]}
            </Link>
          );
        })}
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
      <footer className="mt-4 border-t border-line pt-2">
        <Link href="/about" className="row flex min-h-11 items-center gap-2 border-b-0 text-muted">
          <CircleHelp size={18} aria-hidden="true" />
          <span className="flex-1">이용 안내·자주 묻는 질문</span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      </footer>
    </>
  );
}
