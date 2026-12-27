import { useEffect, useRef, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { healthService } from '@/lib/healthService';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { useAuth } from '@/hooks/use-auth';
import { createAutoHealthReporter, healthFailureReason, HealthJourneyError, readHealthSyncOutcome } from '@/lib/health-journey';
import type { HealthProvider } from '@/lib/health-journey';
import { beginSyncStatus, clearSyncStatus, type SyncOutcome } from '@/lib/sync-status';
import { clearHealthPermissionSnooze, requestHealthPermissionPrompt } from '@/lib/health-permission-prompt';

const FULL_SYNC_COOLDOWN_MS  = 5 * 60 * 1000; // 5 min between full 7-day syncs
const TODAY_POLL_INTERVAL_MS = 60 * 1000;      // poll today's data every 60 seconds
const LAST_FULL_SYNC_KEY     = 'ufc_last_auto_sync';

export function useAutoHealthSync() {
  const { user } = useAuth();
  const isFullSyncingRef  = useRef(false);
  const isTodaySyncingRef = useRef(false);
  const todayIntervalRef  = useRef<ReturnType<typeof setInterval> | null>(null);
  const appActiveRef      = useRef(true);
  const reportOutcomeRef  = useRef(createAutoHealthReporter());
  const fullSyncRef       = useRef<null | (() => Promise<void>)>(null);
  useEffect(() => {
    const account = user?.id;
    return () => { if (account) clearSyncStatus(account); };
  }, [user?.id]);

  // ── helpers ────────────────────────────────────────────────────────────────

  const getProvider = useCallback(async () => {
    const isAvailable = await healthService.isAvailable();
    if (!isAvailable) return null;
    return healthService.getProviderName();
  }, []);

  // Once access is back on, run a full sync straight away (skip the cooldown).
  const retryAfterPermission = useCallback(() => {
    try { localStorage.removeItem(LAST_FULL_SYNC_KEY); } catch { /* Storage is optional. */ }
    void fullSyncRef.current?.();
  }, []);

  const askForPermission = useCallback((provider: HealthProvider, reason: 'revoked' | 'no_data') => {
    if (provider !== 'apple_health' && provider !== 'android_health' && provider !== 'huawei_health') return;
    requestHealthPermissionPrompt({ provider, reason, retry: retryAfterPermission });
  }, [retryAfterPermission]);

  const invalidateTodayQueries = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['/api/devices'] });
    queryClient.invalidateQueries({ queryKey: ['/api/activities'] });
    queryClient.invalidateQueries({ queryKey: ['/api/activation/progress'] });
    queryClient.invalidateQueries({ queryKey: ['/api/dashboard/stats'] });
    queryClient.invalidateQueries({ queryKey: ['/api/progress/chart'] });
    queryClient.invalidateQueries({ queryKey: ['/api/stats/daily-breakdown'] });
    queryClient.invalidateQueries({ queryKey: ['/api/goals/suggested'] });
  }, []);

  // ── Today-only sync (runs every 60 s while active) ─────────────────────────

  const performTodaySync = useCallback(async () => {
    if (!Capacitor.isNativePlatform() || !user || !appActiveRef.current) return;
    if (isTodaySyncingRef.current || isFullSyncingRef.current) return;

    let attemptedProvider: HealthProvider | null = null;
    let stage: 'read_failed' | 'upload_failed' = 'read_failed';
    let finishStatus: (outcome: SyncOutcome) => void = () => {};
    try {
      isTodaySyncingRef.current = true;

      const provider = await getProvider();
      if (!provider) return;
      attemptedProvider = provider;
      finishStatus = beginSyncStatus(user.id, provider);
      if (provider === 'android_health' && !(await healthService.checkPermissions())) {
        askForPermission(provider, 'revoked');
        throw new HealthJourneyError('permission_unavailable', 'Health Connect access could not be confirmed.');
      }

      // Query only today
      const endDate   = new Date();
      const startDate = new Date();
      startDate.setHours(0, 0, 0, 0); // midnight today

      const [healthData, detailedWorkouts] = await Promise.all([
        healthService.getHealthData(startDate, endDate, (user as any)?.bmr),
        healthService.getDetailedWorkouts(1).catch(() => [] as any[]),
      ]);

      if (!appActiveRef.current) return;
      if (healthData.length === 0 && detailedWorkouts.length === 0) {
        finishStatus('no_new_data');
        reportOutcomeRef.current(provider, 'no_new_data');
        return;
      }
      clearHealthPermissionSnooze(provider);

      stage = 'upload_failed';
      const syncResponse = await apiRequest('POST', '/api/devices/sync', {
        provider,
        activities: healthData,
        workouts: detailedWorkouts,
      });

      const outcome = await readHealthSyncOutcome(syncResponse);
      finishStatus(outcome);
      reportOutcomeRef.current(provider, outcome);
      invalidateTodayQueries();
    } catch (error) {
      finishStatus('failed');
      if (attemptedProvider) {
        reportOutcomeRef.current(attemptedProvider, 'failed', error instanceof HealthJourneyError ? healthFailureReason(error) : stage);
      }
    } finally {
      finishStatus('interrupted');
      isTodaySyncingRef.current = false;
    }
  }, [user, getProvider, invalidateTodayQueries, askForPermission]);

  // ── Full 7-day sync (runs on load + foreground resume, 5-min cooldown) ─────

  const performFullSync = useCallback(async () => {
    if (!Capacitor.isNativePlatform() || !user || !appActiveRef.current) return;
    if (isFullSyncingRef.current || isTodaySyncingRef.current) return;

    let lastSyncTime: string | null = null;
    try { lastSyncTime = localStorage.getItem(LAST_FULL_SYNC_KEY); } catch { /* Sync can run without storage. */ }
    if (lastSyncTime) {
      const elapsed = Date.now() - parseInt(lastSyncTime, 10);
      if (elapsed < FULL_SYNC_COOLDOWN_MS) {
        return;
      }
    }

    let attemptedProvider: HealthProvider | null = null;
    let stage: 'read_failed' | 'upload_failed' = 'read_failed';
    let finishStatus: (outcome: SyncOutcome) => void = () => {};
    const rememberFullSync = () => {
      try { localStorage.setItem(LAST_FULL_SYNC_KEY, Date.now().toString()); } catch { /* Storage is optional. */ }
    };
    try {
      isFullSyncingRef.current = true;

      const provider = await getProvider();
      if (!provider) return;
      attemptedProvider = provider;
      finishStatus = beginSyncStatus(user.id, provider);
      if (provider === 'android_health' && !(await healthService.checkPermissions())) {
        askForPermission(provider, 'revoked');
        throw new HealthJourneyError('permission_unavailable', 'Health Connect access could not be confirmed.');
      }

      const endDate   = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 7);

      const [healthData, detailedWorkouts] = await Promise.all([
        healthService.getHealthData(startDate, endDate, (user as any)?.bmr),
        healthService.getDetailedWorkouts(7).catch(() => [] as any[]),
      ]);

      if (!appActiveRef.current) return;
      if (healthData.length === 0 && detailedWorkouts.length === 0) {
        finishStatus('no_new_data');
        reportOutcomeRef.current(provider, 'no_new_data');
        rememberFullSync();
        // An iPhone records steps by itself, so a whole week with nothing at all
        // usually means Health access was turned off. Apple does not let apps
        // check this directly, so we ask rather than state it as fact.
        if (provider === 'apple_health') askForPermission(provider, 'no_data');
        return;
      }
      clearHealthPermissionSnooze(provider);

      stage = 'upload_failed';
      const syncResponse = await apiRequest('POST', '/api/devices/sync', {
        provider,
        activities: healthData,
        workouts: detailedWorkouts,
      });

      const outcome = await readHealthSyncOutcome(syncResponse);
      finishStatus(outcome);
      reportOutcomeRef.current(provider, outcome);
      rememberFullSync();
      invalidateTodayQueries();

    } catch (error) {
      finishStatus('failed');
      if (attemptedProvider) {
        reportOutcomeRef.current(attemptedProvider, 'failed', error instanceof HealthJourneyError ? healthFailureReason(error) : stage);
      }
    } finally {
      finishStatus('interrupted');
      isFullSyncingRef.current = false;
    }
  }, [user, getProvider, invalidateTodayQueries, askForPermission]);
  fullSyncRef.current = performFullSync;

  // ── Interval management ────────────────────────────────────────────────────

  const startTodayPolling = useCallback(() => {
    if (todayIntervalRef.current || !appActiveRef.current || !user) return;
    todayIntervalRef.current = setInterval(performTodaySync, TODAY_POLL_INTERVAL_MS);
  }, [performTodaySync, user]);

  const stopTodayPolling = useCallback(() => {
    if (todayIntervalRef.current) {
      clearInterval(todayIntervalRef.current);
      todayIntervalRef.current = null;
    }
  }, []);

  // ── Effect: wires everything together ──────────────────────────────────────

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !user) return;
    let disposed = false;

    // Initial load: full sync + first today-sync, then start polling
    const initialTimeout = setTimeout(async () => {
      if (disposed) return;
      await performFullSync();
      if (disposed) return;
      await performTodaySync();
      if (disposed) return;
      startTodayPolling();
    }, 2000);

    // Foreground / background transitions
    let appStateListener: any;
    const setupListener = async () => {
      try {
        appStateListener = await App.addListener('appStateChange', (state) => {
          appActiveRef.current = state.isActive;
          if (state.isActive) {
            performFullSync();
            performTodaySync();
            startTodayPolling();
          } else {
            stopTodayPolling();
          }
        });
        if (disposed) appStateListener.remove();
      } catch (error) {
        // No outcome is reported: a lifecycle-listener error is not a sync attempt.
      }
    };

    setupListener();

    return () => {
      disposed = true;
      clearTimeout(initialTimeout);
      stopTodayPolling();
      if (appStateListener) appStateListener.remove();
    };
  }, [performFullSync, performTodaySync, startTodayPolling, stopTodayPolling]);

  return { syncNow: performFullSync, syncToday: performTodaySync };
}
