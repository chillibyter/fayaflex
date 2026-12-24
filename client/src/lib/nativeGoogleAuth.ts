type GooglePlugin = {
  initialize(options: { clientId: string; scopes: string[]; grantOfflineAccess: boolean }): Promise<unknown>;
  signIn(options: { scopes: string[]; serverClientId: string }): Promise<any>;
};

export async function signInWithNativeGoogle(
  configuredClientId: string | undefined,
  platform: string,
  loadPlugin: () => Promise<GooglePlugin> = async () =>
    (await import("@southdevs/capacitor-google-auth")).GoogleAuth as GooglePlugin,
) {
  const clientId = configuredClientId?.trim();
  // An empty ID crashes older Android plugin builds before JS can catch it.
  if (!clientId || !/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    throw new Error("Google sign-in is not configured. Please sign in with your email and password for now.");
  }
  const plugin = await loadPlugin();
  if (platform === "android") {
    // Do not proceed to signIn after an initialization rejection.
    await plugin.initialize({
      clientId,
      scopes: ["profile", "email"],
      grantOfflineAccess: false,
    });
  }
  // iOS initializes from its plist; its patched signIn requires serverClientId.
  return plugin.signIn({ scopes: ["profile", "email"], serverClientId: clientId });
}
