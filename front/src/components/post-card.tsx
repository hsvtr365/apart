"use client";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { Icon } from "./icons";
import { ImageViewer } from "./image-viewer";
import { Presence } from "./presence";
import { PostActions } from "./post-actions";
import { PostLink } from "./post-link";
import { scheduleLabel } from "@/lib/schedule-label";
import { useVillage } from "./store";
import { visitScheduleStatus } from "@/lib/freshness";
import { thumbnailUrl } from "@/lib/images";
import { categories, clock, isPublicationCategory, type Post } from "@/lib/types";

export function PostCard({ post }: { post: Post }) {
  const { now, data } = useVillage();
  const photo = post.imageUrls?.[0] ?? post.imageUrl;
  const visit = visitScheduleStatus(post, new Date(now));
  const schedule = scheduleLabel(post, false);
  const publication = isPublicationCategory(post.category);
  return (
    <article className="post feed-card">
      <div
        className={`feed-card-main ${photo ? "feed-card-with-photo" : ""}`}
      >
        {photo && (
          <div className="feed-card-photo">
            <PostLink
              className="feed-card-thumbnail"
              postId={post.id}
              aria-label={post.title + " 사진으로 상세 보기"}
            >
              <img src={thumbnailUrl(photo)!} alt="" loading="lazy" decoding="async" />
            </PostLink>
            <div className="feed-photo-tools">
              {!publication &&
                (data?.mode === "demo"
                  ? post.mapX != null && post.mapY != null
                  : post.latitude != null && post.longitude != null) && (
                  <Link
                    href={"/map/" + post.id}
                    scroll={false}
                    className="icon-btn"
                    aria-label="지도에서 위치 보기"
                    title="지도에서 위치 보기"
                  >
                    <Icon name="pin" />
                  </Link>
                )}
              <ImageViewer src={photo} alt={post.title} buttonOnly />
            </div>
          </div>
        )}
        <div className="feed-card-info">
          <div className="feed-card-meta">
            {!publication && (
              <span
                className={`visit-status-tag ${visit === "오늘 방문 예정" ? "visit-today" : "visit-not-today"}`}
              >
                {visit}
              </span>
            )}
            <time dateTime={post.createdAt}>{clock(post.createdAt)}</time>
            <span
              className={`category-tag category-${post.category.toLowerCase()}`}
            >
              {categories[post.category]}
            </span>
          </div>
          <PostLink
            postId={post.id}
            className="feed-card-content"
            aria-label={post.title + " 상세 보기"}
          >
            <h3>{post.title}</h3>
          </PostLink>
          {schedule && (
            <p className="feed-card-schedule">
              <CalendarDays size={13} aria-hidden="true" />
              <span>{schedule}</span>
            </p>
          )}
          {post.category === "FOOD" && <Presence post={post} />}
        </div>
      </div>
      <PostActions post={post} />
    </article>
  );
}
