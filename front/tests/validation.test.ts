import { test } from "node:test";
import assert from "node:assert/strict";
import { postSchema, profileSchema } from "../src/lib/validation";
test("life posts share notice validation and normalize visit details away", () => {
  const base = {
    title: "생활 소식",
    body: "주민 행사 안내입니다.",
    category: "LIFE",
    mapX: 25,
    mapY: 60,
    weekdays: [0],
    noticeStartDate: "2026-11-27",
  };
  assert(!postSchema.safeParse(base).success);
  assert(!postSchema.safeParse({ ...base, noticeEndDate: "2026-11-26" }).success);
  const life = postSchema.parse({ ...base, noticeEndDate: "2026-12-27" });
  assert.equal(life.noticeKind, "ROUTINE");
  assert.equal(life.mapX, null);
  assert.deepEqual(life.weekdays, []);
});
test("notices require a valid announcement period and discard map and visit fields", () => {
  const base = {
    title: "notice",
    body: "notice",
    category: "NOTICE",
    mapX: 25,
    mapY: 60,
    latitude: 37.6,
    longitude: 126.8,
    scheduleType: "ONCE",
    weekdays: [1],
    seasons: ["WINTER"],
    arrivalTime: "09:00",
  };
  assert(!postSchema.safeParse(base).success);
  assert(
    !postSchema.safeParse({
      ...base,
      noticeStartDate: "2026-02-30",
      noticeEndDate: "2026-03-01",
    }).success,
  );
  assert(
    !postSchema.safeParse({
      ...base,
      noticeStartDate: "2026-10-11",
      noticeEndDate: "2026-10-10",
    }).success,
  );
  const notice = postSchema.parse({
    ...base,
    noticeStartDate: "2026-10-10",
    noticeEndDate: "2026-10-10",
  });
  assert.equal(notice.noticeStartDate, "2026-10-10");
  assert.equal(notice.mapX, null);
  assert.equal(notice.latitude, null);
  assert.equal(notice.arrivalTime, null);
  assert.deepEqual(notice.weekdays, []);
  const food = postSchema.parse({
    ...base,
    category: "FOOD",
    scheduleType: "WEEKLY",
    noticeStartDate: "2026-10-10",
    noticeEndDate: "2026-10-11",
  });
  assert.equal(food.noticeStartDate, null);
  assert.equal(food.noticeEndDate, null);
});
test("post photos accept six owned-upload paths and reject duplicates or unsafe paths", () => {
  const base = {
    title: "test",
    body: "test",
    category: "FOOD",
    mapX: null,
    mapY: null,
  };
  const urls = Array.from({ length: 7 }, (_, i) => `/api/uploads/${i}.webp`);
  assert(
    postSchema.safeParse({ ...base, imageUrls: urls.slice(0, 6) }).success,
  );
  assert(!postSchema.safeParse({ ...base, imageUrls: urls }).success);
  assert(
    !postSchema.safeParse({ ...base, imageUrls: [urls[0], urls[0]] }).success,
  );
  assert(
    !postSchema.safeParse({
      ...base,
      imageUrls: ["https://example.com/a.webp"],
    }).success,
  );
  const empty = postSchema.parse({ ...base, imageUrls: [] });
  assert.equal(empty.arrivalTime, null);
  assert.equal(empty.departureTime, null);
});
test("building is optional and limited to the apartment's 17 buildings", () => {
  for (let i = 2001; i <= 2017; i++)
    assert(
      profileSchema.safeParse({ nickname: "이웃", building: `${i}동` }).success,
    );
  assert(profileSchema.safeParse({ nickname: "이웃", building: null }).success);
  for (const building of ["2000동", "2018동", "103동", "임의 입력"])
    assert(!profileSchema.safeParse({ nickname: "이웃", building }).success);
});
test("title limits and unsafe image URLs are rejected", () => {
  const valid = {
    title: "붕어빵",
    body: "정문에서 판매해요",
    category: "FOOD",
    place: "정문",
    mapX: 25,
    mapY: 60,
    imageUrl: null,
    endDate: null,
    endTime: null,
  };
  assert(postSchema.safeParse(valid).success);
  assert(!postSchema.safeParse({ ...valid, title: "가".repeat(16) }).success);
  assert(
    !postSchema.safeParse({ ...valid, imageUrl: "https://evil.example/photo" })
      .success,
  );
  assert(!postSchema.safeParse({ ...valid, mapY: null }).success);
  assert(
    postSchema.safeParse({ ...valid, latitude: 37.6, longitude: 126.8 })
      .success,
  );
  assert(!postSchema.safeParse({ ...valid, latitude: 37.6 }).success);
  assert(
    !postSchema.safeParse({ ...valid, latitude: 91, longitude: 126.8 }).success,
  );
});
test("optional recurring schedule validates values and supports overnight visits", () => {
  const base = {
    title: "test",
    body: "test",
    category: "FOOD",
    mapX: null,
    mapY: null,
    imageUrl: null,
  };
  const empty = postSchema.parse(base);
  assert.deepEqual(empty.weekdays, []);
  assert.equal(empty.arrivalTime, null);
  assert(
    postSchema.safeParse({
      ...base,
      weekdays: [0, 6],
      seasons: ["WINTER"],
      arrivalTime: "22:00",
      departureTime: "01:00",
    }).success,
  );
  for (const patch of [
    { weekdays: [7] },
    { weekdays: [1.5] },
    { seasons: ["bad"] },
    { arrivalTime: "24:00" },
    { departureTime: "12:60" },
  ])
    assert(!postSchema.safeParse({ ...base, ...patch }).success);
  assert.deepEqual(
    postSchema.parse({ ...base, weekdays: [1, 1] }).weekdays,
    [1],
  );
  assert(!("place" in postSchema.parse({ ...base, place: "old" })));
});
test("weekly and one-time schedules keep only their own fields", () => {
  const base = {
    title: "test",
    body: "test",
    category: "FOOD",
    mapX: null,
    mapY: null,
    imageUrl: null,
  };
  assert.equal(postSchema.parse(base).scheduleType, "WEEKLY");
  assert.equal(
    postSchema.parse({ ...base, startDate: "2026-10-10" }).startDate,
    null,
  );
  assert(!postSchema.safeParse({ ...base, scheduleType: "ONCE" }).success);
  assert(
    !postSchema.safeParse({
      ...base,
      scheduleType: "ONCE",
      startDate: "2026-02-30",
    }).success,
  );
  assert(
    !postSchema.safeParse({
      ...base,
      scheduleType: "ONCE",
      startDate: "2026-10-10",
      finishDate: "2026-10-09",
    }).success,
  );
  const once = postSchema.parse({
    ...base,
    scheduleType: "ONCE",
    startDate: "2026-10-10",
    finishDate: "2026-10-10",
    weekdays: [1],
    seasons: ["WINTER"],
  });
  assert.deepEqual(once.weekdays, []);
  assert.deepEqual(once.seasons, []);
  assert.equal(once.finishDate, "2026-10-10");
});

test("food weekly posts retain only selected weekday locations", () => {
  const base = {
    title: "test",
    body: "test",
    category: "FOOD",
    mapX: null,
    mapY: null,
    imageUrl: null,
  };
  const parsed = postSchema.parse({
    ...base,
    weekdays: [1],
    weekdayLocations: {
      "1": { mapX: 20, mapY: 30, latitude: null, longitude: null },
      "2": { mapX: 40, mapY: 50, latitude: null, longitude: null },
    },
  });
  assert.deepEqual(parsed.weekdayLocations, {
    "1": { mapX: 20, mapY: 30, latitude: null, longitude: null },
  });
  assert(
    !postSchema.safeParse({
      ...base,
      weekdayLocations: {
        "7": { mapX: 20, mapY: 30, latitude: null, longitude: null },
      },
    }).success,
  );
});

test("notice kinds enforce one calendar month and preserve explicit routine choice", () => {
  const base = {
    title: "공고",
    body: "내용",
    category: "NOTICE",
    mapX: null,
    mapY: null,
    noticeStartDate: "2026-10-21",
    noticeEndDate: "2026-11-20",
    noticeKind: "SHORT",
  };
  assert.equal(postSchema.parse(base).noticeKind, "SHORT");
  assert.equal(
    postSchema.parse({ ...base, noticeEndDate: "2026-11-21" }).noticeKind,
    "ROUTINE",
  );
  assert.equal(
    postSchema.parse({ ...base, noticeKind: "ROUTINE" }).noticeKind,
    "ROUTINE",
  );
  assert.equal(
    postSchema.parse({
      ...base,
      noticeStartDate: "2026-01-31",
      noticeEndDate: "2026-02-28",
    }).noticeKind,
    "ROUTINE",
  );
  assert.equal(
    postSchema.parse({ ...base, category: "FOOD" }).noticeKind,
    null,
  );
  assert(!postSchema.safeParse({ ...base, noticeKind: "WRONG" }).success);
});
