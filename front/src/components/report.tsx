"use client";
import { useState, useRef, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useVillage, request } from "./store";
import {
  categories,
  type Post,
  type PostInput,
  type WeekdayLocation,
} from "@/lib/types";
import { type MapPoint } from "./kakao-map";
import { LifeReportFields } from "./report-life-fields";
import { NoticeReportFields } from "./report-notice-fields";
import {
  ArrowLeft,
  Building2,
  Check,
  ImagePlus,
  Utensils,
  Store,
  X,
} from "lucide-react";
export function Report({
  post,
  onDone,
  onCancel,
  onDelete,
}: {
  post?: Post;
  onDone?: () => void;
  onCancel?: () => void;
  onDelete?: () => void;
}) {
  const { data, create, act, notify, busy } = useVillage();
  const router = useRouter();
  const params = useSearchParams();
  const [title, setTitle] = useState(post?.title ?? ""),
    [text, setText] = useState(post?.body ?? ""),
    [images, setImages] = useState<string[]>(
      post?.imageUrls ?? (post?.imageUrl ? [post.imageUrl] : []),
    ),
    [uploading, setUploading] = useState(false),
    [point, setPoint] = useState<[number, number]>([
      post?.mapX ?? 25,
      post?.mapY ?? 60,
    ]),
    [geo, setGeo] = useState<MapPoint | null>(
      post?.latitude != null && post.longitude != null
        ? { latitude: post.latitude, longitude: post.longitude }
        : null,
    ),
    [error, setError] = useState("");
  const [weekdays, setWeekdays] = useState(post?.weekdays ?? []);
  const [weekdayLocations, setWeekdayLocations] = useState<
    Record<string, WeekdayLocation>
  >(post?.weekdayLocations ?? {});
  const [category, setCategory] = useState<PostInput["category"]>(
    post?.category ?? "FOOD",
  );
  const file = useRef<HTMLInputElement>(null);
  const [hidden, setHidden] = useState(post?.hidden ?? false);
  async function upload(files: File[]) {
    if (images.length + files.length > 6) {
      setError("사진은 최대 6장까지 첨부할 수 있어요.");
      return;
    }
    if (
      files.some(
        (f) => !f.type.startsWith("image/") || f.size > 8 * 1024 * 1024,
      )
    ) {
      setError("8MB 이하의 사진을 선택해주세요.");
      return;
    }
    setUploading(true);
    setError("");
    try {
      for (const f of files) {
        if (data?.mode === "demo") {
          const url = await new Promise<string>((res, rej) => {
            const reader = new FileReader();
            reader.onload = () => res(String(reader.result));
            reader.onerror = rej;
            reader.readAsDataURL(f);
          });
          setImages((current) => [...current, url]);
        } else {
          const form = new FormData();
          form.set("file", f);
          const result = await request<{ url: string }>("/api/uploads", {
            method: "POST",
            body: form,
          });
          setImages((current) => [...current, result.url]);
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
      if (file.current) file.current.value = "";
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const fields = new FormData(e.currentTarget);
    try {
      const input: PostInput = {
        title: title.trim(),
        hidden,
        body: text.trim(),
        category: fields.get("category") as PostInput["category"],
        mapX: category !== "NOTICE" && data?.mode === "demo" ? point[0] : null,
        mapY: category !== "NOTICE" && data?.mode === "demo" ? point[1] : null,
        latitude: category === "NOTICE" ? null : (geo?.latitude ?? null),
        longitude: category === "NOTICE" ? null : (geo?.longitude ?? null),
        imageUrl: images[0] ?? null,
        imageUrls: images,
        scheduleType: (fields.get("scheduleType") ||
          "WEEKLY") as PostInput["scheduleType"],
        noticeStartDate: String(fields.get("noticeStartDate") || "") || null,
        noticeEndDate: String(fields.get("noticeEndDate") || "") || null,
        noticeKind:
          category === "NOTICE"
            ? (fields.get("noticeKind") as "SHORT" | "ROUTINE")
            : null,
        startDate: String(fields.get("startDate") || "") || null,
        finishDate: String(fields.get("finishDate") || "") || null,
        weekdays,
        weekdayLocations,
        seasons: fields.getAll("seasons").map(String),
        arrivalTime: String(fields.get("arrivalTime") || "") || null,
        departureTime: String(fields.get("departureTime") || "") || null,
      };
      if (!input.title || !input.body)
        throw new Error("제목과 내용을 입력해주세요.");
      if (post) {
        await act("edit-post", post.id, input);
        notify("소식을 수정했어요.");
        onDone?.();
        return;
      }
      await create(input);
      notify("소식을 올렸어요.");
      router.push("/feed/" + input.category.toLowerCase());
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <header className="report-header">
        <div className="report-header-title">
          {onCancel && (
            <button
              type="button"
              className="icon-btn"
              aria-label="수정 취소하고 상세로 돌아가기"
              disabled={busy || uploading}
              onClick={onCancel}
            >
              <ArrowLeft size={20} />
            </button>
          )}
          <h1>{post ? "게시물 수정" : "제보하기"}</h1>
        </div>
        <div className="report-header-actions">
          {onDelete && (
            <button
              type="button"
              className="icon-btn report-delete"
              disabled={busy || uploading}
              onClick={onDelete}
            >
              삭제
            </button>
          )}
          {data?.user && (
            <button
              className="btn report-submit"
              type="submit"
              form="report-form"
              disabled={busy || uploading}
            >
              {busy ? "저장 중…" : post ? "저장" : "소식 올리기"}
            </button>
          )}
        </div>
      </header>
      {params.get("login") === "failed" && !data?.user && (
        <p role="alert" className="mb-3 text-red-700">
          로그인을 완료하지 못했어요. 다시 시도해주세요.
        </p>
      )}
      {!data?.user ? (
        <div className="empty">
          <p>로그인하고 이웃에게 소식을 전해주세요.</p>
          <p className="mt-1 text-muted">
            처음 로그인하면 자동으로 가입됩니다.
          </p>
          {data?.kakaoReady ? (
            <a
              href="/api/auth/kakao?next=%2Freport"
              className="btn mt-3 bg-[#fee500] text-ink"
            >
              카카오로 로그인하고 제보하기
            </a>
          ) : (
            <p className="mt-3 text-muted">카카오 로그인 연결 준비 중입니다.</p>
          )}
        </div>
      ) : (
        <form id="report-form" onSubmit={submit}>
          <fieldset className="mt-0">
            <legend className="field">카테고리</legend>
            <div className="choice-row">
              {Object.entries(categories).map(([value, label]) => {
                const CategoryIcon =
                  value === "FOOD"
                    ? Utensils
                    : value === "NOTICE"
                      ? Building2
                      : Store;
                return (
                  <label className="choice-chip" key={value}>
                    <input
                      type="radio"
                      name="category"
                      value={value}
                      checked={category === value}
                      onChange={() =>
                        setCategory(value as PostInput["category"])
                      }
                    />
                    <span>
                      <span className="category-state">
                        <CategoryIcon
                          className="category-icon"
                          size={20}
                          strokeWidth={1.8}
                          aria-hidden="true"
                        />
                        <Check
                          className="category-check"
                          size={20}
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      </span>
                      {label}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <label className="field" htmlFor="report-title">
            제목 <small>{title.length}/15</small>
          </label>
          <input
            id="report-title"
            maxLength={15}
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="예: 붕어빵 트럭"
          />
          <label className="field" htmlFor="report-body">
            내용 <small>{text.length}/500</small>
          </label>
          <textarea
            id="report-body"
            rows={4}
            maxLength={500}
            required
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="어디서 무슨 일이 있었나요?"
          />
          <div className="report-photos">
            <label className="field" htmlFor="report-images">
              사진 · 선택 <small>{images.length}/6 · 장당 8MB 이하</small>
            </label>
            <input
              id="report-images"
              ref={file}
              type="file"
              hidden
              accept="image/*"
              multiple
              disabled={uploading || images.length === 6}
              onChange={(e) => {
                const selected = Array.from(e.target.files ?? []);
                e.currentTarget.value = "";
                if (selected.length) void upload(selected);
              }}
            />
            <button
              type="button"
              className="report-photo-select"
              disabled={uploading || images.length === 6}
              onClick={() => file.current?.click()}
            >
              <ImagePlus size={22} strokeWidth={1.8} aria-hidden="true" />
              {uploading
                ? "업로드 중…"
                : images.length === 6
                  ? "사진 6장 첨부 완료"
                  : "사진 선택"}
            </button>
            {uploading && <small role="status">사진 업로드 중…</small>}
            <div className="report-photo-grid">
              {images.map((url, index) => (
                <div className="report-photo" key={url}>
                  <img src={url} alt={`첨부 사진 ${index + 1}`} />
                  <button
                    type="button"
                    disabled={uploading}
                    aria-label={`사진 ${index + 1} 삭제`}
                    onClick={() =>
                      setImages((current) =>
                        current.filter((_, i) => i !== index),
                      )
                    }
                  >
                    <X size={20} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
          <fieldset
            hidden={category !== "NOTICE"}
            disabled={category !== "NOTICE"}
          >
            <NoticeReportFields post={post} />
          </fieldset>
          <fieldset
            hidden={category === "NOTICE"}
            disabled={category === "NOTICE"}
          >
            <LifeReportFields
              post={post}
              demo={data?.mode === "demo"}
              point={point}
              onPointChange={setPoint}
              geo={geo}
              onGeoChange={setGeo}
              category={category}
              weekdays={weekdays}
              onWeekdaysChange={setWeekdays}
              weekdayLocations={weekdayLocations}
              onWeekdayLocationsChange={setWeekdayLocations}
            />
          </fieldset>
          {post && (
            <div className="report-visibility">
              <span className="field">게시물 노출여부</span>
              <button
                type="button"
                className="visibility-switch"
                role="switch"
                aria-checked={!hidden}
                aria-label="게시물 노출"
                disabled={busy}
                onClick={() => setHidden(!hidden)}
              >
                <span className="visibility-track">
                  <span />
                </span>
                {hidden ? "숨김" : "노출"}
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="mt-3 text-red-700">
              {error}
            </p>
          )}
        </form>
      )}
    </>
  );
}
