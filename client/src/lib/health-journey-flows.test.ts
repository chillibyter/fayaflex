import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import vm from 'node:vm';

// Exercise the production callbacks with isolated React/Capacitor/API boundaries.
// No browser, timers, native plugins, network or database writes are used.
type Node = { type: string | ((props: any) => Node); props: Record<string, any> };
type Harness = ReturnType<typeof fixture>;
const bundles = new Map<string, Promise<string>>();

function fixture() {
  const h = {
    native: true,
    provider: 'android_health',
    user: { bmr: 1600 },
    devices: [{ provider: 'garmin_connect', isConnected: true, lastSyncAt: null }] as any[],
    events: [] as { name: string; data: Record<string, string> }[],
    calls: [] as { method: string; path: string; data: any }[],
    mutations: [] as any[],
    effects: [] as (() => any)[],
    toasts: [] as any[],
    invalidations: [] as any[],
    states: [] as any[],
    cursor: 0,
    intervals: [] as (() => any)[],
    timeouts: [] as (() => any)[],
    listener: null as null | ((state: { isActive: boolean }) => any),
    queries: {} as Record<string, any>,
    navigations: [] as string[],
    prompts: [] as { provider: string; reason: string; userInitiated: boolean }[],
    health: {
      isAvailable: async () => true,
      getProviderName: async () => h.provider,
      checkPermissions: async () => true,
      requestPermissions: async () => true,
      getHealthData: async (..._args: any[]) => [{ date: '2026-10-01', steps: 123, calories: 0 }],
      getDetailedWorkouts: async (..._args: any[]) => [],
      openHealthSettings: async () => {},
      showPermissionsRationale: async () => {},
    },
    api: async (_method: string, _path: string, _data: any) => Response.json({ synced: 0 }),
    render: (component: (props?: any) => any, props?: any) => { h.cursor = 0; return component(props); },
    state: (initial: any) => {
      const index = h.cursor++;
      if (!(index in h.states)) h.states[index] = typeof initial === 'function' ? initial() : initial;
      return [h.states[index], (value: any) => { h.states[index] = value; }];
    },
    query: (options: any) => h.queries[options.queryKey[0]] ?? {
      data: options.queryKey[0] === '/api/devices' ? h.devices : options.queryKey[0] === '/api/garmin/status' ? { enabled: true } : h.user,
      refetch: async () => {},
    },
    mutation: (options: any) => {
      h.mutations.push(options);
      return { ...options, mutate: async () => runMutation(options) };
    },
  };
  return h;
}

async function runMutation(mutation: any) {
  try {
    const result = await mutation.mutationFn();
    mutation.onSuccess?.(result);
    return result;
  } catch (error) {
    mutation.onError?.(error);
    return undefined;
  }
}

async function load(source: string, h: Harness) {
  const mocks: Record<string, string> = {
    'react': 'export const useState = h.state; export const useRef = v => ({current:v}); export const useEffect = fn => h.effects.push(fn); export const useCallback = fn => fn;',
    'react/jsx-runtime': 'export const Fragment = "Fragment"; export const jsx = (type, props) => ({type, props}); export const jsxs = jsx;',
    '@capacitor/core': 'export const Capacitor = {isNativePlatform: () => h.native, getPlatform: () => h.provider === "apple_health" ? "ios" : h.native ? "android" : "web"};',
    '@capacitor/app': 'export const App = {addListener: async (_event, fn) => {h.listener=fn; return {remove:()=>{}};}};',
    '@/lib/healthService': 'export const healthService = h.health;',
    '@/lib/queryClient': 'export const apiRequest = async (method,path,data) => {h.calls.push({method,path,data}); return h.api(method,path,data);}; export const queryClient = {invalidateQueries: v => h.invalidations.push(v)};',
    '@/lib/health-permission-prompt': 'export const requestHealthPermissionPrompt = (r, o = {}) => { h.prompts.push({provider: r.provider, reason: r.reason, userInitiated: !!o.userInitiated}); return true; }; export const clearHealthPermissionSnooze = () => {};',
    '@/hooks/use-auth': 'export const useAuth = () => ({user:h.user});',
    '@/hooks/use-toast': 'export const useToast = () => ({toast: v => h.toasts.push(v)});',
    '@tanstack/react-query': 'export const useQuery = h.query; export const useMutation = h.mutation;',
    'wouter': 'export const useSearch=()=>window.location.search; export const Link="Link"; export const useLocation = () => [new URL(window.location.href).pathname, path => h.navigations.push(path)];',
    '@/components/LogActivityDialog': 'export default "LogActivityDialog";',
    '@/components/LogSheet': 'export default "LogSheet";',
    '@/hooks/use-activation-progress': 'export const useActivationProgress = () => h.queries.progress;',
    '@/styles/pulse-setup.css': '',
    '@/components/ui/skeleton': 'export const Skeleton="Skeleton";',
    '@/components/PageHeader': 'export default "PageHeader";',
    '@/components/HealthDevices': 'export const HealthDevices="HealthDevices";',
    '@/components/ui/calendar': 'export const Calendar="Calendar";',
    '@/components/ui/tabs': 'export const Tabs="Tabs", TabsList="TabsList", TabsTrigger="TabsTrigger", TabsContent="TabsContent";',
    '@/components/ui/select': 'export const Select="Select",SelectContent="SelectContent",SelectItem="SelectItem",SelectTrigger="SelectTrigger",SelectValue="SelectValue";',
    '@/components/ui/popover': 'export const Popover="Popover",PopoverContent="PopoverContent",PopoverTrigger="PopoverTrigger";',
    '@/components/ui/input': 'export const Input="Input";',
    '@/components/ui/label': 'export const Label="Label";',
    '@/components/ui/card': 'export const Card="Card", CardContent="CardContent", CardDescription="CardDescription", CardHeader="CardHeader", CardTitle="CardTitle";',
    '@/components/ui/button': 'export const Button="Button";',
    '@/components/ui/badge': 'export const Badge="Badge";',
    '@/components/ui/alert-dialog': ['AlertDialog', 'AlertDialogAction', 'AlertDialogCancel', 'AlertDialogContent', 'AlertDialogDescription', 'AlertDialogFooter', 'AlertDialogHeader', 'AlertDialogTitle'].map(name => `export const ${name}="${name}";`).join(''),
    'lucide-react': ['HeartPulse','Sparkles','ChevronRight','Minus','CalendarIcon','Camera','X','Home', 'User', 'Trophy', 'Users', 'Plus', 'RefreshCw', 'Loader2', 'Smartphone', 'Activity', 'CheckCircle', 'XCircle', 'Settings', 'Footprints', 'Flame', 'Dumbbell', 'Heart', 'MapPin', 'Shield', 'Info', 'Watch', 'ExternalLink'].map(name => `export const ${name}="${name}";`).join(''),
  };
  if (!bundles.has(source)) {
    bundles.set(source, build({
      entryPoints: [source], bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
      plugins: [{
        name: 'health-boundaries',
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, args => args.path in mocks ? { path: args.path, namespace: 'health-test' } : undefined);
          builder.onLoad({ filter: /.*/, namespace: 'health-test' }, args => ({ contents: `const h=globalThis.h; ${mocks[args.path]}` }));
        },
      }],
    }).then(result => result.outputFiles[0].text));
  }
  let href = 'https://example.test/';
  const storage = new Map<string, string>();
  const context = vm.createContext({
    h, module: { exports: {} }, Response, URL, URLSearchParams, console,
    window: {
      umami: { track: (name: string, data: any) => h.events.push({ name, data }) },
      location: { get href() { return href; }, set href(value) { href = value; }, get search() { return new URL(href).search; } },
      history: { replaceState: (_a: any, _b: any, value: string) => { href = value; } },
      open: () => {},
    },
    sessionStorage: { getItem: (key:string) => storage.get(key) ?? null, setItem: (key:string,value:string) => storage.set(key,value) },
    localStorage: { removeItem: (key:string) => storage.delete(key), getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
    setTimeout: (fn: () => any) => { h.timeouts.push(fn); return h.timeouts.length; },
    clearTimeout: () => {},
    setInterval: (fn: () => any) => { h.intervals.push(fn); return h.intervals.length; },
    clearInterval: () => {},
  });
  new vm.Script(await bundles.get(source)!).runInContext(context);
  return { module: context.module.exports as any, context, storage };
}

function find(tree: any, testId: string): Node | undefined {
  if (!tree || typeof tree !== 'object') return undefined;
  if (Array.isArray(tree)) {
    for (const child of tree) { const result = find(child, testId); if (result) return result; }
    return undefined;
  }
  if (tree.props?.['data-testid'] === testId) return tree;
  return find(tree.props?.children, testId);
}

function childComponent(tree: any, name: string): Node | undefined {
  if (!tree || typeof tree !== 'object') return undefined;
  if (Array.isArray(tree)) {
    for (const child of tree) { const result = childComponent(child, name); if (result) return result; }
    return undefined;
  }
  if (typeof tree.type === 'function' && tree.type.name === name) return tree;
  return childComponent(tree.props?.children, name);
}

const flush = async () => { await new Promise(resolve => setImmediate(resolve)); };
const eventNames = (h: Harness) => h.events.map(event => event.name);

function logSheet(tree: Node): Node {
  const sheet = (tree.props.children as Node[]).find(node => node.type === 'LogSheet');
  assert.ok(sheet, 'BottomNavigation must render the controlled LogSheet');
  return sheet;
}

for (const platform of [
  { name: 'web', native: false, provider: 'android_health' },
  { name: 'iOS', native: true, provider: 'apple_health' },
  { name: 'Android', native: true, provider: 'android_health' },
  { name: 'Huawei native', native: true, provider: 'huawei_health' },
]) {
  for (const connection of ['disconnected', 'native connected', 'Garmin connected', 'both connected'] as const) {
    test(`FAB opens LogSheet without syncing or navigating on ${platform.name}: ${connection}`, async () => {
      const h = fixture();
      h.native = platform.native;
      h.provider = platform.provider;
      h.devices = connection === 'disconnected' ? [] : [
        ...(connection === 'native connected' || connection === 'both connected'
          ? [{ provider: platform.provider, isConnected: true }] : []),
        ...(connection === 'Garmin connected' || connection === 'both connected'
          ? [{ provider: 'garmin_connect', isConnected: true }] : []),
      ];
      const healthCalls: string[] = [];
      h.health = new Proxy(h.health, {
        get(target, key, receiver) {
          const member = Reflect.get(target, key, receiver);
          if (typeof member !== 'function') return member;
          return (...args: any[]) => {
            healthCalls.push(String(key));
            return member.apply(target, args);
          };
        },
      });
      const { module } = await load('client/src/components/BottomNavigation.tsx', h);
      let tree = h.render(module.default);
      // Run the preserved OAuth mount effect with no callback marker present.
      h.effects[0]();
      const fab = find(tree, 'button-log-activity')!;
      assert.equal(fab.props['aria-label'], 'Log activity');
      assert.equal(fab.props['aria-haspopup'], 'dialog');
      assert.equal(fab.props['aria-expanded'], false);
      assert.equal(fab.props.children.type, 'Plus');
      assert.equal(logSheet(tree).props.open, false);

      fab.props.onClick();
      await flush();
      tree = h.render(module.default);
      assert.equal(find(tree, 'button-log-activity')!.props['aria-expanded'], true);
      assert.equal(logSheet(tree).props.open, true);
      assert.equal(find(tree, 'button-sync-retry'), undefined);
      assert.equal(find(tree, 'button-empty-log-manually'), undefined);
      assert.deepEqual(h.calls, []);
      assert.deepEqual(healthCalls, []);
      assert.deepEqual(eventNames(h), []);
      assert.deepEqual(h.navigations, []);
      assert.deepEqual(h.toasts, []);
      assert.deepEqual(h.invalidations, []);

      // The chooser controls dismissal; opening repeatedly still writes nothing.
      find(tree, 'button-log-activity')!.props.onClick();
      logSheet(tree).props.onOpenChange(false);
      tree = h.render(module.default);
      assert.equal(logSheet(tree).props.open, false);
      assert.equal(find(tree, 'button-log-activity')!.props['aria-expanded'], false);
      assert.deepEqual(h.calls, []);
      assert.deepEqual(healthCalls, []);
      assert.deepEqual(eventNames(h), []);
      assert.deepEqual(h.navigations, []);
    });
  }
}

test('auto sync measures acknowledged outcomes once across full/today, not each tick', async () => {
  const h = fixture();
  h.api = async () => Response.json({ synced: 1, feedPosted: 0 });
  const { module, storage } = await load('client/src/hooks/use-auto-health-sync.ts', h);
  const hook = module.useAutoHealthSync();
  await hook.syncNow();
  await hook.syncToday();
  await hook.syncToday();
  assert.deepEqual(eventNames(h), ['health_sync_completed']);
  assert.equal(h.events[0].data.location, 'automatic_sync');
  assert.equal(h.calls.length, 3);
  assert.ok(storage.has('ufc_last_auto_sync'));
  assert.ok(h.invalidations.some(i=>i.queryKey[0]==='/api/activation/progress'));
  h.api = async () => Response.json({ synced: 0, feedPosted: 0 });
  await hook.syncToday();
  await hook.syncToday();
  assert.deepEqual(eventNames(h), ['health_sync_completed', 'health_sync_no_data']);
});

test('auto sync read/upload/response failures are not success and do not record a full sync', async () => {
  for (const reason of ['read_failed', 'upload_failed', 'invalid_response'] as const) {
    const h = fixture();
    if (reason === 'read_failed') h.health.getHealthData = async () => { throw new Error('private health data'); };
    if (reason === 'upload_failed') h.api = async () => { throw new Error('private server error'); };
    if (reason === 'invalid_response') h.api = async () => new Response('broken');
    const { module, storage } = await load('client/src/hooks/use-auto-health-sync.ts', h);
    const hook = module.useAutoHealthSync();
    await hook.syncNow(); await hook.syncNow();
    assert.deepEqual(eventNames(h), ['health_sync_failed']);
    assert.equal(h.events[0].data.reason, reason);
    assert.equal(storage.has('ufc_last_auto_sync'), false);
    assert.ok(!JSON.stringify(h.events).includes('private'));
  }
});

test('auto skips web/unavailable/background and uses a bounded Android permission outcome', async () => {
  const h = fixture();
  const { module } = await load('client/src/hooks/use-auto-health-sync.ts', h);
  const hook = module.useAutoHealthSync();
  h.effects.forEach(effect => effect());
  await flush();
  h.listener!({ isActive: false });
  await hook.syncNow(); await hook.syncToday();
  assert.equal(h.calls.length, 0);
  assert.equal(h.events.length, 0);
  h.native = false;
  h.listener!({ isActive: true });
  await flush();
  assert.equal(h.events.length, 0);
  h.native = true;
  h.health.isAvailable = async () => false;
  await hook.syncToday();
  assert.equal(h.events.length, 0);
  h.health.isAvailable = async () => true;
  h.health.checkPermissions = async () => false;
  await hook.syncToday(); await hook.syncToday();
  assert.deepEqual(eventNames(h), ['health_permission_attention', 'health_sync_failed']);
  assert.equal(h.events[1].data.reason, 'permission_unavailable');
  assert.equal(h.calls.length, 0);
});

test('iOS empty reads remain no-data, not inferred permission denial; no empty auto upload', async () => {
  const h = fixture(); h.provider = 'apple_health';
  h.health.getHealthData = async () => [];
  h.health.checkPermissions = async () => { throw new Error('must not probe iOS read permission'); };
  const { module } = await load('client/src/hooks/use-auto-health-sync.ts', h);
  const hook = module.useAutoHealthSync();
  await hook.syncNow(); await hook.syncToday();
  assert.deepEqual(eventNames(h), ['health_sync_no_data']);
  assert.equal(h.calls.length, 0);
});

test('device connection honors false permission result and never uploads or counts success', async () => {
  const h = fixture();
  h.health.requestPermissions = async () => false;
  const { module } = await load('client/src/components/HealthDevices.tsx', h);
  const tree = h.render(module.HealthDevices);
  await runMutation(h.mutations[0]);
  find(tree, 'button-health-log-manually')!.props.onClick();
  assert.ok(h.states.includes(true));
  assert.equal(h.invalidations.length, 0);
  assert.deepEqual(eventNames(h), ['health_connect_started', 'health_permission_requested', 'health_permission_attention', 'health_connect_failed']);
  assert.equal(h.calls.length, 0);
  assert.equal(h.events.at(-1)!.data.reason, 'permission_unavailable');
});

test('device connection with zero calories does not falsely infer denied calorie permission', async () => {
  const h = fixture();
  h.api = async () => Response.json({ synced: 1 });
  const { module } = await load('client/src/components/HealthDevices.tsx', h);
  const tree = h.render(module.HealthDevices);
  await runMutation(h.mutations[0]);
  assert.deepEqual(eventNames(h), ['health_connect_started', 'health_permission_requested', 'health_connected']);
  assert.ok(find(tree, 'button-health-log-manually'));
  assert.ok(find(tree, 'health-sync-guidance'));
  assert.ok(h.invalidations.some(i => i.queryKey[0] === '/api/activation/progress'));
  assert.ok(!JSON.stringify(h.toasts).includes('Calorie Permission Needed'));
});

test('device native and Garmin manual syncs distinguish zero counts from failures', async () => {
  const h = fixture();
  const { module } = await load('client/src/components/HealthDevices.tsx', h);
  const tree = h.render(module.HealthDevices);
  await runMutation(h.mutations[1]);
  assert.deepEqual(eventNames(h), ['health_sync_started', 'health_sync_no_data']);
  const garmin = childComponent(tree, 'GarminCard')!;
  h.render(garmin.type as (props: any) => Node, garmin.props);
  h.events.length = 0;
  await runMutation(h.mutations[3]);
  assert.deepEqual(eventNames(h), ['health_sync_started', 'health_sync_no_data']);
  assert.equal(h.calls.at(-1)!.data.days, 30);
  h.events.length = 0;
  h.api = async () => { throw new Error('private Garmin response'); };
  await runMutation(h.mutations[3]);
  assert.deepEqual(eventNames(h), ['health_sync_started', 'health_sync_failed']);
  assert.ok(!JSON.stringify(h.events).includes('private'));
});

test('Garmin OAuth outcome is consumed once and raw callback errors never enter telemetry', async () => {
  for (const marker of ['garmin_connected=1', 'garmin_error=private%20provider%20error']) {
    const h = fixture();
    const { module, context } = await load('client/src/components/BottomNavigation.tsx', h);
    context.window.location.href = `https://example.test/?${marker}`;
    h.render(module.default);
    h.effects[0](); h.effects[0]();
    assert.deepEqual(eventNames(h), [marker.startsWith('garmin_error') ? 'health_connect_failed' : 'health_connected']);
    assert.ok(!JSON.stringify(h.events).includes('private'));
    assert.equal(new URL(context.window.location.href).search, '');
  }
});

test('native FAB does not probe unavailable health services or emit failure telemetry', async () => {
  const h = fixture();
  h.devices = [{ provider: 'android_health', isConnected: true }];
  let availabilityChecks = 0;
  h.health.isAvailable = async () => { availabilityChecks += 1; return false; };
  const { module } = await load('client/src/components/BottomNavigation.tsx', h);
  find(h.render(module.default), 'button-log-activity')!.props.onClick();
  await flush();
  const tree = h.render(module.default);
  assert.equal(logSheet(tree).props.open, true);
  assert.equal(find(tree, 'button-log-activity')!.props['aria-expanded'], true);
  assert.equal(availabilityChecks, 0);
  assert.deepEqual(eventNames(h), []);
  assert.equal(h.calls.length, 0);
  assert.deepEqual(h.navigations, []);
  assert.deepEqual(h.toasts, []);
});

test('auto full cooldown skips attempts and transitioning to background during a read prevents upload', async () => {
  const h = fixture();
  const { module } = await load('client/src/hooks/use-auto-health-sync.ts', h);
  const hook = module.useAutoHealthSync();
  await hook.syncNow(); await hook.syncNow();
  assert.equal(h.calls.length, 1);
  assert.deepEqual(eventNames(h), ['health_sync_no_data']);
  h.effects.forEach(effect => effect());
  await flush();
  let finish!: (value: any[]) => void;
  h.health.getHealthData = async () => new Promise<any[]>(resolve => { finish = resolve; });
  const inFlight = hook.syncToday();
  await flush();
  h.listener!({ isActive: false });
  finish([{ date: '2026-10-01', calories: 1, steps: 1 }]);
  await inFlight;
  assert.equal(h.calls.length, 1);
  assert.deepEqual(eventNames(h), ['health_sync_no_data']);
});

test('device source-load error offers explicit retry/manual logging, not disconnected status', async () => {
  const h = fixture();
  h.queries['/api/devices'] = { isError: true, isLoading: false, refetch: async () => {} };
  const { module } = await load('client/src/components/HealthDevices.tsx', h);
  const tree = h.render(module.HealthDevices);
  assert.ok(find(tree, 'button-retry-devices'));
  assert.ok(find(tree, 'button-health-log-manually'));
  assert.equal(find(tree, 'badge-native-disconnected'), undefined);
});
test('auto sync asks to turn access back on when Android access is off', async () => {
  const h = fixture();
  h.health.checkPermissions = async () => false;
  const { module } = await load('client/src/hooks/use-auto-health-sync.ts', h);
  const hook = module.useAutoHealthSync();
  await hook.syncToday();
  assert.deepEqual(JSON.parse(JSON.stringify(h.prompts)), [{ provider: 'android_health', reason: 'revoked', userInitiated: false }]);
  assert.equal(h.calls.length, 0);
});

test('iPhone asks only after a whole week reads nothing, not an empty today', async () => {
  const h = fixture(); h.provider = 'apple_health';
  h.health.getHealthData = async () => [];
  const { module } = await load('client/src/hooks/use-auto-health-sync.ts', h);
  const hook = module.useAutoHealthSync();
  await hook.syncToday();
  assert.deepEqual(h.prompts, []);
  await hook.syncNow();
  assert.deepEqual(JSON.parse(JSON.stringify(h.prompts)), [{ provider: 'apple_health', reason: 'no_data', userInitiated: false }]);
});

test('iPhone with data never asks for access', async () => {
  const h = fixture(); h.provider = 'apple_health';
  const { module } = await load('client/src/hooks/use-auto-health-sync.ts', h);
  const hook = module.useAutoHealthSync();
  await hook.syncNow(); await hook.syncToday();
  assert.deepEqual(h.prompts, []);
});

test('manual Android sync with access off shows the prompt straight away', async () => {
  const h = fixture();
  h.health.checkPermissions = async () => false;
  const { module } = await load('client/src/components/HealthDevices.tsx', h);
  h.render(module.HealthDevices);
  await runMutation(h.mutations[1]);
  assert.deepEqual(JSON.parse(JSON.stringify(h.prompts)), [{ provider: 'android_health', reason: 'revoked', userInitiated: true }]);
});

for (const platform of ['web', 'iOS', 'Android']) {
  test(`${platform}: manual retry preserves input until success and immediately checks server evidence`, async () => {
    const h = fixture();
    h.native = platform !== 'web';
    h.provider = platform === 'iOS' ? 'apple_health' : 'android_health';
    h.queries['/api/activities'] = { data: [] };
    const { module, context } = await load('client/src/pages/TrackActivity.tsx', h);
    const tabs = () => h.render(module.default).props.children[1].props.children;
    assert.equal(tabs().props.value, h.native ? 'devices' : 'manual');
    context.window.location.href = 'https://example.test/track?tab=manual';
    assert.equal(tabs().props.value, 'manual');
    find(tabs(), 'input-steps')!.props.onChange({ target: { value: '120' } });
    const mutation = h.mutations.at(-1);
    mutation.onError(new Error('Save failed'));
    assert.equal(find(tabs(), 'input-steps')!.props.value, 120);
    assert.equal(h.invalidations.length, 0);
    mutation.onSuccess();
    assert.equal(find(tabs(), 'input-steps')!.props.value, '');
    assert.ok(h.invalidations.some(i => i.queryKey[0] === '/api/activation/progress'));
    assert.deepEqual(eventNames(h), ['activity_logged']);
  });
}

test('Home keeps both paths together, even on progress errors, and marks only verified activity', async () => {
  const h = fixture();
  const progress = h.queries.progress = {isSuccess:true, isError:false, data:{healthConnected:true,teamJoined:true,hasMeaningfulActivity:false,activeTeammates:0}};
  const { module } = await load('client/src/components/SetupProgressStrip.tsx',h);
  const account = module.default({userId:'test'});
  const home = () => h.render(account.type,account.props);
  const tree = home();
  assert.equal(find(tree,'pulse-setup-health')!.props.href,'/track?tab=devices');
  assert.equal(find(tree,'pulse-setup-workout')!.props.href,'/track?tab=manual');
  assert.doesNotMatch(find(tree,'pulse-setup-workout')!.props.className,/--done/);
  progress.isError = true;
  assert.match(JSON.stringify(home()), /tab=manual/);
  progress.isError = false;
  progress.data.hasMeaningfulActivity = true;
  assert.match(find(home(),'pulse-setup-workout')!.props.className,/--done/);
});

test('tracking starts compact, can be resumed, and reacts to fresh evidence only once', async () => {
  const h = fixture();
  const progress = h.queries.progress = {isSuccess:true, isFetching:false, refetch:async()=>{},data:{healthConnected:true,teamJoined:true,hasMeaningfulActivity:false,activeTeammates:0}};
  const {module,context}=await load('client/src/components/ActivationChecklist.tsx',h);
  context.window.location.href='https://example.test/track?tab=devices';
  const render=()=>h.render(module.default,{userId:'fixture'});
  const tree=render();
  // Mount effects register exposure; do not rerun location effects on each state update.
  h.effects.forEach(effect=>effect());
  find(tree,'button-open-activation')!.props.onClick();
  find(render(),'button-activation-log-activity')!.props.onClick();
  assert.equal(h.navigations[0],'/track?tab=manual');
  assert.equal(find(render(),'button-open-activation')!.props.children[1],'Resume setup');
  progress.isFetching=true;
  progress.data.hasMeaningfulActivity=true;
  assert.ok(find(render(),'activation-loading'));
  assert.ok(!eventNames(h).includes('activation_completed'));
  progress.isFetching=false;
  assert.equal(find(render(),'button-open-activation')!.props.children[1],'Move together');
  h.effects.forEach(effect=>effect());
  assert.equal(eventNames(h).filter(e=>e==='activation_completed').length,1);
  progress.data.activeTeammates=1;
  assert.equal(render(),null);
});
