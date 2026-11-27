"use client";
import { thumbnailUrl } from "@/lib/images";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PostLink } from "./post-link";
export function PostImages({
  urls,
  alt,
  postId,
  onIndexChange,
}: {
  urls: string[];
  alt: string;
  postId?: string;
  onIndexChange?: (index: number) => void;
}) {
  const [index, setIndex] = useState(0);
  const current = Math.min(index, urls.length - 1);
  function change(next: number) {
    setIndex(next);
    onIndexChange?.(next);
  }
  const source = thumbnailUrl(urls[current])!;
  return (
    <div className="post-image-gallery">
      {postId ? (
        <PostLink
          postId={postId}
          aria-label={alt + " 사진으로 상세 보기"}
        >
          <img src={source} alt={alt} loading="lazy" decoding="async" />
        </PostLink>
      ) : (
        <img src={source} alt={alt} loading="lazy" decoding="async" />
      )}
      {urls.length > 1 && (
        <>
          <span className="photo-counter">
            {current + 1}/{urls.length}
          </span>
          <button
            type="button"
            className="photo-prev"
            aria-label="이전 사진"
            onClick={() => change((current + urls.length - 1) % urls.length)}
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="photo-next"
            aria-label="다음 사진"
            onClick={() => change((current + 1) % urls.length)}
          >
            <ChevronRight size={22} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
