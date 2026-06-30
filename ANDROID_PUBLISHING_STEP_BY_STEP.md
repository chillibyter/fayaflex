# FayaFlex — Android (Google Play) Publishing Guide

Step-by-step guide to publish **FayaFlex** to the Google Play Store.

> **Key facts for this app**
> - **App name:** FayaFlex
> - **Package name (applicationId):** `com.FayaFlex.App` — this is permanent once published and is **case-sensitive**.
> - **Current version:** versionCode `1`, versionName `1.0`
> - **App type:** The Android app is a thin Capacitor shell that loads the live website at **https://fayaflex.com**.

---

## Most important thing to understand first

Because the native app just loads `https://fayaflex.com`, there are **two very different kinds of "update":**

| What changed | What you do | Need a new AAB? | Need Play review? |
|---|---|---|---|
| Website content / features / bug fixes (HTML, React, server) | Just **Publish the website** on Replit | ❌ No | ❌ No |
| Native shell: app icon, splash, plugins, permissions, version, Android config | **Rebuild the AAB** and upload to Play | ✅ Yes | ✅ Yes |

So most day-to-day changes go live instantly by republishing the website. You only repeat this Play Store process when something in the native `android/` project changes.

---

## PHASE 1: One-time setup

### 1.1 Install Android Studio
1. Download from https://developer.android.com/studio
2. Run the installer and accept: Android SDK, Android Virtual Device, all licenses.

### 1.2 Create a Google Play Console account
1. Go to https://play.google.com/console
2. Sign up and pay the **$25 one-time** registration fee.
3. Fill in developer name, contact email, phone; accept the Developer Distribution Agreement.

### 1.3 Get the project onto your computer
You already have the repo on your Mac at `FitScoreSync-2`. Make sure it's up to date:
```bash
cd /Users/lanyardmyakayaka/FitScoreSync-2
git pull
npm install
```

---

## PHASE 2: Build the signed app bundle (AAB)

### 2.1 Sync the web build into the native project
From the project root:
```bash
npm run build        # build the web app
npx cap sync android # copy web assets + plugins into android/
```

### 2.2 Open the Android project
1. Launch Android Studio → **Open**.
2. Select the **`android`** folder inside the project (not the project root).
3. Wait for Gradle sync to finish.

### 2.3 Verify configuration
Open `android/app/build.gradle` and confirm:
```gradle
defaultConfig {
    applicationId "com.FayaFlex.App"
    versionCode 1
    versionName "1.0"
}
```

### 2.4 Create your signing key (do this ONCE — it is permanent)
> ⚠️ This keystore is **permanent**. If you lose it, you can **never update the app again** under the same listing. Back it up in multiple safe places.

1. **Build → Generate Signed Bundle / APK**
2. Choose **Android App Bundle** → **Next**
3. Click **Create new…** and fill in:
   - **Key store path:** save as `fayaflex-release-key.jks` somewhere safe
   - **Key store password:** strong password — write it down
   - **Alias:** `fayaflex`
   - **Key password:** write it down
   - **Validity:** 25 years
   - Name / Organization / City / Country — fill in your details
4. Click **OK**.
5. **Back up `fayaflex-release-key.jks` and both passwords** (USB drive + cloud + password manager).

### 2.5 Build the AAB
1. Back on the signing screen, confirm the keystore is filled in → **Next**.
2. Select the **release** build variant → **Finish**.
3. When the build completes, click **locate** to find the file:
   ```
   android/app/release/app-release.aab
   ```
This single `.aab` is what you upload to Google Play.

> **Recommended:** keep **Google Play App Signing** enabled (default). Google manages the final signing key; your upload key (above) stays your responsibility.

---

## PHASE 3: Create the app in Play Console

### 3.1 Create the app
1. https://play.google.com/console → **Create app**
2. Fill in:
   - **App name:** FayaFlex
   - **Default language:** English (United States)
   - **App or Game:** App
   - **Free or Paid:** Free
3. Accept the declarations → **Create app**.

### 3.2 Store listing
Go to **Grow → Store presence → Main store listing**:
- **Short description (≤80 chars):**
  `Team fitness competition tracker. Log workouts, compete monthly, win together.`
- **Full description:** describe FayaFlex — team-based fitness tracking, monthly challenges, real-time leaderboards, activity logging with evidence, social reactions/comments, stakes/challenges, goal journeys, dark mode.
- **App icon:** 512×512 PNG (no transparency)
- **Feature graphic:** 1024×500 PNG/JPEG
- **Phone screenshots:** 2–8 images, e.g. 1080×1920 (Home, Leaderboard, Activity logging, Stakes, Profile)

### 3.3 App content (Policy → App content)
Complete each section:
- **Privacy policy:** a public URL (e.g. `https://fayaflex.com/privacy`)
- **App access:** if login is required, provide **test credentials** so reviewers can sign in (create a demo account).
- **Ads:** declare whether the app shows ads (No, unless you added them).
- **Content rating:** start questionnaire → category **Health & Fitness** → answer honestly (note users **can communicate** via comments/reactions).
- **Target audience:** choose age groups (typically 13+); "designed for children" → No.
- **Data safety:** declare what `fayaflex.com` collects — name, email, photos (evidence), fitness data; encrypted in transit; users can request deletion.
- **Health apps declaration:** if your store listing/features mention health data (Apple Health / Health Connect), complete the **Health apps** form and declaration.

### 3.4 Permissions note (Health Connect)
This app integrates **Android Health Connect**. Google requires a declaration explaining how you use health/fitness data. Be ready to:
- Justify each health permission requested.
- Link to your privacy policy describing health-data handling.
Without this, releases using Health Connect permissions can be rejected.

---

## PHASE 4: Release

### 4.1 Upload the build
1. **Release → Production → Create new release**
2. Keep **Google Play App Signing** enabled.
3. **Upload** `app-release.aab`.
4. **Release name:** `1.0` (auto-filled from versionName)
5. **Release notes:** e.g.
   ```
   Initial release of FayaFlex — team fitness tracking and monthly challenges.
   ```

### 4.2 Roll out
1. **Next → Save**, then review the release.
2. Resolve any red/orange items on the dashboard until everything is green.
3. **Start rollout to Production** → confirm.

### 4.3 Review
- First review usually takes **a few days to ~1 week** (sometimes longer for new accounts and health apps).
- You'll get email updates. If approved, the app goes live automatically at:
  `https://play.google.com/store/apps/details?id=com.FayaFlex.App`

> **Tip:** Consider using **Internal testing** first (same upload flow, near-instant access for up to 100 testers) to verify the AAB on real devices before going to Production.

---

## Updating the app later (native changes only)

When you change something native (icon, plugin, permissions, etc.):

1. Bump the version in `android/app/build.gradle`:
   ```gradle
   versionCode 2       // must increase every upload
   versionName "1.1"
   ```
2. `npm run build && npx cap sync android`
3. **Build → Generate Signed Bundle / APK** → use the **same keystore**.
4. Play Console → **Production → Create new release** → upload the new AAB → roll out.

Remember: if the change is only in the **website**, you do **not** do any of this — just republish the site.

---

## Pre-submission checklist

**Build**
- [ ] `npm run build && npx cap sync android` run before building
- [ ] `applicationId` = `com.FayaFlex.App`
- [ ] versionCode increased (for updates)
- [ ] Signed with release keystore; **keystore backed up**

**Listing**
- [ ] App icon 512×512, feature graphic 1024×500, ≥2 screenshots
- [ ] Short + full description
- [ ] Privacy policy URL live and reachable

**Policy**
- [ ] Content rating completed
- [ ] Data safety form completed
- [ ] Health Connect / health-data declaration completed
- [ ] Reviewer test login provided (if sign-in required)

---

## Troubleshooting

- **Gradle sync fails:** File → Invalidate Caches → Invalidate and Restart.
- **"You need to use a different version code":** increase `versionCode` (each upload must be higher than the last).
- **"Upload key / signing" errors:** keep Google Play App Signing on; upload with the same upload keystore each time.
- **Native build (Kotlin/Health Connect) errors:** the `android/build.gradle` resolution fixes and the `patches/capacitor-health+7.1.0.patch` must be present — run `npm install` (which runs `patch-package`) before building.
