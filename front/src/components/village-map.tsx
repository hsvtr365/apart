"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { occursToday } from "@/lib/map-filter";
import { categories, isPublicationCategory, type Post } from "@/lib/types";
import { Presence } from "./presence";
import { KakaoMap } from "./kakao-map";
import { request, useVillage } from "./store";
import { ChevronRight, Expand, List, Map, MapPin, X } from "lucide-react";
import { NewsRefreshButton } from "./news-refresh-button";
import { PostLink } from "./post-link";
export function VillageMap({
  posts,
  full = false,
  selected,
}: {
  posts: Post[];
  full?: boolean;
  selected?: string;
}) {
  const { data, revision, updatedPost } = useVillage();
  const demo = data?.mode === "demo";
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const mapQuery = useRef(params);
  if (pathname.startsWith("/map")) mapQuery.current = params;
  const period = full ? mapQuery.current.get("period") : null;
  const category = full ? mapQuery.current.get("category") : null;
  const todayOnly = period === "today" || (period !== "all" && !selected);
  const food = category !== "market" && category !== "none";
  const market = category !== "food" && category !== "none";
  const [activeId, setActiveId] = useState(selected);
  const [listOpen, setListOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const listButton = useRef<HTMLButtonElement>(null);
  const detailLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    setActiveId(selected);
    trigger.current = null;
    setListOpen(false);
  }, [selected]);
  function changeFilters(today: boolean, showFood: boolean, showMarket: boolean) {
    const url = new URL(window.location.href);
    url.pathname = "/map";
    if (today) url.searchParams.delete("period");
    else url.searchParams.set("period", "all");
    if (showFood && showMarket) url.searchParams.delete("category");
    else url.searchParams.set("category", showFood ? "food" : showMarket ? "market" : "none");
    setActiveId(undefined);
    if (selected) {
      router.replace(url.pathname + url.search + url.hash, { scroll: false });
    } else {
      window.history.replaceState(null, "", url);
    }
  }
  function choosePlace(id: string, button: HTMLButtonElement) {
    trigger.current = listOpen ? listButton.current : button;
    setListOpen(false);
    setActiveId(id === activeId && !listOpen ? undefined : id);
  }
  function closePlace() {
    setActiveId(undefined);
    const target = trigger.current?.isConnected ? trigger.current : listButton.current;
    target?.focus({ preventScroll: true });
  }
  const [remotePosts, setRemotePosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const options = { signal: controller.signal };
    async function load() {
      const params = new URLSearchParams({ today: String(!full || todayOnly) });
      if (full && food !== market)
        params.set("category", food ? "FOOD" : "MARKET");
      const result: Post[] = [];
      if (!full || food || market) {
        let cursor: string | null = null;
        do {
          if (cursor) params.set("cursor", cursor);
          const page: { posts: Post[]; nextCursor: string | null } =
            await request("/api/map-posts?" + params, options);
          result.push(
            ...page.posts.filter(
              (p) => !result.some((existing) => existing.id === p.id),
            ),
          );
          cursor = page.nextCursor;
        } while (cursor);
      }
      if (selected) {
        const post = await request<Post>(
          "/api/posts/" + encodeURIComponent(selected),
          options,
        );
        if (
          post.hidden ||
          post.adminDeleted ||
          post.userDeleted ||
          isPublicationCategory(post.category) ||
          post.latitude == null ||
          post.longitude == null
        )
          throw new Error("선택한 소식은 지도에 표시할 수 없어요.");
        if (!result.some((p) => p.id === post.id)) result.push(post);
      }
      if (!controller.signal.aborted) setRemotePosts(result);
    }
    void load()
      .catch((e) => {
        if (!controller.signal.aborted) {
          setRemotePosts([]);
          setError(e.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [demo, full, todayOnly, food, market, selected, revision, retry]);
  useEffect(() => {
    if (updatedPost)
      setRemotePosts((posts) =>
        posts.map((post) => (post.id === updatedPost.id ? updatedPost : post)),
      );
  }, [updatedPost]);
  const visible = (demo ? posts : remotePosts).filter((p) => {
    if (p.hidden || p.adminDeleted || p.userDeleted) return false;
    if (isPublicationCategory(p.category)) return false;
    if (p.id === selected) return true;
    if (!full) return occursToday(p);
    if (
      (p.category === "FOOD" && !food) ||
      (p.category === "MARKET" && !market)
    )
      return false;
    return !todayOnly || occursToday(p);
  });
  const points = visible.filter((p) =>
    demo ? p.mapX != null && p.mapY != null : p.latitude != null && p.longitude != null,
  );
  const active = points.find((p) => p.id === activeId);
  useEffect(() => {
    if (active && trigger.current) detailLink.current?.focus({ preventScroll: true });
  }, [active?.id]);
  return (
    <div
      className={"map-view " + (full ? "full" : "")}
      onKeyDown={(event) => {
        if (event.key === "Escape" && active && !(event.target as HTMLElement).closest("dialog")) {
          event.stopPropagation();
          closePlace();
        }
      }}
    >
      {full && (
        <div className="map-toolbar">
          <div className="map-filters" role="group" aria-label="지도 표시 조건">
            <div className="map-filter-period">
              <button aria-pressed={todayOnly} onClick={() => changeFilters(true, food, market)}>오늘</button>
              <button aria-pressed={!todayOnly} onClick={() => changeFilters(false, food, market)}>모두</button>
            </div>
            <button className="category-food" aria-pressed={food} onClick={() => changeFilters(todayOnly, !food, market)}>먹거리</button>
            <button className="category-market" aria-pressed={market} onClick={() => changeFilters(todayOnly, food, !market)}>요일장</button>
          </div>
          <div className="map-tools">
            <button
              type="button"
              ref={listButton}
              className="btn btn-secondary"
              aria-expanded={listOpen}
              onClick={() => {
                setActiveId(undefined);
                setListOpen(!listOpen);
              }}
            >
              {listOpen ? <Map size={18} aria-hidden="true" /> : <List size={18} aria-hidden="true" />}
              {listOpen ? "지도 보기" : "목록 보기"}
            </button>
            <NewsRefreshButton />
          </div>
        </div>
      )}
      <div className="map-surface">
        <div className="map-canvas" inert={listOpen} style={listOpen ? { visibility: "hidden" } : undefined}>
          {demo ? (
            <>
              <img className="map-art" src="/map.svg" alt="단지 배치 예시 지도" onClick={() => setActiveId(undefined)} />
              {points.map((post) => (
                <button
                  key={post.id}
                  type="button"
                  className={`map-marker map-marker-button demo-map-marker category-${post.category.toLowerCase()}`}
                  aria-label={`${categories[post.category]} · ${post.title} 위치 정보`}
                  aria-expanded={activeId === post.id}
                  style={{
                    left: `clamp(24px, ${post.mapX}%, calc(100% - 24px))`,
                    top: `clamp(44px, ${post.mapY}%, calc(100% - 24px))`,
                  }}
                  onClick={(event) => choosePlace(post.id, event.currentTarget)}
                >
                  <MapPin width={36} height={36} aria-hidden="true" />
                </button>
              ))}
              <small className="absolute bottom-2 left-2">단지 배치 예시 · 데모</small>
            </>
          ) : (
            <KakaoMap posts={points} selected={activeId} onSelect={choosePlace} onDismiss={() => setActiveId(undefined)} />
          )}
          {!full && (
            <Link href="/map" className="btn btn-secondary map-expand">
              <Expand size={18} aria-hidden="true" /> 지도 크게 보기
            </Link>
          )}
        </div>
        {listOpen && (
          <ul className="map-place-list" aria-label="지도에 표시한 장소">
            {points.map((post) => (
              <li key={post.id}>
                <button type="button" onClick={(event) => choosePlace(post.id, event.currentTarget)}>
                  <small>{categories[post.category]}</small>
                  <b>{post.title}</b>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {!demo && (loading || error) && (
          <div className="map-load-status" role={error ? "alert" : "status"}>
            {error || "지도 소식을 불러오는 중이에요."}
            {error && <button className="btn" onClick={() => setRetry((v) => v + 1)}>다시 시도</button>}
          </div>
        )}
        {!loading && !error && !points.length && (
          <p className="map-load-status" role="status">조건에 맞는 지도 소식이 없어요.</p>
        )}
        {active && !listOpen && (
          <section className="map-pin-card" aria-label={active.title + " 위치 정보"}>
            <div className="map-card-heading">
              <PostLink ref={detailLink} postId={active.id} className="map-callout-title">
                <span>{active.title}</span>
                <ChevronRight size={18} aria-hidden="true" />
              </PostLink>
              <button className="icon-btn" type="button" aria-label="위치 정보 닫기" onClick={closePlace}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            {active.category === "FOOD" && <div className="map-callout-actions"><Presence post={active} map /></div>}
          </section>
        )}
      </div>
    </div>
  );
}
