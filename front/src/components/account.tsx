"use client";
import { Settings, Pencil } from "lucide-react";
import { AccountSettings } from "./account-settings";
import { usePagedList } from "./use-paged-list";
import { LoadingMask } from "./loading-mask";
import { useEffect, useState } from "react";
import Link from "next/link";
import { PostLink } from "./post-link";
import { useSearchParams } from "next/navigation";
import { useVillage, request } from "./store";
import { categories, type Post } from "@/lib/types";
export function Account() {
  const params = useSearchParams();
  const { data, act, notify, busy } = useVillage();
  const [settings, setSettings] = useState(false);
  const [tab, setTab] = useState("posts"),
    [editing, setEditing] = useState(false);
  useEffect(() => {
    if (data?.user && !data.user.building?.trim()) setEditing(true);
  }, [data?.user?.id, data?.user?.building]);
  const {
    page,
    loading,
    error,
    more: loadMore,
  } = usePagedList(
    `${data?.user?.id ?? "guest"}:${tab}`,
    !!data?.user && data.mode === "live" && tab !== "received",
    data,
    async (cursor, signal) => {
      const result = await request<{
        posts: Post[];
        nextCursor: string | null;
      }>(
        "/api/activity?tab=" +
          tab +
          (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
        { signal },
      );
      return {
        items: result.posts,
        nextCursor: result.nextCursor,
        value: null,
      };
    },
  );
  if (!data) return null;
  const user = data.user;
  const rows =
    data.mode === "demo"
      ? data.posts.filter(
          (p) =>
            !p.userDeleted &&
            (tab === "liked"
              ? p.liked
              : tab === "comments"
                ? p.comments.some((c) => c.authorId === user?.id)
                : p.authorId === user?.id),
        )
      : (page?.items ?? []);
  const next = page?.nextCursor;
  const tabs = [
    ["posts", "내 글"],
    ["comments", "내 댓글"],
    ["received", "받은 댓글"],
    ["liked", "좋아요"],
  ];
  return (
    <>
      <h1 className="page-title">내 정보</h1>
      {settings && user && (
        <AccountSettings onClose={() => setSettings(false)} />
      )}
      {params.get("login") === "failed" && (
        <p role="alert" className="mb-3 text-red-700">
          카카오 로그인을 완료하지 못했어요. 다시 시도해주세요.
        </p>
      )}
      <div className="panel">
        {user ? (
          <>
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-sm bg-soft">
                나
              </span>
              <div>
                <div className="flex items-center gap-1">
                  <h2>{user.nickname}</h2>
                  <button
                    type="button"
                    className="icon-btn text-muted"
                    aria-label="프로필 수정"
                    aria-expanded={editing}
                    onClick={() => setEditing(!editing)}
                  >
                    <Pencil size={17} aria-hidden="true" />
                  </button>
                </div>
                <small>{user.building || "동 미설정"}</small>
              </div>
              <button
                type="button"
                className="icon-btn ml-auto"
                aria-label="계정 설정"
                onClick={() => setSettings(true)}
              >
                <Settings size={22} aria-hidden="true" />
              </button>
            </div>
            {editing && (
              <form
                className="mt-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  try {
                    await act("profile", "", {
                      nickname: form.get("nickname"),
                      building: form.get("building") || null,
                    });
                    setEditing(false);
                    notify("프로필을 저장했어요.");
                  } catch (e) {
                    notify((e as Error).message);
                  }
                }}
              >
                <div className="grid grid-cols-2 gap-3">
                  <label>
                    <span className="field">닉네임</span>
                    <input
                      name="nickname"
                      maxLength={12}
                      required
                      defaultValue={user.nickname}
                    />
                  </label>
                  <label>
                    <span className="field">동 · 선택</span>
                    <select name="building" defaultValue={user.building || ""}>
                      <option value="">동 선택</option>
                      {Array.from(
                        { length: 17 },
                        (_, i) => `${2001 + i}동`,
                      ).map((building) => (
                        <option key={building} value={building}>
                          {building}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <small className="mt-2 block">
                  동은 게시물에서 닉네임 옆에 표시됩니다. 거주 인증을 의미하지
                  않습니다.
                </small>
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    className="btn btn-secondary"
                    type="button"
                    onClick={() => setEditing(false)}
                  >
                    취소
                  </button>
                  <button className="btn" disabled={busy}>
                    저장
                  </button>
                </div>
              </form>
            )}
            <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
              <small>
                {data.mode === "demo"
                  ? "예시 프로필 · 새로고침하면 초기화됩니다."
                  : "카카오 계정으로 로그인됨"}
              </small>
            </div>
          </>
        ) : (
          <>
            <h2>이웃과 소식을 나눠보세요.</h2>
            <p className="mt-2 text-muted">
              카카오 이름과 사진은 공개하지 않아요.
            </p>
            <small className="mt-1 block">
              처음 로그인하면 가입됩니다. 닉네임과 동은 로그인 후 설정해주세요.
            </small>
            {data.kakaoReady ? (
              <a
                className="btn mt-3 w-full bg-[#fee500] text-ink"
                href="/api/auth/kakao"
              >
                카카오로 로그인
              </a>
            ) : (
              <p className="mt-3 rounded-sm bg-soft p-3">
                카카오 로그인 연결 준비 중입니다.
              </p>
            )}
          </>
        )}
      </div>
      {user && (
        <>
          <nav className="tabs mt-4" aria-label="내 활동">
            {tabs.map(([key, label]) => (
              <button
                key={key}
                className="tab"
                aria-pressed={key === tab}
                onClick={() => setTab(key)}
              >
                {label}
                {key === "received" &&
                  data.notifications.some((n) => !n.readAt) && (
                    <span
                      className="size-1.5 rounded-full bg-brand"
                      aria-label="새 댓글 있음"
                    />
                  )}
              </button>
            ))}
          </nav>
          {tab === "received" && data.notifications.some((n) => !n.readAt) && (
            <div className="flex justify-end">
              <button
                className="icon-btn text-brand"
                disabled={busy}
                onClick={() => void act("read").catch((e) => notify(e.message))}
              >
                모두 읽음
              </button>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {loading && tab !== "received" && !rows.length ? (
            <LoadingMask />
          ) : tab === "received" ? (
            <>
              {data.notifications.map((n) => (
                <PostLink
                  postId={n.postId}
                  className="row"
                  key={n.id}
                  onClick={() =>
                    void act("read", n.id).catch((e) => notify(e.message))
                  }
                >
                  <b>
                    {!n.readAt && <span className="mr-1 text-brand">•</span>}
                    {n.author} · {n.title}
                  </b>
                  <p className="my-1">{n.body}</p>
                  <small>{!n.readAt ? "새 댓글 · " : ""}댓글과 원문 보기</small>
                </PostLink>
              ))}
              {!data.notifications.length && (
                <div className="empty">
                  내 글에 댓글이 달리면 여기에서 확인할 수 있어요.
                </div>
              )}
            </>
          ) : (
            <>
              {rows.map((p) =>
                tab === "comments" ? (
                  p.comments
                    .filter((c) => c.authorId === user.id)
                    .map((c) => (
                      <PostLink className="row" key={c.id} postId={p.id}>
                        <b>{p.title}</b>
                        <p className="my-1 line-clamp-2">{c.body}</p>
                        <small>댓글과 원문 보기</small>
                      </PostLink>
                    ))
                ) : (
                  <PostLink className="row" key={p.id} postId={p.id}>
                    <div className="flex items-center justify-between gap-2">
                      <b>
                        {p.adminDeleted && (
                          <span className="text-red-700">
                            관리자가 삭제처리 ·{" "}
                          </span>
                        )}
                        {p.title}
                      </b>
                      {p.hidden && !p.adminDeleted && (
                        <small className="shrink-0">숨김</small>
                      )}
                    </div>
                    <p className="my-1 line-clamp-2">{p.body}</p>
                    <small>
                      {categories[p.category]} · 댓글 {p.commentCount}
                    </small>
                  </PostLink>
                ),
              )}
              {!rows.length && (
                <div className="empty">
                  <p>
                    아직{" "}
                    {tab === "posts"
                      ? "작성한 글이"
                      : tab === "comments"
                        ? "작성한 댓글이"
                        : "좋아요한 글이"}{" "}
                    없어요.
                  </p>
                  <Link
                    href={tab === "posts" ? "/report" : "/feed"}
                    className="icon-btn mt-2 text-brand"
                  >
                    {tab === "posts" ? "소식 작성하기" : "생활 피드 둘러보기"}
                  </Link>
                </div>
              )}
              {next && (
                <button
                  className="btn btn-secondary mt-3 w-full"
                  disabled={loading}
                  onClick={() => void loadMore()}
                >
                  더 불러오기
                </button>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
