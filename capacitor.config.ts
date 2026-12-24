import { GOOGLE_WEB_CLIENT_ID } from "./shared/googleOAuth";
import type { CapacitorConfig } from '@capacitor/cli';

// A Web OAuth client ID, not the iOS client ID. No guessed fallback.
const googleWebClientId = process.env.VITE_GOOGLE_CLIENT_ID?.trim()
  || process.env.GOOGLE_CLIENT_ID?.trim()
  || GOOGLE_WEB_CLIENT_ID;

const config: CapacitorConfig = {
  appId: 'com.fayaflex.app',
  appName: 'FayaFlex',
  webDir: 'empty-web-dir',
  server: {
    url: 'https://fayaflex.com',
    androidScheme: 'https',
    iosScheme: 'capacitor',
    // Allow requests to fayaflex.com from native apps
    allowNavigation: ['*.fayaflex.com'],
  },
  ios: {
    contentInset: 'automatic',
    // Enable native HTTP to bypass WebView CORS issues
    limitsNavigationsToAppBoundDomains: false,
  },
  android: {
    backgroundColor: '#08AE7D',
  },
  plugins: {
    CapacitorHttp: {
      // Route fetch/XHR through native code to bypass CORS
      enabled: true,
    },
    SplashScreen: {
      launchShowDuration: 0,
      launchAutoHide: false,
      backgroundColor: "#10A37F",
      androidSplashResourceName: "fayaflex_launch",
      androidScaleType: "FIT_CENTER",
      showSpinner: true,
      androidSpinnerStyle: "large",
      iosSpinnerStyle: "small",
      spinnerColor: "#FFFFFF",
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      style: 'dark',
      backgroundColor: '#0f172a',
    },
    Camera: {
      permissions: ['camera', 'photos'],
    },
    GoogleAuth: {
      scopes: ['profile', 'email'],
      // iOS client ID from Google Cloud Console (matches the reversed URL
      // scheme + GIDClientID we set in ios/App/App/Info.plist).
      iosClientId: '389653262932-j2dt5jj7emlf972jtqqv8t6i5jdrt7oe.apps.googleusercontent.com',
      // Android's plugin reads clientId; iOS reads serverClientId.
      clientId: googleWebClientId,
      serverClientId: googleWebClientId,
      forceCodeForRefreshToken: false,
    },
  },
};

export default config;
