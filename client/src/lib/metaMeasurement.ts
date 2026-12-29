import { Capacitor, registerPlugin } from '@capacitor/core';

export type MeasurementStatus = { configured: boolean; enabled: boolean; blocked: boolean };
type Conversion = 'registration' | 'tutorial';
interface NativeMeasurement {
  start(): Promise<MeasurementStatus>;
  status(): Promise<MeasurementStatus>;
  change(choice: { enabled: boolean }): Promise<MeasurementStatus>;
  record(options: { event: Conversion }): Promise<void>;
}
const name = 'MetaMeasurement';
const native = registerPlugin<NativeMeasurement>(name);

// The remote app is also used by older binaries. Never substitute a web pixel.
export function measurementBridge(platform: Pick<typeof Capacitor, "isNativePlatform" | "isPluginAvailable"> = Capacitor, plugin = native) {
  const supported = () => platform.isNativePlatform() && platform.isPluginAvailable(name);
  const warn = () => console.warn('Native ad measurement unavailable');
  return {
    supported,
    async start() {
      if (!supported()) return;
      try {
        if (!(await plugin.start()).configured) warn();
      } catch { warn(); }
    },
    async status() { return supported() ? plugin.status() : null; },
    async change(enabled: boolean) { return supported() ? plugin.change({ enabled }) : null; },
    async record(event: Conversion) {
      if (!supported() || (event !== 'registration' && event !== 'tutorial')) return;
      try {
        const state = await plugin.status();
        if (state.configured && state.enabled && !state.blocked) await plugin.record({ event });
      } catch { warn(); }
    },
  };
}
export const metaMeasurement = measurementBridge();
