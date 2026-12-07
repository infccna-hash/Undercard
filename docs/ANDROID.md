# Undercard for Android

The Android app is a **Trusted Web Activity** (TWA): a small native shell that opens the live site, `https://undercard.duckdns.org`, full screen in Chrome. Players get a home-screen icon, a splash screen, no browser bar, and the same login, data and push notifications as the web. Because it runs the live site, every deploy updates the app too; you only rebuild the APK to change the icon, name, domain or version.

The site itself is also an installable **PWA** (`src/app/manifest.ts`, `public/sw.js`): Chrome offers "Install app", it opens full screen, and with no connection it shows `public/offline.html` instead of the browser's error page. The service worker only caches the offline page, icons and Next's hashed build files; pages and data always come from the network.

The Android project is in `android/`. It's built on GitHub Actions (`.github/workflows/android.yml`), so you don't need Android Studio.

## 0. Before you start: HTTPS

A TWA only works over HTTPS with a real certificate. Check that this works from your phone's browser before building anything:

```
https://undercard.duckdns.org/dashboard
```

(Reverse proxy such as Caddy or nginx with Let's Encrypt in front of `undercard.service` on port 3100.) Also set `NEXT_PUBLIC_SITE_URL=https://undercard.duckdns.org` in the site's environment so links in emails and push notifications point at the right place.

## 1. Try it on your phone (5 minutes)

1. On GitHub: **Actions → Android app → Run workflow** (leave the host empty: it defaults to `undercard.duckdns.org`; set a `TWA_HOST` repository variable or type another domain to override).
2. When it finishes, download the `undercard-android` artifact, unzip it, and copy the `.apk` to your phone. Open it and allow installing from this source.

This first build is signed with a throwaway key, so Android shows a thin address bar at the top. Steps 2 and 3 remove it.

## 2. Your own signing key (do this once, keep it forever)

Every update has to be signed with the same key. If you lose it you can never update the app again, so make one and back it up somewhere safe (not in the repo):

```bash
keytool -genkeypair -v -keystore undercard.jks -alias undercard -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 undercard.jks > undercard.jks.b64     # on macOS: base64 -i undercard.jks -o undercard.jks.b64
```

Add these repository **secrets** (GitHub → Settings → Secrets and variables → Actions → Secrets):

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the contents of `undercard.jks.b64` |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password you chose |
| `ANDROID_KEY_ALIAS` | `undercard` |
| `ANDROID_KEY_PASSWORD` | the key password (same as the keystore password if you pressed Enter) |

Run the workflow again. Its summary shows the key's **SHA-256 fingerprint**, which looks like `AB:CD:12:…` (32 pairs). You can also read it yourself:

```bash
keytool -list -v -keystore undercard.jks -alias undercard | grep SHA256
```

## 3. Let the site vouch for the app (removes the address bar)

The site serves `https://undercard.duckdns.org/.well-known/assetlinks.json` from the `ANDROID_CERT_SHA256` environment variable. On the server, add it to the service's environment, then restart:

```bash
sudo systemctl edit undercard.service
```

```ini
[Service]
Environment=ANDROID_CERT_SHA256=AB:CD:12:...your fingerprint...
```

```bash
sudo systemctl restart undercard.service
curl -s https://undercard.duckdns.org/.well-known/assetlinks.json
```

The `curl` should print a JSON list with `com.undercard.app` and your fingerprint (an empty `[]` means the variable isn't set or isn't a valid fingerprint). If the service reads an `EnvironmentFile` such as `.env.local` instead, add the line there. Make sure the reverse proxy passes `/.well-known/` through to the app (Let's Encrypt tools sometimes claim `/.well-known/acme-challenge/` only, which is fine).

Uninstall and reinstall the app: no more address bar. Google's checker should also say the link is valid: `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://undercard.duckdns.org&relation=delegate_permission/common.handle_all_urls`.

## 4. Google Play (optional, not set up)

Sideloading the APK works without any of this. For a Play Store listing you need:

1. A Google Play developer account (one-time **$25** fee) and the app created in the [Play Console](https://play.google.com/console).
2. A **privacy policy** URL. Undercard stores accounts, fights, chat and push subscriptions, so the policy has to say what is kept and how to delete an account. A page on the site such as `/privacy` works.
3. Upload the `.aab` from the workflow artifacts to an internal testing track first.
4. Play re-signs apps with its own key. Copy **Play's app signing key SHA-256** from *Test and release → App integrity* and add it to `ANDROID_CERT_SHA256` next to yours, comma-separated, then restart the service.
5. Store listing: name, short description, screenshots (from your phone), the 512×512 icon (`public/icon-512.png`), the content rating questionnaire and the Data safety form.

The app targets Android 16 (API 36), which Play requires for new apps and updates from 31 August 2026.

For each new release, push a tag like `android-v1.1.0` (or run the workflow with a new version). The version code goes up automatically with every run.

## Building without GitHub

With the Android SDK (API 36) and JDK 17 installed:

```bash
export ANDROID_KEYSTORE_FILE=$PWD/undercard.jks ANDROID_KEYSTORE_PASSWORD=... ANDROID_KEY_ALIAS=undercard
gradle -p android assembleRelease -PtwaHost=undercard.duckdns.org -PversionCode=2 -PversionName=1.0.1
# APK: android/app/build/outputs/apk/release/app-release.apk
```

## Notes

- Package name: `com.undercard.app`. Change `applicationId` in `android/app/build.gradle` and `ANDROID_PACKAGE` on the site together if you need another.
- Changing the domain means rebuilding the APK (the host is baked in) and serving `assetlinks.json` on the new domain.
- Push notifications: Android 13+ asks the player for permission the first time the site asks; they work as on the web once push keys (VAPID) are set.
- Phones without Chrome fall back to another browser that supports Trusted Web Activities, or a Custom Tab.
