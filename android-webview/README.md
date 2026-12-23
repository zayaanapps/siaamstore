# Siaam Store — Android WebView APK & GitHub Release

This standalone Android WebView wrapper builds `app-release.apk` automatically using **GitHub Actions** and publishes it to **GitHub Releases** (free).

## 1. Push this project to GitHub
Push this folder to **`https://github.com/zayaanapps/siaamstore`**.

## 2. Configure GitHub (Optional — Recommended for seamless updates)
In your GitHub repo → **Settings → Secrets and variables → Actions**:
- **Variable `WEB_APP_URL`**: Defaults to `https://siaamstore.pages.dev`.
- **Signing Secrets** (so future APK updates install cleanly over older versions):
  - `ANDROID_KEYSTORE_BASE64` (base64 of your `.jks` keystore)
  - `ANDROID_KEYSTORE_PASSWORD`
  - `ANDROID_KEY_ALIAS`
  - `ANDROID_KEY_PASSWORD`

If those signing secrets are not added yet, the workflow still succeeds by generating a signing key automatically for the build.

## 3. Publish `app-release.apk`
Pushing `android-webview/` changes to `main` (or pushing a version tag like `v6.0.0`, or running **Actions → Release Android WebView APK**) builds and publishes **`app-release.apk`** to `https://github.com/zayaanapps/siaamstore/releases/latest`.

## 4. Web App Download & Check Update Menu
Already preconfigured to **`zayaanapps/siaamstore`** (`VITE_GITHUB_REPO` can override if needed):
- Outside the APK (mobile/desktop browsers): Tools menu shows **Download Android App (APK)**.
- Inside the APK WebView: Tools menu shows **Check for Update** (only) and compares your installed APK version against the latest GitHub Release.
