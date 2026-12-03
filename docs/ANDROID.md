# Undercard for Android

The Android app is a **Trusted Web Activity**: a small native shell that opens the live site full screen in Chrome. Players get a home-screen icon, a splash screen, no browser bar, and the same login, data and push notifications as the web. Because it runs the live site, every deploy updates the app too; you only rebuild it to change the icon, name or version.

The project is in `android/`. It's built on GitHub Actions (`.github/workflows/android.yml`), so you don't need Android Studio.

## 1. Try it on your phone (5 minutes)

1. On GitHub: **Settings → Secrets and variables → Actions → Variables → New variable**: `TWA_HOST` = your site's domain, e.g. `undercard.vercel.app` (no `https://`).
2. **Actions → Android app → Run workflow**.
3. When it finishes, download the `undercard-android` artifact, unzip it, and copy the `.apk` to your phone. Open it and allow installing from this source.

This first build is signed with a throwaway key, so Android shows a thin address bar at the top. Step 2 removes it.

## 2. Your own signing key (do this once, keep it forever)

Every update has to be signed with the same key, so make one and back it up somewhere safe:

```bash
keytool -genkeypair -v -keystore undercard.jks -alias undercard -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 undercard.jks > undercard.jks.b64     # on macOS: base64 -i undercard.jks -o undercard.jks.b64
```

Add these repository **secrets**:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the contents of `undercard.jks.b64` |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password you chose |
| `ANDROID_KEY_ALIAS` | `undercard` |
| `ANDROID_KEY_PASSWORD` | the key password (same as the keystore password if you pressed Enter) |

Run the workflow again. Its summary shows the key's **SHA-256 fingerprint**.

## 3. Let the site vouch for the app (removes the address bar)

Set the env var `ANDROID_CERT_SHA256` on your host (Vercel → Project → Settings → Environment Variables) to that fingerprint, and redeploy. The site then serves it at `https://<your domain>/.well-known/assetlinks.json`. Reinstall the app: no more address bar.

## 4. Google Play

1. Create the app in the [Play Console](https://play.google.com/console) (one-time $25 developer fee).
2. Upload the `.aab` from the workflow artifacts to an internal testing track first.
3. Play re-signs apps with its own key. Copy **Play's app signing key SHA-256** from *Setup → App integrity* and add it to `ANDROID_CERT_SHA256` next to yours, comma-separated, then redeploy.
4. Store listing: name, short description, screenshots (from your phone), the 512×512 icon (`public/icon-512.png`), a privacy policy URL, and the content rating questionnaire.

For each new release, push a tag like `android-v1.1.0` (or run the workflow with a new version). The version code goes up automatically with every run.

## Notes

- Package name: `com.undercard.app`. Change `applicationId` in `android/app/build.gradle` and `ANDROID_PACKAGE` on the site together if you need another.
- Push notifications: Android 13+ asks the player for permission the first time the site asks; they work as on the web once push keys (VAPID) are set.
- Phones without Chrome fall back to another browser that supports Trusted Web Activities, or a Custom Tab.
