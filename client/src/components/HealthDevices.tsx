import { chooseActivation } from "@/lib/activation-action";
import { useState, useEffect } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import {
  Smartphone, Activity, RefreshCw, CheckCircle, XCircle, Loader2,
  Settings, Footprints, Flame, Dumbbell, Heart, MapPin, Shield,
  Info, Watch, ExternalLink
} from 'lucide-react';
import { healthService } from '@/lib/healthService';
import { trackEvent } from '@/lib/analytics';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { Capacitor } from '@capacitor/core';
import { Link } from 'wouter';
import LogActivityDialog from '@/components/LogActivityDialog';
import { formatHealthLastSync, healthFailureReason, HealthJourneyError, readHealthSyncOutcome, trackHealthSyncOutcome } from '@/lib/health-journey';
import { beginSyncStatus } from '@/lib/sync-status';
import { requestHealthPermissionPrompt } from '@/lib/health-permission-prompt';

interface DeviceConnection {
  provider: string;
  isConnected: boolean;
  lastSyncAt: Date | string | null;
  accessToken?: string | null;
}

// ─── Shared helpers ──────────────────────────────────────────────────────────

// ─── Garmin Connect card ─────────────────────────────────────────────────────

function GarminCard({
  devices,
  isNative,
  nativeProviderName,
  userId,
}: {
  devices: DeviceConnection[] | undefined;
  isNative: boolean;
  nativeProviderName: string;
  userId?: string;
}) {
  const { toast } = useToast();

  const { data: garminStatus, isPending: statusPending, isError: statusFailed, refetch: retryStatus } = useQuery<{ enabled: boolean }>({
    queryKey: ['/api/garmin/status'],
    staleTime: 60_000,
  });

  const garminConn = devices?.find(d => d.provider === 'garmin_connect');
  const isConnected = garminConn?.isConnected ?? false;
  const isEnabled = garminStatus?.enabled ?? false;

  const syncMutation = useMutation({
    onMutate: () => beginSyncStatus(userId, 'garmin_connect'),
    mutationFn: async () => {
      trackEvent('health_sync_started', { provider: 'garmin_connect', location: 'health_devices' });
      try {
        const response = await apiRequest('POST', '/api/garmin/sync', { days: 30 });
        return await readHealthSyncOutcome(response);
      } catch (error) {
        if (error instanceof HealthJourneyError) throw error;
        throw new HealthJourneyError('upload_failed', 'Garmin could not sync. Check your connection, then retry or reconnect Garmin.');
      }
    },
    onSuccess: (outcome, _variables, finishStatus) => {
      finishStatus?.(outcome);
      trackHealthSyncOutcome('garmin_connect', 'health_devices', outcome);
      if (outcome === 'no_new_data') {
        toast({ title: 'No new Garmin data', description: 'Data may already be synced. Sync your watch with Garmin Connect, then retry.' });
      }
      queryClient.invalidateQueries({ queryKey: ['/api/devices'] });
      queryClient.invalidateQueries({ queryKey: ['/api/activities'] });
      queryClient.invalidateQueries({ queryKey: ['/api/activation/progress'] });
      queryClient.invalidateQueries({ queryKey: ['/api/dashboard/stats'] });
      queryClient.invalidateQueries({ queryKey: ['/api/progress/chart'] });
      queryClient.invalidateQueries({ queryKey: ['/api/goals/suggested'] });
    },
    onError: (error, _variables, finishStatus) => {
      finishStatus?.('failed');
      trackEvent('health_sync_failed', { provider: 'garmin_connect', location: 'health_devices', reason: healthFailureReason(error), outcome: 'failed' });
      toast({ title: 'Sync failed', description: 'Could not confirm a Garmin sync. Check your connection and retry, or log activity manually.', variant: 'destructive' });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: () => apiRequest('POST', '/api/garmin/disconnect'),
    onSuccess: () => {
      toast({ title: 'Disconnected', description: 'Garmin Connect has been disconnected.' });
      queryClient.invalidateQueries({ queryKey: ['/api/devices'] });
    },
    onError: (err: any) => {
      toast({ title: 'Error', description: err.message ?? 'Could not disconnect', variant: 'destructive' });
    },
  });

  function handleConnect() {
    trackEvent('health_connect_started', { provider: 'garmin_connect', location: 'health_devices' });
    try {
      if (isNative) {
        // Open the OAuth flow in the system browser; app will auto-refresh on return
        window.open('https://www.fayaflex.com/api/garmin/connect', '_system');
      } else {
        window.location.href = '/api/garmin/connect';
      }
    } catch {
      trackEvent('health_connect_failed', { provider: 'garmin_connect', location: 'health_devices', reason: 'browser_unavailable' });
      toast({ title: 'Could not open Garmin', description: 'Retry connecting, or log activity manually.', variant: 'destructive' });
    }
  }

  // Tip for native users: remind them about the simpler bridge option
  const bridgeName = nativeProviderName === 'apple_health' ? 'Apple Health' : 'Health Connect';

  return (
    <Card data-testid="card-garmin-connect">
      <CardHeader>
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <Watch className="h-8 w-8 text-primary" />
            <div>
              <CardTitle>Garmin Connect</CardTitle>
              <CardDescription>
                Sync steps, active calories, and workouts directly from your Garmin device
              </CardDescription>
            </div>
          </div>
          {isConnected ? (
            <Badge className="gap-1" data-testid="badge-garmin-connected">
              <CheckCircle className="h-3 w-3" />
              Connected
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1" data-testid="badge-garmin-disconnected">
              <XCircle className="h-3 w-3" />
              Not Connected
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {statusPending ? (
          <p className="text-sm text-muted-foreground" role="status">Checking Garmin availability…</p>
        ) : statusFailed ? (
          <div className="space-y-2" role="alert">
            <p className="text-sm">Garmin availability could not be checked. Check your internet connection and retry.</p>
            <Button variant="outline" onClick={() => void retryStatus()} data-testid="button-retry-garmin-status">Retry</Button>
          </div>
        ) : !isEnabled ? (
          // Server doesn't have Garmin API keys configured yet
          <div className="rounded-md bg-muted p-4 space-y-3">
            <p className="text-sm font-medium">Garmin direct integration coming soon</p>
            <p className="text-sm text-muted-foreground">
              The Garmin Connect direct sync requires an approved Garmin developer API key.
               In the meantime, check Garmin Connect for a supported sharing integration with
               Apple Health (iOS) or Health Connect (Android). Availability varies by phone and Garmin app version.
            </p>
            {isNative && (
              <div className="space-y-1">
                 <p className="text-sm font-medium">Check whether sharing is supported:</p>
                <ol className="text-sm text-muted-foreground list-decimal list-inside space-y-1 ml-1">
                  <li>Open the <strong>Garmin Connect</strong> app on your phone</li>
                  <li>
                    Check the app's <strong>Settings / Connected Apps</strong> for a {bridgeName} sharing option
                  </li>
                  <li>If supported, enable sharing and allow the data types you want to sync</li>
                </ol>
                <p className="text-xs text-muted-foreground mt-2">
                  If your Garmin app supports sharing with {bridgeName}, enable it there first.
                  Then connect {bridgeName} above and keep FayaFlex open or tap Sync Now.
                </p>
              </div>
            )}
            {!isNative && (
              <p className="text-xs text-muted-foreground">
                 Native health sharing requires the FayaFlex mobile app. If Garmin does not offer
                 a supported sharing option on your phone, log activity manually until direct sync is available.
              </p>
            )}
          </div>
        ) : isConnected ? (
          // Connected — show sync / disconnect controls
          <>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <RefreshCw className="h-4 w-4" />
                <span data-testid="text-garmin-last-sync">
                  Last recorded sync check: {formatHealthLastSync(garminConn?.lastSyncAt ?? null)}
                </span>
            </div>
            {syncMutation.isError && <p className="text-sm text-destructive" role="alert">Garmin sync failed, not an empty-data result. Retry below or log activity manually.</p>}
            {syncMutation.isSuccess && syncMutation.data === 'no_new_data' && <p className="text-sm text-muted-foreground" role="status">No new data returned. Sync your watch with Garmin Connect first, then retry.</p>}
            <div className="flex gap-2 flex-wrap">
              <Button
                onClick={() => syncMutation.mutate()}
                disabled={syncMutation.isPending}
                data-testid="button-garmin-sync"
              >
                {syncMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 h-4 w-4" />
                )}
                {syncMutation.isError || syncMutation.data === 'no_new_data' ? 'Retry Sync' : 'Sync Now'}
              </Button>
              <Button
                variant="outline"
                onClick={() => disconnectMutation.mutate()}
                disabled={disconnectMutation.isPending}
                data-testid="button-garmin-disconnect"
              >
                Disconnect
              </Button>
            </div>
            <div className="rounded-md bg-muted p-4 space-y-1">
              <h4 className="font-medium text-sm">Data synced from Garmin:</h4>
              <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
                <li>Active calories (from daily summaries)</li>
                <li>Step count</li>
                <li>Workout / activity sessions</li>
                <li>Last 30 days of history</li>
              </ul>
              <p className="text-xs text-muted-foreground">Use Sync Now to request an update. Open-app automatic sync reads native health sources, not Garmin directly.</p>
            </div>
          </>
        ) : (
          // Not connected — show connect button
          <>
            <div className="rounded-md bg-muted p-4 space-y-2">
              <p className="text-sm text-muted-foreground">
                 Connect your Garmin account to import daily active calories, steps, and
                 workout data into FayaFlex. You'll be taken to Garmin Connect to authorise access.
              </p>
            </div>
            <Button onClick={handleConnect} data-testid="button-garmin-connect">
              <ExternalLink className="mr-2 h-4 w-4" />
              Connect Garmin
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Main HealthDevices component ────────────────────────────────────────────

export function HealthDevices() {
  const { toast } = useToast();
  const [nativeAvailable, setNativeAvailable] = useState(false);
  const [isNativePlatform, setIsNativePlatform] = useState(false);
  const [providerName, setProviderName] = useState<'apple_health' | 'android_health' | 'huawei_health'>('android_health');
  const [logOpen, setLogOpen] = useState(false);
  const logManually = () => {
    chooseActivation("log_activity");
    setLogOpen(true);
  };
  const [healthCheckPending, setHealthCheckPending] = useState(true);
  const [healthCheckFailed, setHealthCheckFailed] = useState(false);

  const { data: currentUser } = useQuery<any>({ queryKey: ['/api/auth/user'] });

  const { data: devices, isLoading, isError: devicesFailed, refetch: retryDevices } = useQuery<DeviceConnection[]>({
    queryKey: ['/api/devices'],
    // Re-fetch when window/app gains focus (catches Garmin OAuth callback on native)
    refetchOnWindowFocus: true,
  });

  // Show Garmin OAuth errors on the device page.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('garmin_error')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('garmin_error');
      window.history.replaceState({}, '', url.toString());
      trackEvent('health_connect_failed', { provider: 'garmin_connect', location: 'oauth_callback', reason: 'authorization_failed' });
      toast({ title: 'Garmin Connection Failed', description: 'Retry connecting Garmin, or log activity manually.', variant: 'destructive' });
    }
  }, []);

  useEffect(() => {
    checkNativeHealth();
  }, []);

  async function checkNativeHealth() {
    setHealthCheckPending(true);
    setHealthCheckFailed(false);
    const isNative = Capacitor.isNativePlatform();
    setIsNativePlatform(isNative);
    try {
      if (!isNative) return;
      const provider = await healthService.getProviderName();
      setProviderName(provider);
      if (provider === 'huawei_health') {
        setNativeAvailable(false);
        return;
      }
      const available = await healthService.isAvailable();
      setNativeAvailable(available);
    } catch {
      setNativeAvailable(false);
      setHealthCheckFailed(true);
    } finally {
      setHealthCheckPending(false);
    }
  }

  const getDeviceConnection = () => devices?.find(d => d.provider === providerName);
  const isConnected = getDeviceConnection()?.isConnected ?? false;

  const connectNativeMutation = useMutation({
    onMutate: () => beginSyncStatus(currentUser?.id, providerName),
    mutationFn: async () => {
      trackEvent('health_connect_started', { provider: providerName, location: 'health_devices' });
      const provider = await healthService.getProviderName();
      const displayName = provider === 'apple_health' ? 'Apple Health' :
                         provider === 'huawei_health' ? 'Huawei Health' : 'Health Connect';

      const isAvailable = await healthService.isAvailable();
      if (!isAvailable) {
        await healthService.showPermissionsRationale();
        if (provider === 'android_health') {
          throw new HealthJourneyError('service_unavailable', 'Health Connect is not installed or not available. Please install Health Connect from the Play Store, then try again.');
        } else if (provider === 'apple_health') {
          throw new HealthJourneyError('service_unavailable', 'Apple Health is not available on this device. Please ensure HealthKit is enabled in Settings.');
        }
        throw new HealthJourneyError('service_unavailable', `${displayName} is not available on this device.`);
      }

      await healthService.checkPermissions();
      trackEvent('health_permission_requested', { provider, location: 'health_devices' });
      const permissionResult = await healthService.requestPermissions();
      if (!permissionResult) {
        trackEvent('health_permission_attention', { provider, location: 'health_devices', reason: 'request_not_granted' });
        throw new HealthJourneyError('permission_unavailable', `Access to ${displayName} could not be confirmed. Review permissions in Settings, then retry or log activity manually.`);
      }

      const endDate = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 30);

      let healthData;
      try {
        healthData = await healthService.getHealthData(startDate, endDate, currentUser?.bmr);
      } catch {
        throw new HealthJourneyError('read_failed', `Could not read data from ${displayName}. Check permissions and retry, or log activity manually.`);
      }

      const detailedWorkouts = await healthService.getDetailedWorkouts(30).catch(() => []);
      try {
        const response = await apiRequest('POST', '/api/devices/sync', { provider, activities: healthData, workouts: detailedWorkouts });
        return { provider, outcome: await readHealthSyncOutcome(response) };
      } catch (error) {
        if (error instanceof HealthJourneyError) throw error;
        throw new HealthJourneyError('upload_failed', 'Could not finish connecting. Check your internet connection and retry, or log activity manually.');
      }
    },
    onSuccess: (result, _variables, finishStatus) => {
      const { provider, outcome } = result;
      finishStatus?.(outcome);
      trackEvent('health_connected', { provider, location: 'health_devices' });
      const displayName = provider === 'apple_health' ? 'Apple Health' :
                         provider === 'huawei_health' ? 'Huawei Health' : 'Health Connect';
      if (outcome === 'no_new_data') {
        trackEvent('health_sync_no_data', { provider, location: 'health_devices', outcome, operation: 'connect' });
        toast({ title: 'Connected — no new data', description: `No new data was returned from ${displayName}. Check sharing permissions and sync your device with its health app, then retry.` });
      }
      queryClient.invalidateQueries({ queryKey: ['/api/devices'] });
      queryClient.invalidateQueries({ queryKey: ['/api/activities'] });
      queryClient.invalidateQueries({ queryKey: ['/api/activation/progress'] });
      queryClient.invalidateQueries({ queryKey: ['/api/dashboard/stats'] });
      queryClient.invalidateQueries({ queryKey: ['/api/progress/chart'] });
      queryClient.invalidateQueries({ queryKey: ['/api/goals/suggested'] });
    },
    onError: (error, _variables, finishStatus) => {
      finishStatus?.('failed');
      trackEvent('health_connect_failed', { provider: providerName, location: 'health_devices', reason: healthFailureReason(error) });
      toast({
        title: 'Connection failed',
        description: error instanceof HealthJourneyError ? error.message : 'Could not connect to health service. Retry or log activity manually.',
        variant: 'destructive',
      });
    },
  });

  const syncMutation = useMutation({
    onMutate: () => beginSyncStatus(currentUser?.id, providerName),
    mutationFn: async () => {
      trackEvent('health_sync_started', { provider: providerName, location: 'health_devices' });
      const provider = await healthService.getProviderName();
      if (!(await healthService.isAvailable())) {
        throw new HealthJourneyError('service_unavailable', 'Health service unavailable. Check Settings and retry, or log activity manually.');
      }
      if (provider === 'android_health' && !(await healthService.checkPermissions())) {
        trackEvent('health_permission_attention', { provider, location: 'health_devices', reason: 'check_not_granted' });
        requestHealthPermissionPrompt({ provider, reason: 'revoked', retry: () => syncMutation.mutate() }, { userInitiated: true });
        throw new HealthJourneyError('permission_unavailable', 'Health Connect access could not be confirmed. Review permissions in Settings and retry.');
      }
      const deviceConnection = devices?.find(d => d.provider === provider);
      const lastSyncAt = deviceConnection?.lastSyncAt;

      const endDate = new Date();
      let startDate: Date;
      if (lastSyncAt && Number.isFinite(new Date(lastSyncAt).getTime()) && new Date(lastSyncAt) <= endDate) {
        startDate = new Date(lastSyncAt);
        startDate.setDate(startDate.getDate() - 1);
      } else {
        startDate = new Date();
        startDate.setDate(startDate.getDate() - 30);
      }

      let healthData;
      try {
        healthData = await healthService.getHealthData(startDate, endDate, currentUser?.bmr);
      } catch {
        throw new HealthJourneyError('read_failed', 'Could not read health data. Check permissions in Settings and retry, or log activity manually.');
      }

      const detailedWorkouts = await healthService.getDetailedWorkouts(30).catch(() => []);
      try {
        const response = await apiRequest('POST', '/api/devices/sync', { provider, activities: healthData, workouts: detailedWorkouts });
        const emptyRead = healthData.length === 0 && detailedWorkouts.length === 0;
        return { provider, outcome: await readHealthSyncOutcome(response), emptyRead };
      } catch (error) {
        if (error instanceof HealthJourneyError) throw error;
        throw new HealthJourneyError('upload_failed', 'Could not upload health data. Check your internet connection and retry, or log activity manually.');
      }
    },
    onSuccess: (result, _variables, finishStatus) => {
      const { provider, outcome, emptyRead } = result;
      finishStatus?.(outcome);
      trackHealthSyncOutcome(provider, 'health_devices', outcome);
      const displayName = provider === 'apple_health' ? 'Apple Health' :
                         provider === 'huawei_health' ? 'Huawei Health' : 'Health Connect';
      if (outcome === 'no_new_data') {
        // Apple does not let apps check read access; reading nothing at all is the only hint.
        const asked = provider === 'apple_health' && emptyRead && requestHealthPermissionPrompt(
          { provider, reason: 'no_data', retry: () => syncMutation.mutate() }, { userInitiated: true });
        if (!asked) toast({ title: 'No new data', description: `Data may already be synced. Check ${displayName} sharing permissions, sync your device with its health app, then retry.` });
      }
      queryClient.invalidateQueries({ queryKey: ['/api/devices'] });
      queryClient.invalidateQueries({ queryKey: ['/api/activities'] });
      queryClient.invalidateQueries({ queryKey: ['/api/activation/progress'] });
      queryClient.invalidateQueries({ queryKey: ['/api/dashboard/stats'] });
      queryClient.invalidateQueries({ queryKey: ['/api/progress/chart'] });
      queryClient.invalidateQueries({ queryKey: ['/api/goals/suggested'] });
    },
    onError: (error, _variables, finishStatus) => {
      finishStatus?.('failed');
      trackEvent('health_sync_failed', { provider: providerName, location: 'health_devices', reason: healthFailureReason(error), outcome: 'failed' });
      toast({ title: 'Sync failed', description: error instanceof HealthJourneyError ? error.message : 'Could not confirm a sync. Retry or log activity manually.', variant: 'destructive' });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: async () => {
      const provider = await healthService.getProviderName();
      return await apiRequest('POST', '/api/devices/toggle', { provider, isConnected: false });
    },
    onSuccess: () => {
      const displayName = providerName === 'apple_health' ? 'Apple Health' :
                         providerName === 'huawei_health' ? 'Huawei Health' : 'Health Connect';
      toast({ title: 'Disconnected', description: `Disconnected from ${displayName}` });
      queryClient.invalidateQueries({ queryKey: ['/api/devices'] });
    },
    onError: (error) => {
      toast({ title: 'Disconnect failed', description: error instanceof Error ? error.message : 'Unknown error', variant: 'destructive' });
    },
  });

  const handleOpenSettings = async () => {
    trackEvent('health_permission_attention', { provider: providerName, location: 'health_devices', reason: 'settings_opened' });
    try {
      if (providerName === 'apple_health') {
        // If FayaFlex has never been offered Apple's Health sheet on this
        // phone, it isn't listed in Health yet; asking shows the sheet. iOS
        // returns at once when every type was already decided, so a quick
        // answer means no sheet appeared and the Health app is the next step.
        const started = Date.now();
        await healthService.requestPermissions();
        if (Date.now() - started > 1000) {
          syncMutation.mutate();
          return;
        }
      }
      await healthService.openHealthSettings();
    } catch {
      toast({ title: 'Error', description: 'Failed to open health settings', variant: 'destructive' });
    }
  };

  const handleInstallHealthConnect = () => {
    window.open('https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata', '_system');
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="h-6 w-6 animate-spin" data-testid="loader-devices" />
      </div>
    );
  }

  if (devicesFailed) {
    return (
      <div className="space-y-3" role="alert">
        <h2 className="text-2xl font-bold">Health Tracking</h2>
        <p>Your connected sources and sync status could not be loaded. Check your internet connection and retry.</p>
        <Button onClick={() => void retryDevices()} data-testid="button-retry-devices">Retry</Button>
        <Button variant="outline" onClick={logManually} data-testid="button-health-log-manually">Log manually</Button>
        <LogActivityDialog open={logOpen} onOpenChange={setLogOpen} />
      </div>
    );
  }

  const platform = Capacitor.getPlatform();
  const isIOS = platform === 'ios';
  const isHuawei = providerName === 'huawei_health';
  const displayName = isIOS ? 'Apple Health' : isHuawei ? 'Huawei Health' : 'Health Connect';
  const Icon = isIOS ? Smartphone : Activity;
  const description = isIOS
    ? 'Sync steps, calories and workouts from Apple Health'
    : isHuawei
      ? 'Connect Huawei Health on a supported device'
      : 'Sync fitness data from Health Connect';

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold">Health Tracking</h2>
        <p className="text-muted-foreground">
          Bring your activity into FayaFlex—sync a supported source or log it manually.
        </p>
      </div>
      <div className="rounded-md bg-muted p-4 space-y-2" data-testid="health-sync-guidance">
        <Button variant="outline" size="sm" onClick={logManually} data-testid="button-health-log-manually">Log activity manually</Button>
        <details className="space-y-2">
          <summary className="cursor-pointer rounded-sm text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            Learn more
          </summary>
          <p className="text-sm text-muted-foreground">
            On the mobile app, native health data is checked when FayaFlex opens or returns to the foreground,
            then about every minute while it stays active. Keep FayaFlex open to sync; closed-app background
            syncing is not supported by this flow. Garmin direct sync is separate — use Sync Now below.
          </p>
          <p className="text-xs text-muted-foreground">The recorded sync check time does not mean new activity was found.</p>
        </details>
      </div>

      {/* Native health section (iOS / Android / Huawei) */}
      {healthCheckPending ? (
        <p className="text-sm text-muted-foreground" role="status">Checking native health availability…</p>
      ) : !isNativePlatform ? (
        <Card data-testid="card-native-not-available">
          <CardHeader>
            <CardTitle>Native Health Integration</CardTitle>
            <CardDescription>
              Apple Health and Health Connect require the FayaFlex mobile app
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
               Download the FayaFlex mobile app to sync Apple Health or Health Connect while the app is open.
               Garmin direct sync and manual logging are available on the web.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card data-testid="card-native-health">
          {isIOS && (
            <div
              className="flex items-center gap-2 px-4 py-2 rounded-t-lg bg-primary/10 border-b border-primary/20"
              data-testid="banner-healthkit-disclosure"
            >
              <Heart className="h-4 w-4 text-primary shrink-0" />
              <p className="text-xs font-medium text-primary">
                This app uses Apple HealthKit to read your fitness data
              </p>
              <Link href="/health-data" className="ml-auto text-xs text-primary underline shrink-0" data-testid="link-healthkit-learn-more">
                Learn more
              </Link>
            </div>
          )}
          <CardHeader>
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <Icon className="h-8 w-8 text-primary" />
                <div>
                  <CardTitle>{displayName}</CardTitle>
                  <CardDescription>{description}</CardDescription>
                </div>
              </div>
              {isConnected ? (
                <Badge className="gap-1" data-testid="badge-native-connected">
                  <CheckCircle className="h-3 w-3" />
                  Connected
                </Badge>
              ) : (
                <Badge variant="outline" className="gap-1" data-testid="badge-native-disconnected">
                  <XCircle className="h-3 w-3" />
                  Not Connected
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {!nativeAvailable ? (
              <div className="rounded-md bg-muted p-4 space-y-3">
                <p className="text-sm text-muted-foreground">
                  {healthCheckFailed
                    ? 'Health availability could not be checked. Retry or log activity manually.'
                    : isIOS
                    ? 'Apple Health is not available on this device.'
                    : isHuawei
                      ? 'Huawei Health Kit integration requires HMS Core SDK setup.'
                      : 'Health Connect is unavailable or may need installation. Check your device health settings; on newer Android versions it may already be built in.'}
                </p>
                {isHuawei && (
                  <div className="text-sm space-y-2">
                    <p className="font-medium">To enable Huawei Health:</p>
                    <ol className="list-decimal list-inside space-y-1 text-muted-foreground ml-2">
                      <li>Install Huawei Health app from AppGallery</li>
                      <li>Enable HMS Core on your device</li>
                      <li>Developer: Configure HMS Health Kit SDK</li>
                    </ol>
                  </div>
                )}
                {!isHuawei && <Button variant="outline" size="sm" onClick={() => void checkNativeHealth()} data-testid="button-recheck-health">Check again</Button>}
                {!isIOS && !isHuawei && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    onClick={handleInstallHealthConnect}
                    data-testid="button-install-health-connect"
                  >
                    Install Health Connect
                  </Button>
                )}
              </div>
            ) : (
              <>
                {isConnected && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <RefreshCw className="h-4 w-4" />
                    <span data-testid="text-native-last-sync">
                      Last recorded sync check: {formatHealthLastSync(getDeviceConnection()?.lastSyncAt ?? null)}
                    </span>
                  </div>
                )}
                {((connectNativeMutation.isError && !syncMutation.isSuccess) || syncMutation.isError) && (
                  <p className="text-sm text-destructive" role="alert">The last attempt failed; this is not a no-data result. Review permissions in Settings, then retry below or log activity manually.</p>
                )}
                {(syncMutation.data?.outcome === 'no_new_data' || (!syncMutation.isPending && !syncMutation.isError && !syncMutation.isSuccess && connectNativeMutation.data?.outcome === 'no_new_data')) && (
                  <p className="text-sm text-muted-foreground" role="status">No new data returned. It may already be synced. Check health-app sharing permissions and sync your device with its health app, then retry.</p>
                )}

                {(connectNativeMutation.isError || syncMutation.isError ||
                  (syncMutation.data ?? connectNativeMutation.data)?.outcome === 'no_new_data') && (
                  <Button variant="outline" onClick={logManually} data-testid="button-health-recovery-manual">Log manually instead</Button>
                )}
                <div className="flex gap-2 flex-wrap">
                  {!isConnected ? (
                    <Button
                      onClick={() => connectNativeMutation.mutate()}
                      disabled={connectNativeMutation.isPending || syncMutation.isPending}
                      data-testid="button-connect-native"
                    >
                      {connectNativeMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {connectNativeMutation.isError ? 'Retry connection' : `Connect ${displayName}`}
                    </Button>
                  ) : (
                    <>
                      <Button
                        onClick={() => syncMutation.mutate()}
                        disabled={syncMutation.isPending || connectNativeMutation.isPending}
                        data-testid="button-sync-native"
                      >
                        {syncMutation.isPending ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="mr-2 h-4 w-4" />
                        )}
                        {syncMutation.isError || syncMutation.data?.outcome === 'no_new_data' ? 'Retry Sync' : 'Sync Now'}
                      </Button>
                      <Button
                        onClick={() => disconnectMutation.mutate()}
                        disabled={disconnectMutation.isPending}
                        variant="outline"
                        data-testid="button-disconnect-native"
                      >
                        Disconnect
                      </Button>
                    </>
                  )}
                  <Button onClick={handleOpenSettings} variant="outline" data-testid="button-open-settings">
                    <Settings className="mr-2 h-4 w-4" />
                    {providerName === 'apple_health' ? 'Open Health' : 'Permissions / Settings'}
                  </Button>
                </div>
                {providerName === 'apple_health' && (
                  <p className="text-xs text-muted-foreground" data-testid="text-apple-health-permission-steps">
                    If FayaFlex has never asked for Health access on this iPhone, Apple's permission screen appears; choose <strong>Turn On All</strong>. Otherwise the Health app opens: tap your profile picture (top right), then <strong>Apps</strong> → <strong>FayaFlex</strong> → <strong>Turn On All</strong>.
                  </p>
                )}

                {isConnected && (
                  <div className="rounded-md bg-muted p-4 space-y-2">
                    <h4 className="font-medium text-sm">How it works:</h4>
                    <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
                      {isIOS ? (
                        <>
                          <li>FayaFlex uses Apple HealthKit to read your daily steps and calories</li>
                          <li>Connected data is uploaded when FayaFlex syncs while open; you can also tap "Sync Now"</li>
                          <li>Apple Health does not reveal read-permission status; no data does not prove access was denied</li>
                        </>
                      ) : (
                        <>
                          <li>FayaFlex reads your daily steps and calories from {displayName}</li>
                          <li>Connected data is uploaded while FayaFlex is open; tap "Sync Now" to retry an update</li>
                        </>
                      )}
                      <li>Connecting imports up to 30 days; automatic foreground checks cover 7 days, with today's data checked while active</li>
                      <li>Later manual syncs read from the last recorded sync check with a one-day overlap</li>
                    </ul>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Garmin Connect card — always visible on all platforms */}
      <GarminCard
        userId={currentUser?.id}
        devices={devices}
        isNative={isNativePlatform}
        nativeProviderName={providerName}
      />

      {/* Health Data Disclosure */}
      {isNativePlatform && (
        <Card data-testid="card-health-data-disclosure">
          <CardHeader className="pb-2 pt-4">
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-primary" />
              <CardTitle className="text-base font-semibold">
                {isIOS ? 'Apple HealthKit — Health Data Access' : 'Health Data We Access'}
              </CardTitle>
            </div>
            {isIOS && (
              <CardDescription className="mt-1">
                 FayaFlex uses Apple HealthKit APIs to read your fitness data. Once connected, data is uploaded during sync while the app is open or when you tap Sync Now.
              </CardDescription>
            )}
          </CardHeader>
          <CardContent className="pt-0 pb-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary" className="gap-1 text-xs">
                <Footprints className="h-3 w-3" /> Steps
              </Badge>
              <Badge variant="secondary" className="gap-1 text-xs">
                <Flame className="h-3 w-3" /> Active Calories
              </Badge>
              <Badge variant="secondary" className="gap-1 text-xs">
                <Dumbbell className="h-3 w-3" /> Workouts
              </Badge>
              <Badge variant="secondary" className="gap-1 text-xs">
                <MapPin className="h-3 w-3" /> Distance
              </Badge>
              <Badge variant="secondary" className="gap-1 text-xs">
                <Heart className="h-3 w-3" /> Heart Rate
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Your health data is used only to calculate fitness scores and team leaderboard rankings. We never sell or share your data with third parties.
            </p>
            <div className="flex gap-4">
              <Link href="/health-data" data-testid="link-health-data-details">
                <Button variant="outline" size="sm">
                  <Info className="mr-1 h-3 w-3" />
                  Health Data Details
                </Button>
              </Link>
              <Link href="/privacy" data-testid="link-health-privacy">
                <Button variant="ghost" size="sm">
                  Privacy Policy
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      )}
      <LogActivityDialog open={logOpen} onOpenChange={setLogOpen} />
    </div>
  );
}
