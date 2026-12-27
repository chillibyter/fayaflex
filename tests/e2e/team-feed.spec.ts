import { test, expect, type Page } from "playwright/test";
import type { TeamFeedItem, TeamFeedPage } from "../../shared/teamEvents";

const viewer = {
  id: "team-feed-viewer", username: "crew-viewer", firstName: "Alex",
  lastName: "Vale", townId: "fixture-town",
};
function post(id: string, occurredAt: string, content: string): TeamFeedItem {
  return {
    type: "post", id, occurredAt,
    post: {
      id, userId: "member-rhea", content, createdAt: occurredAt,
      user: { id: "member-rhea", username: "rhea", firstName: "Rhea", lastName: "Tate" },
      likeCount: 7, commentCount: 1, likedByMe: true,
    },
    reactions: { counts: { strong: 1, fire: 0, clap: 0 }, selection: null },
  };
}
function event(id: string, occurredAt: string, kind: "rank_change" | "join"): TeamFeedItem {
  return {
    type: "event", id, occurredAt, teamName: "Morning Crew",
    actorName: kind === "join" ? "Milo Keene" : null,
    event: {
      id, teamId: "crew-real", actorId: kind === "join" ? "member-milo" : null,
      kind, title: kind === "join" ? "New teammate joined" : "moved up 2 places",
      detail: kind === "join" ? "A new teammate in the challenge" : "Now fourth in the monthly challenge",
      occurredAt,
    },
    reactions: { counts: { strong: 2, fire: 0, clap: 1 }, selection: null },
  };
}

async function mockTeamFeed(page: Page) {
  const joined = event("join-1", "2026-10-14T10:00:00Z", "join");
  const state = {
    initial: [
      event("rank-1", "2026-10-14T12:00:00Z", "rank_change"),
      post("post-1", "2026-10-14T11:00:00Z", "Morning session complete."),
      joined,
    ],
    older: [joined, post("older-1", "2026-10-14T09:00:00Z", "Yesterday's walking update.")],
    cursor: { before: joined.occurredAt, beforeKey: "event:join-1" } as TeamFeedPage["nextCursor"],
    failInitial: false,
    failMore: false,
    failReaction: false,
    holdInitial: false,
    holdReaction: false,
    releaseInitial: undefined as (() => void) | undefined,
    releaseReactions: [] as Array<() => void>,
    requests: [] as Array<{ method: string; path: string; body: unknown }>,
    feedUrls: [] as URL[],
    legacyReads: 0,
  };
  await page.addInitScript(id => {
    localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
    localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
    // Keep test reactions out of real Umami telemetry.
    Object.defineProperty(window, "umami", { configurable: false, value: { track() {} } });
  }, viewer.id);
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: "application/json", body: JSON.stringify(body),
    });
    if (path === "/api/auth/user") return reply(viewer);
    if (path === "/api/activation/progress") return reply({
      hasMeaningfulActivity: true, healthConnected: true, teamJoined: true, activeTeammates: 2,
    });
    if (path === "/api/team-feed") {
      state.feedUrls.push(url);
      if (url.searchParams.has("before")) {
        return state.failMore
          ? reply({ message: "private pagination failure" }, 503)
          : reply({ items: state.older, nextCursor: null });
      }
      if (state.holdInitial) await new Promise<void>(resolve => { state.releaseInitial = resolve; });
      return state.failInitial
        ? reply({ message: "private feed failure" }, 503)
        : reply({ items: state.initial, nextCursor: state.cursor });
    }
    const reaction = path.match(/^\/api\/team-feed\/(post|event)\/([^/]+)\/reaction$/);
    if (reaction) {
      const body = request.postDataJSON();
      state.requests.push({ method: request.method(), path, body });
      if (state.holdReaction) await new Promise<void>(resolve => state.releaseReactions.push(resolve));
      if (state.failReaction) return reply({ message: "private reaction failure" }, 503);
      const item = [...state.initial, ...state.older].find(item => item.type === reaction[1] && item.id === decodeURIComponent(reaction[2]));
      if (!item) return reply({}, 404);
      const counts = { ...item.reactions.counts };
      if (item.reactions.selection) counts[item.reactions.selection] -= 1;
      if (body.reaction) counts[body.reaction as keyof typeof counts] += 1;
      const changed = item.reactions.selection !== body.reaction;
      item.reactions = { counts, selection: body.reaction };
      return reply({ ...item.reactions, changed });
    }
    if (path === "/api/feed") { state.legacyReads += 1; return reply([]); }
    if (path === "/api/feed/top-burner-today") return reply({ userId: null, calories: 0 });
    if (path.endsWith("/likers")) return reply([{ id: "earlier-member", username: "ellis", firstName: "Ellis", lastName: "Vale" }]);
    if (path.endsWith("/comments")) return reply([{
      id: "comment-1", postId: "post-1", userId: "member-milo",
      content: "Good effort, team.", createdAt: "2026-10-14T11:15:00Z",
      user: { id: "member-milo", username: "milo", firstName: "Milo", lastName: "Keene" },
    }]);
    if (path === "/api/app-notifications/unread-count") return reply({ count: 0 });
    if (path === "/api/garmin/status") return reply({ enabled: false });
    return reply([]);
  });
  return state;
}

test("mixed chronological timeline keeps real member/team destinations and existing post interactions", async ({ page }) => {
  const state = await mockTeamFeed(page);
  await page.goto("/feed");
  await expect(page.locator("[data-feed-key]")).toHaveCount(3);
  expect(await page.locator("[data-feed-key]").evaluateAll(nodes => nodes.map(node => node.getAttribute("data-feed-key"))))
    .toEqual(["event:rank-1", "post:post-1", "event:join-1"]);
  const rank = page.locator('[data-feed-key="event:rank-1"]');
  await expect(rank.getByRole("link", { name: "Morning Crew" })).toHaveAttribute("href", "/teams/crew-real");
  await expect(rank.getByRole("heading")).toContainText("Morning Crew moved up 2 places");
  const join = page.locator('[data-feed-key="event:join-1"]');
  await expect(join.getByRole("link", { name: "Milo Keene" })).toHaveAttribute("href", "/users/member-milo/profile");
  await expect(join.getByRole("heading")).toContainText("Milo Keene joined the team");
  const human = page.getByTestId("feed-card-post-1");
  await expect(human).toContainText("Morning session complete.");
  await expect(human.locator("[data-reaction]")).toHaveCount(1);
  await expect(human.getByText("Earlier likes")).toHaveCount(0);
  await human.getByRole("button", { name: "Comment, 1 comment" }).click();
  await expect(human.getByText("Earlier likes", { exact: true })).toBeVisible();
  await expect(human.getByRole("button", { name: "Earlier likes, 7" })).toBeVisible();
  await human.getByTestId("button-likers-post-1").click();
  await expect(page.getByTestId("liker-post-1-earlier-member")).toContainText("Ellis Vale");
  await page.keyboard.press("Escape");
  await expect(human).toContainText("Good effort, team.");
  await expect(human.getByTestId("input-comment-post-1")).toBeVisible();
  expect(state.legacyReads).toBe(0);
  expect(state.feedUrls[0].searchParams.get("limit")).toBe("12");
});

test("event and human reactions use the real PUT contract, show optimism, and roll back failures", async ({ page }) => {
  const state = await mockTeamFeed(page);
  state.holdReaction = true;
  await page.goto("/feed");
  const rank = page.locator('[data-feed-key="event:rank-1"]');
  const eventLike = rank.locator('[data-reaction="fire"]');
  await eventLike.click();
  await expect(eventLike).toHaveAttribute("aria-pressed", "true");
  await expect(eventLike).toHaveAccessibleName("Like, 4 likes");
  await expect.poll(() => state.requests.length).toBe(1);
  expect(state.requests[0]).toEqual({
    method: "PUT", path: "/api/team-feed/event/rank-1/reaction", body: { reaction: "fire" },
  });
  await expect(page.getByRole("button", { name: "Refresh timeline", exact: true })).toBeDisabled();
  state.releaseReactions.shift()!();
  await expect(rank.getByRole("group")).toHaveAttribute("aria-busy", "false");
  await expect(eventLike).toHaveAccessibleName("Like, 4 likes");
  await eventLike.click();
  await expect.poll(() => state.requests.length).toBe(2);
  expect(state.requests[1].body).toEqual({ reaction: null });
  state.releaseReactions.shift()!();
  await expect(rank.getByRole("group")).toHaveAttribute("aria-busy", "false");
  await expect(eventLike).toHaveAttribute("aria-pressed", "false");
  const human = page.getByTestId("feed-card-post-1");
  const fire = human.locator('[data-reaction="fire"]');
  state.failReaction = true;
  await fire.click();
  await expect(fire).toHaveAccessibleName("Like, 2 likes");
  await expect.poll(() => state.requests.length).toBe(3);
  expect(state.requests[2]).toEqual({
    method: "PUT", path: "/api/team-feed/post/post-1/reaction", body: { reaction: "fire" },
  });
  state.releaseReactions.shift()!();
  await expect(human.getByRole("alert")).toContainText("previous reaction was restored");
  await expect(fire).toHaveAttribute("aria-pressed", "false");
  await expect(fire).toHaveAccessibleName("Like, 1 like");
  await expect(page.locator("body")).not.toContainText("private reaction failure");
});

test("load-more failure retains items, retry forwards both cursor fields and deduplicates overlap", async ({ page }) => {
  const state = await mockTeamFeed(page);
  state.failMore = true;
  await page.goto("/feed");
  await page.getByTestId("button-show-more-feed").click();
  await expect(page.getByRole("alert")).toContainText("Older updates could not be loaded");
  await expect(page.locator("[data-feed-key]")).toHaveCount(3);
  await expect(page.getByTestId("team-feed-empty")).toHaveCount(0);
  state.failMore = false;
  await page.getByRole("button", { name: "Retry older updates" }).click();
  await expect(page.locator("[data-feed-key]")).toHaveCount(4);
  await expect(page.locator('[data-feed-key="event:join-1"]')).toHaveCount(1);
  await expect(page.getByTestId("button-show-more-feed")).toHaveCount(0);
  const cursorRequests = state.feedUrls.filter(url => url.searchParams.has("before"));
  expect(cursorRequests).toHaveLength(2);
  for (const url of cursorRequests) {
    expect(url.searchParams.get("before")).toBe("2026-10-14T10:00:00Z");
    expect(url.searchParams.get("beforeKey")).toBe("event:join-1");
    expect(url.searchParams.get("limit")).toBe("12");
  }
});

test("loading is honest and a successful empty response is distinct from an error", async ({ page }) => {
  const state = await mockTeamFeed(page);
  state.holdInitial = true;
  state.initial = [];
  state.cursor = null;
  await page.goto("/feed");
  await expect(page.getByTestId("team-feed-loading")).toBeVisible();
  await expect(page.getByTestId("team-feed-empty")).toHaveCount(0);
  await expect.poll(() => !!state.releaseInitial).toBe(true);
  state.releaseInitial!();
  await expect(page.getByTestId("team-feed-empty")).toContainText("Nothing here yet");
  await expect(page.locator("[data-feed-key]")).toHaveCount(0);
});

test("initial errors offer retry without inventing an empty timeline", async ({ page }) => {
  const state = await mockTeamFeed(page);
  state.failInitial = true;
  await page.goto("/feed");
  await expect(page.getByRole("alert")).toContainText("could not be loaded");
  await expect(page.getByTestId("team-feed-empty")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("private feed failure");
  state.failInitial = false;
  await page.getByRole("button", { name: "Retry loading timeline" }).click();
  await expect(page.locator("[data-feed-key]")).toHaveCount(3);
});

test("both themes retain readable cards and keyboard reactions on a mobile viewport", async ({ page }) => {
  await mockTeamFeed(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("fayaflex_theme", value), theme);
    await page.goto("/feed");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const card = page.locator('[data-feed-key="event:join-1"]');
    await expect(card.getByRole("heading")).toBeVisible();
    const like = card.locator('[data-reaction="fire"]');
    const wasSelected = await like.getAttribute("aria-pressed");
    await like.focus();
    await page.keyboard.press("Enter");
    await expect(like).toHaveAttribute("aria-pressed", wasSelected === "true" ? "false" : "true");
    await expect(card.getByRole("group")).toHaveAttribute("aria-busy", "false");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/team-feed-${theme}.png`, fullPage: true });
    await page.setViewportSize({ width: 320, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
  }
});
