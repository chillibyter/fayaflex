import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import vm from "node:vm";

// Exercise the actual source and analytics dispatch without a device, network or tracker.
function bundle(entry: string) {
  return buildSync({
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    target: "es2020",
    supported: { "dynamic-import": false },
    jsx: "automatic",
    loader: { ".css": "empty" },
    external: [
      "@capacitor/*",
      "react",
      "react/jsx-runtime",
      "lucide-react",
      "@tanstack/react-query",
      "./pulse-analytics",
      "./queryClient",
      "@/lib/queryClient",
      "@/components/ui/*",
      "@/components/TeamEventCard",
      "date-fns",
    ],
  }).outputFiles[0].text;
}
const push = bundle("client/src/lib/pushNotifications.ts");
const feed = bundle("client/src/components/TeamFeed.tsx");
function run(
  code: string,
  platform: string,
  dependencies: Record<string, any>,
  globals: Record<string, any> = {},
) {
  const events: any[] = [],
    pulse: any[] = [];
  const module = { exports: {} as any };
  const deps: Record<string, any> = {
    ...dependencies,
    "@capacitor/core": {
      Capacitor: {
        isNativePlatform: () => platform !== "web",
        getPlatform: () => platform,
        isPluginAvailable: () => false,
      },
    },
    "./pulse-analytics": {
      trackPulseEvent: (name: string) => pulse.push(name),
    },
  };
  vm.runInNewContext(code, {
    module,
    require: (name: string) => deps[name] ?? {},
    window: {
      umami: {
        track: (name: string, data: any) => events.push({ name, ...data }),
      },
      PushManager: {},
      Notification: {},
    },
    setTimeout: () => {},
    ...globals,
  });
  return { app: module.exports, events, pulse };
}
for (const platform of ["ios", "android"])
  test(
    platform + " cached denial, resume, re-prompt, registration retry",
    async () => {
      let permission = "denied",
        answer = "denied",
        requests = 0,
        registers = 0;
      const listeners: Record<string, Function[]> = {};
      const addListener = (n: string, fn: Function) => {
        (listeners[n] ??= []).push(fn);
        return Promise.resolve({ remove: async () => {} });
      };
      const data = new Map();
      const { app, events, pulse } = run(
        push,
        platform,
        {
          "@capacitor/app": { App: { addListener } },
          "@capacitor/push-notifications": {
            PushNotifications: {
              addListener,
              checkPermissions: async () => ({ receive: permission }),
              requestPermissions: async () => {
                requests++;
                return { receive: (permission = answer) };
              },
              register: async () => {
                registers++;
                if (registers === 1) throw Error("retry");
              },
            },
          },
        },
        {
          localStorage: {
            setItem: data.set.bind(data),
            getItem: data.get.bind(data),
          },
        },
      );
      app.setActivePushUser("fixture");
      const init = () => app.initPushNotifications();
      await init();
      await init();
      const resume = () => listeners.appStateChange[0]({ isActive: true });
      resume();
      resume();
      await new Promise((r) => setImmediate(r));
      assert.equal(events.length, 0);
      assert.equal(requests, 0);
      permission = "prompt";
      answer = "prompt";
      await init();
      assert.equal(events.length, 0);
      if (platform === "android") {
        answer = "prompt-with-rationale";
        await init();
        assert.equal(app.getPushStatus().permission, "denied");
        assert.deepEqual(events.map(x=>x.granted), [false]);
        await init();
        assert.equal(events.length, 1);
      }
      answer = "denied";
      await Promise.all([init(), init(), resume()]);
      await new Promise((r) => setImmediate(r));
      await init();
      assert.equal(events.length, platform === "android" ? 2 : 1);
      permission = "prompt";
      answer = "granted";
      await init();
      await init();
      assert.equal(registers, 2);
      assert.equal(listeners.registration.length, 1);
      assert.equal(listeners.appStateChange.length, 1);
      assert.deepEqual(
        events.map((x) => x.granted),
        platform === "android" ? [false, false, true] : [false, true],
      );
      assert.equal(pulse.length, 0);
    },
  );

test("feed rapid taps, retries, remounts, changes and removals dispatch once per destination", async () => {
  let selected: string | null = null,
    changed = true,
    fail = false,
    writes = 0;
  const jsx = (type: any, props: any) => ({ type, props });
  const { app, events, pulse } = run(feed, "web", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useRef: (current: any) => ({ current }),
      useState: (v: any) => [v, () => {}],
      useMemo: (fn: Function) => fn(),
      useEffect: () => {},
    },
    "@tanstack/react-query": {
      useQueryClient: () => ({
        cancelQueries: async () => {},
        getQueryState: () => null,
        setQueryData: () => {},
      }),
      useInfiniteQuery: () => ({
        data: {
          pages: [
            {
              items: [
                {
                  id: "post",
                  type: "post",
                  post: { userId: "member", createdAt: "2026" },
                  reactions: {
                    counts: { fire: selected ? 1 : 0, strong: 0, clap: 0 },
                    selection: selected,
                  },
                },
              ],
            },
          ],
        },
      }),
    },
    "@/lib/queryClient": {
      apiRequest: async (_method: string, _path: string, body: any) => {
        writes++;
        if (fail) throw Error("failed");
        selected = body.reaction;
        return {
          json: async () => ({
            changed,
            selection: selected,
            counts: { strong: 0, clap: 0, fire: selected ? 1 : 0 },
          }),
        };
      },
    },
  });
  function button() {
    let bar: any;
    const root = app.default({
      currentUserId: "fixture",
      renderPost: (_: any, b: any) => {
        bar = b;
      },
    });
    root.type(root.props);
    const state = bar.type(bar.props);
    return state.type(state.props).props.children[0].props.children.props;
  }
  async function tap() {
    const b = button();
    b.onClick();
    b.onClick();
    await new Promise((r) => setImmediate(r));
  }
  fail = true;
  await tap();
  assert.equal(events.length, 0);
  fail = false;
  await tap();
  assert.equal(writes, 2);
  assert.equal(events.length, 1);
  assert.equal(pulse.length, 1);
  selected = null;
  changed = false;
  await tap();
  assert.equal(events.length, 1);
  changed = true;
  await tap();
  await tap();
  assert.deepEqual(
    events.map((e) => e.name),
    ["reaction_added", "reaction_removed", "reaction_added"],
  );
  assert.deepEqual(pulse, ["reaction_added", "reaction_added"]);
  assert.equal(events[0].item_type, "post");
  assert.equal(events[0].location, "team_feed");
});

test("web: no answer on cached status, dismissal or a failed request", async () => {
  let answer = "default",
    requests = 0;
  const Notification = {
    permission: "denied",
    requestPermission: async () => {
      requests++;
      if (answer === "error") throw Error("blocked");
      return (Notification.permission = answer);
    },
  };
  const { app, events, pulse } = run(
    push,
    "web",
    {},
    {
      Notification,
      navigator: {
        serviceWorker: {
          ready: Promise.resolve({
            pushManager: { getSubscription: async () => null },
          }),
        },
      },
    },
  );
  const init = () => app.initPushNotifications();
  await init();
  assert.equal(requests, 0);
  Notification.permission = "default";
  await init();
  answer = "error";
  await init();
  assert.equal(events.length, 0);
  answer = "denied";
  await Promise.all([init(), init()]);
  await init();
  assert.equal(requests, 3);
  assert.deepEqual(
    events.map((e) => e.granted),
    [false],
  );
  assert.equal(pulse.length, 0);
});
