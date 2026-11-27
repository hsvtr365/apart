/// <reference types="kakao.maps.d.ts" />
"use client";
import Script from "next/script";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { categories, isPublicationCategory, type Post } from "@/lib/types";
import { LoadingMask } from "./loading-mask";
import { Icon } from "./icons";
import { Minus, Plus } from "lucide-react";

export type MapPoint = { latitude: number; longitude: number };

export function MapMarkerButton({
  post,
  selected,
  preview,
  onSelect,
  onPreview,
  className = "",
  onFocus,
  style,
}: Pick<ComponentProps<"button">, "className" | "onFocus" | "style"> & {
  post: Post;
  selected: boolean;
  preview: boolean;
  onSelect: (id: string, button: HTMLButtonElement) => void;
  onPreview?: (open: boolean) => void;
}) {
  const [position, setPosition] = useState<{
    align: "start" | "center" | "end";
    below: boolean;
  } | null>(null);
  const visible = Boolean(preview && !selected && position);
  useEffect(() => {
    if (!visible) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPosition(null);
        onPreview?.(false);
      }
    }
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [visible, onPreview]);
  return (
    <button
      type="button"
      className={`map-marker map-marker-button category-${post.category.toLowerCase()} ${className}`}
      aria-label={`${categories[post.category]} · ${post.title} 위치 정보`}
      aria-expanded={selected}
      style={style}
      onFocus={onFocus}
      onPointerEnter={(event) => {
        if (!preview || selected || event.pointerType !== "mouse" || event.buttons) return;
        const marker = event.currentTarget.getBoundingClientRect();
        const map = event.currentTarget.closest(".map-surface")?.getBoundingClientRect();
        if (!map) return;
        const center = (marker.left + marker.right) / 2;
        const align = center - map.left < 104
          ? "start"
          : map.right - center < 104 ? "end" : "center";
        setPosition({ align, below: marker.top - map.top < 72 });
        onPreview?.(true);
      }}
      onPointerLeave={() => {
        setPosition(null);
        onPreview?.(false);
      }}
      onClick={(event) => {
        setPosition(null);
        onPreview?.(false);
        onSelect(post.id, event.currentTarget);
      }}
    >
      <Icon name="pin" width="36" height="36" />
      {visible && position && (
        <span
          className="map-marker-preview"
          data-align={position.align}
          data-below={position.below}
          aria-hidden="true"
        >
          <small>{categories[post.category]}</small>
          {post.title}
        </span>
      )}
    </button>
  );
}

function Pin({
  map,
  post,
  selected,
  preview,
  onSelect,
}: {
  map: kakao.maps.Map;
  post: Post;
  selected: boolean;
  preview: boolean;
  onSelect: (id: string, button: HTMLButtonElement) => void;
}) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const overlayRef = useRef<kakao.maps.CustomOverlay | null>(null);
  useEffect(() => {
    const content = document.createElement("div");
    const overlay = new kakao.maps.CustomOverlay({
      map,
      content,
      clickable: true,
      position: new kakao.maps.LatLng(post.latitude!, post.longitude!),
      xAnchor: 0,
      yAnchor: 0,
    });
    overlayRef.current = overlay;
    setNode(content);
    return () => {
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map, post.latitude, post.longitude]);
  useEffect(() => {
    overlayRef.current?.setZIndex(selected ? 10 : 1);
  }, [node, selected]);
  return node && createPortal(
    <MapMarkerButton
      post={post}
      selected={selected}
      preview={preview}
      onSelect={onSelect}
      onPreview={(open) => overlayRef.current?.setZIndex(selected ? 10 : open ? 11 : 1)}
      onFocus={(event) => {
        if (!event.currentTarget.matches(":focus-visible")) return;
        const point = overlayRef.current?.getPosition();
        if (point && !map.getBounds().contain(point)) map.setCenter(point);
      }}
    />,
    node,
  );
}

export function KakaoMap({
  posts = [],
  selected,
  preview = false,
  onSelect,
  onDismiss,
  point,
  onPick,
}: {
  posts?: Post[];
  selected?: string;
  preview?: boolean;
  onSelect?: (id: string, button: HTMLButtonElement) => void;
  onDismiss?: () => void;
  point?: MapPoint | null;
  onPick?: (point: MapPoint) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const [ready, setReady] = useState(false);
  const [map, setMap] = useState<kakao.maps.Map | null>(null);
  const [level, setLevel] = useState(3);
  const [error, setError] = useState("");
  const key = process.env.NEXT_PUBLIC_KAKAO_MAP_KEY;
  useEffect(() => {
    if (!ready || !container.current) return;
    let active = true;
    let observer: ResizeObserver | undefined;
    new kakao.maps.services.Geocoder().addressSearch(
      "경기 고양시 덕양구 충장로152번길 39",
      (rows, status) => {
        if (!active || !container.current) return;
        if (status !== kakao.maps.services.Status.OK || !rows[0]) {
          setError("단지 위치를 불러오지 못했어요. 잠시 후 다시 시도해주세요.");
          return;
        }
        const center = new kakao.maps.LatLng(
          Number(rows[0].y),
          Number(rows[0].x),
        );
        const instance = new kakao.maps.Map(container.current, {
          center,
          level: 3,
        });
        kakao.maps.event.addListener(
          instance,
          "click",
          (e: { latLng: kakao.maps.LatLng }) => {
            dismiss.current?.();
            pick.current?.({
              latitude: e.latLng.getLat(),
              longitude: e.latLng.getLng(),
            });
          },
        );
        observer = new ResizeObserver(() => {
          const c = instance.getCenter();
          instance.relayout();
          instance.setCenter(c);
        });
        observer.observe(container.current);
        setMap(instance);
      },
    );
    return () => {
      active = false;
      observer?.disconnect();
    };
  }, [ready]);
  useEffect(() => {
    if (!map) return;
    const update = () => setLevel(map.getLevel());
    update();
    kakao.maps.event.addListener(map, "zoom_changed", update);
    return () => kakao.maps.event.removeListener(map, "zoom_changed", update);
  }, [map]);
  useEffect(() => {
    if (!map || !point) return;
    const marker = new kakao.maps.Marker({
      map,
      position: new kakao.maps.LatLng(point.latitude, point.longitude),
    });
    map.panTo(marker.getPosition());
    return () => marker.setMap(null);
  }, [map, point]);
  const location = posts.find((p) => p.id === selected);
  const latitude = location?.latitude;
  const longitude = location?.longitude;
  useEffect(() => {
    if (map && latitude != null && longitude != null)
      map.panTo(new kakao.maps.LatLng(latitude, longitude));
  }, [map, selected, latitude, longitude]);
  return (
    <>
      {key && (
        <Script
          id="kakao-map-sdk"
          src={
            "https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&libraries=services&appkey=" +
            key
          }
          onReady={() => kakao.maps.load(() => setReady(true))}
          onError={() =>
            setError("지도를 불러오지 못했어요. 연결 상태를 확인해주세요.")
          }
        />
      )}
      <div
        ref={container}
        className="absolute inset-0"
        aria-label="햇빛마을20단지 카카오 지도"
      />
      {(!key || error) && (
        <p
          role="alert"
          className="absolute left-3 right-3 top-20 z-10 bg-white p-3"
        >
          {error || "지도 키가 설정되지 않았어요."}
        </p>
      )}
      {key && !map && !error && (
        <LoadingMask overlay />
      )}
      {map && onSelect &&
        posts
          .filter(
            (p) =>
              !isPublicationCategory(p.category) &&
              p.latitude != null &&
              p.longitude != null,
          )
          .map((p) => (
            <Pin
              key={p.id}
              map={map}
              post={p}
              selected={p.id === selected}
              preview={preview}
              onSelect={onSelect}
            />
          ))}
      {map && (
        <div className="map-zoom" aria-label="지도 크기 조절" onPointerDown={event => event.stopPropagation()}>
          <button type="button" aria-label="지도 확대" disabled={level <= 1} onClick={() => map.setLevel(level - 1)}><Plus aria-hidden="true" /></button>
          <input type="range" aria-label="지도 확대 수준" min={1} max={14} value={15 - level} onChange={event => map.setLevel(15 - Number(event.target.value))} />
          <button type="button" aria-label="지도 축소" disabled={level >= 14} onClick={() => map.setLevel(level + 1)}><Minus aria-hidden="true" /></button>
        </div>
      )}
    </>
  );
}
