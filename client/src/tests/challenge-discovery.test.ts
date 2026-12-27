import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import vm from "node:vm";
import { DiscoveryVisit, discoverySource } from "../lib/challenge-discovery";
import { details, HERO_USER, HERO_NOW } from "./challenge-hero.data";

test("only fixed source categories and no URL parameters or identities", () => {
  assert.equal(discoverySource(null, "#join"), "direct_join");
  assert.equal(discoverySource(undefined, "#standings"), "direct_standings");
  assert.equal(
    discoverySource({ challengeSource: "private" }, "#private"),
    "direct",
  );
  for (const source of ["home", "list"])
    assert.equal(discoverySource({ challengeSource: source }, "#join"), source);
});
test("query refresh, missing boards, retries and category changes do not inflate views", () => {
  const visit = new DiscoveryVisit();
  assert.equal(visit.view(), true);
  assert.equal(visit.view(), false);
  assert.equal(
    visit.navigate("#standings", () => false),
    false,
  );
  assert.equal(
    visit.navigate("#standings", () => true),
    true,
  );
  assert.equal(
    visit.navigate("#standings", () => assert.fail("refocused")),
    false,
  );
  assert.equal(visit.open("category"), false);
  assert.equal(visit.open("shortcut"), true);
  assert.equal(visit.view(), false);
  const newPage = new DiscoveryVisit();
  assert.equal(newPage.open("category"), true);
  assert.equal(newPage.open("category"), false);
});
test("back and forward refocus anchors and count deliberate reopens", () => {
  const visit = new DiscoveryVisit();
  const focuses: string[] = [];
  const results = [
    "#join",
    "#standings",
    "#join",
    "#standings",
    "",
    "#standings",
  ].map((hash) => visit.navigate(hash, (s) => !!focuses.push(s)));
  assert.deepEqual(results, [false, true, false, true, false, true]);
  assert.deepEqual(focuses, [
    "join",
    "standings",
    "join",
    "standings",
    "standings",
  ]);
});
test("actual compact card links for open, joined and closed challenges", async () => {
  const source = await build({
    entryPoints: ["client/src/components/ChallengeHeroCard.tsx"],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    jsx: "automatic",
    loader: { ".css": "empty" },
    external: ["react", "react/jsx-runtime", "lucide-react", "wouter"],
  });
  const mod = { exports: {} as any };
  const jsx = (type: string, props: object) => ({ type, props });
  vm.runInNewContext(source.outputFiles[0].text, {
    module: mod,
    require: (name: string) =>
      name === "react"
        ? { useId: () => 1 }
        : name === "react/jsx-runtime"
          ? { jsx, jsxs: jsx }
          : name === "wouter"
            ? { Link: "link" }
            : {},
  });
  function links(entry: ReturnType<typeof details>["entry"], now = HERO_NOW) {
    const rendered = mod.exports.ChallengeHeroCard({
      state: "ready",
      userId: HERO_USER,
      detail: details({ entry }),
      now,
    });
    const hrefs: string[] = [];
    JSON.stringify(rendered, (_key, value) => {
      if (value?.type === "link") {
        assert.equal(value.props.state.challengeSource, "home");
        hrefs.push(value.props.href);
      }
      return value;
    });
    return hrefs;
  }
  const path = "/global-challenges/published-challenge";
  assert.deepEqual(links(null), [
    path,
    "/global-challenges",
    path + "#join",
    path + "#standings",
  ]);
  for (const existing of [
    links(details().entry),
    links(null, Date.parse("2026-10-20")),
  ]) {
    assert.ok(!existing.includes(path + "#join"));
    assert.ok(existing.includes(path + "#standings"));
  }
});
