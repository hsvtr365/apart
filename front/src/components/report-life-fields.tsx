"use client";
import { useState } from "react";
import { Square, SquareCheck } from "lucide-react";
import {
  weekdayLabels,
  seasonLabels,
  type Category,
  type Post,
  type WeekdayLocation,
} from "@/lib/types";
import { KakaoMap, type MapPoint } from "./kakao-map";
import { TimePicker } from "./time-picker";

export function LifeReportFields({
  post,
  demo,
  point,
  onPointChange,
  geo,
  onGeoChange,
  category,
  weekdays,
  onWeekdaysChange,
  weekdayLocations,
  onWeekdayLocationsChange,
}: {
  post?: Post;
  demo: boolean;
  point: [number, number];
  onPointChange: (point: [number, number]) => void;
  geo: MapPoint | null;
  onGeoChange: (point: MapPoint) => void;
  category: Category;
  weekdays: number[];
  onWeekdaysChange: (days: number[]) => void;
  weekdayLocations: Record<string, WeekdayLocation>;
  onWeekdayLocationsChange: (
    locations: Record<string, WeekdayLocation>,
  ) => void;
}) {
  const [scheduleType, setScheduleType] = useState<"WEEKLY" | "ONCE">(
    post?.scheduleType ?? "WEEKLY",
  );
  const [locationDay, setLocationDay] = useState<number | null>(
    post?.weekdays[0] ?? null,
  );
  const setWeekday = (day: number, checked: boolean) => {
    const next = checked
      ? [...weekdays, day].sort()
      : weekdays.filter((value) => value !== day);
    onWeekdaysChange(next);
    onWeekdayLocationsChange(
      Object.fromEntries(
        Object.entries(weekdayLocations).filter(([value]) =>
          next.includes(Number(value)),
        ),
      ),
    );
    if (!checked && locationDay === day) setLocationDay(next[0] ?? null);
    if (checked && locationDay === null) setLocationDay(day);
  };
  const selectedLocation =
    locationDay == null ? null : weekdayLocations[String(locationDay)];
  const demoPoint: [number, number] =
    selectedLocation?.mapX != null
      ? [selectedLocation.mapX, selectedLocation.mapY!]
      : point;
  const mapPoint =
    selectedLocation?.latitude != null
      ? {
          latitude: selectedLocation.latitude,
          longitude: selectedLocation.longitude!,
        }
      : geo;
  const selectPoint = (next: MapPoint) => {
    onGeoChange(next);
    if (locationDay != null)
      onWeekdayLocationsChange({
        ...weekdayLocations,
        [locationDay]: {
          mapX: demo ? point[0] : null,
          mapY: demo ? point[1] : null,
          latitude: next.latitude,
          longitude: next.longitude,
        },
      });
  };
  return (
    <>
      <fieldset className="mt-3">
        <legend className="field">방문 일정</legend>
        <div className="choice-row">
          {(
            [
              ["WEEKLY", "매주"],
              ["ONCE", "1회"],
            ] as const
          ).map(([value, label]) => (
            <label className="choice-chip" key={value}>
              <input
                type="radio"
                name="scheduleType"
                value={value}
                checked={scheduleType === value}
                onChange={() => setScheduleType(value)}
              />
              <span>
                {label}
                <Square
                  className="choice-square"
                  size={18}
                  aria-hidden="true"
                />
                <SquareCheck
                  className="choice-square-checked"
                  size={18}
                  aria-hidden="true"
                />
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset
        className="mt-3"
        hidden={scheduleType !== "WEEKLY"}
        disabled={scheduleType !== "WEEKLY"}
      >
        <legend className="field">오는 요일 · 선택</legend>
        <div className="choice-row">
          {weekdayLabels.map((label, day) => (
            <label key={day} className="choice-chip">
              <input
                type="checkbox"
                name="weekdays"
                value={day}
                checked={weekdays.includes(day)}
                onChange={(event) => setWeekday(day, event.target.checked)}
              />
              <span>
                {label}
                <Square
                  className="choice-square"
                  size={18}
                  aria-hidden="true"
                />
                <SquareCheck
                  className="choice-square-checked"
                  size={18}
                  aria-hidden="true"
                />
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {category === "FOOD" &&
        scheduleType === "WEEKLY" &&
        weekdays.length > 0 && (
          <fieldset className="mt-3">
            <legend className="field">요일별 위치</legend>
            <div className="choice-row">
              {weekdays.map((day) => (
                <button
                  key={day}
                  type="button"
                  className="weekday-location-button"
                  aria-pressed={locationDay === day}
                  onClick={() => setLocationDay(day)}
                >
                  {weekdayLabels[day]}요일 위치
                </button>
              ))}
            </div>
            <small className="mt-1 block text-muted">
              요일을 누른 뒤 지도에서 해당 요일의 위치를 선택해주세요.
            </small>
          </fieldset>
        )}
      {!demo && (
        <>
          <div className="location-picker mt-2">
            <KakaoMap point={mapPoint} onPick={selectPoint} />
          </div>
          <small className="mt-1 block">
            {mapPoint
              ? "지도 위치를 선택했어요."
              : "지도를 눌러 위치를 선택해주세요."}
          </small>
        </>
      )}
      {demo && (
        <div
          className="location-picker mt-2"
          tabIndex={0}
          role="button"
          aria-label="지도에서 위치 선택. 방향키로도 이동할 수 있습니다."
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const next: [number, number] = [
              ((e.clientX - box.left) / box.width) * 100,
              ((e.clientY - box.top) / box.height) * 100,
            ];
            onPointChange(next);
            if (locationDay != null)
              onWeekdayLocationsChange({
                ...weekdayLocations,
                [locationDay]: {
                  mapX: next[0],
                  mapY: next[1],
                  latitude: null,
                  longitude: null,
                },
              });
          }}
          onKeyDown={(e) => {
            const d: Record<string, [number, number]> = {
              ArrowLeft: [-3, 0],
              ArrowRight: [3, 0],
              ArrowUp: [0, -3],
              ArrowDown: [0, 3],
            };
            if (d[e.key]) {
              e.preventDefault();
              const next: [number, number] = [
                Math.max(0, Math.min(100, demoPoint[0] + d[e.key][0])),
                Math.max(0, Math.min(100, demoPoint[1] + d[e.key][1])),
              ];
              onPointChange(next);
              if (locationDay != null)
                onWeekdayLocationsChange({
                  ...weekdayLocations,
                  [locationDay]: {
                    mapX: next[0],
                    mapY: next[1],
                    latitude: null,
                    longitude: null,
                  },
                });
            }
          }}
        >
          <img src="/map.svg" alt="단지 배치 예시" />
          <span
            className="absolute -translate-x-1/2 -translate-y-1/2 rounded-sm bg-brand px-2 py-1 text-white"
            style={{ left: demoPoint[0] + "%", top: demoPoint[1] + "%" }}
          >
            선택
          </span>
        </div>
      )}
      <fieldset
        className="grid grid-cols-2 gap-3"
        hidden={scheduleType !== "ONCE"}
        disabled={scheduleType !== "ONCE"}
      >
        <label>
          <span className="field">열리는 날</span>
          <input
            type="date"
            name="startDate"
            required
            defaultValue={post?.startDate ?? ""}
          />
        </label>
        <label>
          <span className="field">가는 날 · 선택</span>
          <input
            type="date"
            name="finishDate"
            defaultValue={post?.finishDate ?? ""}
          />
        </label>
      </fieldset>
      <TimePicker
        arrival={post?.arrivalTime ?? null}
        departure={post?.departureTime ?? null}
      />
      <fieldset
        className="mt-3"
        hidden={scheduleType !== "WEEKLY"}
        disabled={scheduleType !== "WEEKLY"}
      >
        <legend className="field">오는 계절 · 선택</legend>
        <div className="choice-row">
          {Object.entries(seasonLabels).map(([value, label]) => (
            <label key={value} className="choice-chip">
              <input
                type="checkbox"
                name="seasons"
                value={value}
                defaultChecked={post?.seasons.includes(value)}
              />
              <span>
                {label}
                <Square
                  className="choice-square"
                  size={18}
                  aria-hidden="true"
                />
                <SquareCheck
                  className="choice-square-checked"
                  size={18}
                  aria-hidden="true"
                />
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <small className="mt-2 block text-muted">
        요일·시간·계절은 아는 정보만 선택해주세요. 요일을 비워두면 선택한 계절의
        모든 날짜에 표시됩니다.
      </small>
    </>
  );
}
