import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { metaMeasurement, type MeasurementStatus } from '@/lib/metaMeasurement';

export default function AdMeasurementChoice() {
  const [state, setState] = useState<MeasurementStatus | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!metaMeasurement.supported()) return;
    const refresh = () => {
      if (!document.hidden) void metaMeasurement.status().then(s => {
        setState(s);
        setError(false);
      }).catch(() => setError(true));
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  if (!state?.configured && !error) return null;
  async function toggle() {
    if (!state || busy) return;
    setBusy(true);
    try {
      setState(await metaMeasurement.change(!state.enabled));
      setError(false);
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <section className="space-y-3 rounded-xl border p-5 bg-card">
    <h2 className="font-semibold">Meta ad measurement on this device</h2>
    <p className="text-sm text-muted-foreground">Optional. Share app opens, account creation and tutorial completion with Meta to measure ads. Device and network information may be included, never health or workout data.</p>
    {error && <p role="alert">Could not confirm your choice. Reopen this page to check.</p>}
    {state?.blocked ? <p className="text-sm">Off in iOS. To allow tracking, check Settings → Privacy &amp; Security → Tracking.</p> : state?.configured &&
      <Button variant="outline" disabled={busy} onClick={toggle}>{busy ? 'Checking…' : state.enabled ? 'Turn off ad measurement' : 'Allow ad measurement'}</Button>}
  </section>;
}
