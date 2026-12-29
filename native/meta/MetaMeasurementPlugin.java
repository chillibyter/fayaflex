package com.FayaFlex.App;

import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import com.facebook.FacebookSdk;
import com.facebook.appevents.AppEventsConstants;
import com.facebook.appevents.AppEventsLogger;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "MetaMeasurement")
public final class MetaMeasurementPlugin extends Plugin {
    private static final String KEY = "allowed";
    private AppEventsLogger logger;
    private boolean active, prompting, started;

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences("fx_meta_measurement", Context.MODE_PRIVATE);
    }
    private boolean configured() {
        return getContext().getString(R.string.fx_meta_token).matches("[a-zA-Z0-9_-]{16,128}");
    }
    private boolean enabled() {
        return configured() && preferences().getBoolean(KEY, false);
    }
    private void report(PluginCall call) {
        JSObject result = new JSObject();
        result.put("configured", configured());
        result.put("enabled", enabled());
        result.put("blocked", false);
        call.resolve(result);
    }
    private void choose(boolean allow, PluginCall call) {
        prompting = false;
        preferences().edit().putBoolean(KEY, allow).apply();
        if (!allow) active = false;
        if (allow && !activate()) { call.reject("Meta initialization failed"); return; }
        report(call);
    }
    private void prompt(PluginCall call) {
        if (prompting || getActivity().isFinishing()) { report(call); return; }
        prompting = true;
        new AlertDialog.Builder(getActivity())
            .setTitle("Allow Meta ad measurement?")
            .setMessage("FayaFlex can share app opens, registration and tutorial completion with Meta, along with device and network information, to measure ads. No health or workout data. Optional on this device. Change this in Privacy Policy.")
            .setNegativeButton("Don't allow", (d, w) -> choose(false, call))
            .setPositiveButton("Allow", (d, w) -> choose(true, call))
            .setOnCancelListener(d -> choose(false, call)).show();
    }
    @PluginMethod public void start(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!configured() || started) { report(call); return; }
            started = true;
            if (!preferences().contains(KEY)) { prompt(call); return; }
            if (enabled() && !activate()) { call.reject("Meta initialization failed"); return; }
            report(call);
        });
    }
    @PluginMethod public void status(PluginCall call) { report(call); }
    @PluginMethod public void change(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            Boolean allow = call.getBoolean("enabled");
            if (allow == null || !configured()) { call.reject("Invalid choice or configuration"); return; }
            if (allow && !enabled()) prompt(call); else choose(allow, call);
        });
    }
    @SuppressWarnings("deprecation")
    private boolean activate() {
        if (!enabled() || active) return active;
        try {
            if (logger == null) {
                // The SDK's default startup provider is removed in the manifest.
                FacebookSdk.sdkInitialize(getContext().getApplicationContext());
                FacebookSdk.fullyInitialize();
                FacebookSdk.setAutoLogAppEventsEnabled(false);
                FacebookSdk.setAdvertiserIDCollectionEnabled(false);
                AppEventsLogger.activateApp(getActivity().getApplication());
                logger = AppEventsLogger.newLogger(getContext());
            }
            if (!FacebookSdk.getAutoLogAppEventsEnabled()) {
                logger.logEvent(AppEventsConstants.EVENT_NAME_ACTIVATED_APP);
                logger.flush();
            }
            active = true;
            return true;
        } catch (RuntimeException e) {
            android.util.Log.w("FayaFlex", "Meta measurement unavailable");
            return false;
        }
    }
    @Override protected void handleOnStop() { active = false; }
    @Override protected void handleOnResume() { if (started && enabled()) activate(); }
    @PluginMethod public void record(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!active || !enabled() || logger == null) { call.resolve(); return; }
            String event = call.getString("event");
            try {
                if ("registration".equals(event)) logger.logEvent(AppEventsConstants.EVENT_NAME_COMPLETED_REGISTRATION);
                else if ("tutorial".equals(event)) logger.logEvent(AppEventsConstants.EVENT_NAME_COMPLETED_TUTORIAL);
                else { call.reject("Unsupported event"); return; }
                call.resolve();
            } catch (RuntimeException e) { call.reject("Measurement unavailable"); }
        });
    }
}
