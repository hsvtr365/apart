import { expect, test } from "@playwright/test";

test("home details restore the same card and scroll position", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 568 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "자동 넘김 멈춤" })).toBeVisible();
  const card = page.locator(".news-card-notice").first();
  const scroll = page.locator(".content-scroll");
  await scroll.evaluate((element) => element.scrollTo(0, 64));
  await card.scrollIntoViewIfNeeded();
  await card.focus();
  const initialScroll = await scroll.evaluate((element) => element.scrollTop);

  await card.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/$/);
  await expect(card).toBeFocused();
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBe(initialScroll);

  await card.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card).toBeFocused();
});

test("closing a food post keeps the food feed selected", async ({ page }) => {
  await page.goto("/feed/food");
  const feed = page.getByRole("navigation", { name: "피드 분류" });
  const card = page.locator(".feed-card-content").first();
  // A completed refresh confirms that the first click will be handled by the client router.
  await page.getByRole("button", { name: "소식 새로고침", exact: true }).click();
  await expect(page.getByText("소식을 새로고침했어요.")).toBeVisible();
  await card.focus();
  await card.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const chat = dialog.getByRole("link", { name: "단톡방", exact: true });
  await expect(chat).toBeVisible();
  await expect(chat).toHaveAttribute("href", "https://open.kakao.com/o/gG05eXOi");
  await expect(chat).toHaveText("");
  await page.getByRole("button", { name: "상세 닫기" }).click();
  await expect(page).toHaveURL(/\/feed\/food$/);
  await expect(feed.getByRole("link", { name: "먹거리" })).toHaveAttribute("aria-current", "page");
  await expect(card).toBeFocused();
});

test("home carousel stays paused and refresh sits outside the cards", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const news = page.getByRole("region", { name: "단지 소식" });
  await expect(news.getByRole("link", { name: /붕어빵 트럭/ })).toHaveCount(1);
  await expect(news.getByRole("link", { name: /수도관 공사/ })).toHaveCount(1);
  const play = news.getByRole("button", { name: "자동 넘김 재생" });
  const pause = news.getByRole("button", { name: "자동 넘김 멈춤" });
  await expect(play).toBeVisible();
  await page.getByRole("button", { name: "소식 새로고침", exact: true }).click();
  await expect(page.getByText("소식을 새로고침했어요.")).toBeVisible();
  await play.click();
  await pause.click();
  const roller = news.locator(".news-roller");
  await roller.dispatchEvent("pointerdown", { pointerType: "touch" });
  await roller.dispatchEvent("touchend");
  await expect(play).toBeVisible();
  await news.getByRole("button", { name: "다음 소식" }).click();
  await expect(news.locator(".carousel-count")).toHaveText("2 / 4");
});

test("carousel advances automatically until stopped", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "자동 넘김 멈춤" })).toBeVisible();
  const roller = page.locator(".news-roller");
  await expect.poll(() => roller.evaluate((element) => element.scrollLeft), {
    timeout: 8000,
  }).toBeGreaterThan(0);
});

test("map filters survive reload and the place list works with a keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/map");
  await page.getByRole("button", { name: "모두", exact: true }).click();
  await page.getByRole("button", { name: "요일장", exact: true }).click();
  await expect(page).toHaveURL(/period=all&category=food/);
  await page.reload();
  await expect(page.getByRole("button", { name: "모두", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "요일장", exact: true })).toHaveAttribute("aria-pressed", "false");
  const list = page.getByRole("list", { name: "지도에 표시한 장소" });
  const open = page.getByRole("button", { name: "목록 보기" });
  await open.click();
  const place = list.getByRole("button", { name: /붕어빵/ });
  await expect(list.getByRole("button")).toHaveCount(1);
  await place.press("Enter");
  const panel = page.getByRole("region", { name: "정문 앞 붕어빵 트럭 위치 정보" });
  await expect(panel.getByRole("link")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(open).toBeFocused();
});
