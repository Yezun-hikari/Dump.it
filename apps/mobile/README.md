# Android app

Capacitor shell around `apps/web/dist`. The native part is `android/app/src/main/java/app/dumpit/mobile` plus `assets/native.js`, which builds `window.dumpitNative` (contract: `docs/PLATFORM.md`).

Needs Node, a JDK 17 or newer and the Android SDK (`ANDROID_HOME`, or `sdk.dir` in `android/local.properties`). The first build downloads JDK 21 and Android platform 37.

Gradle does not look in Android Studio's default SDK folder by itself. If the build stops with `SDK location not found`, set the path:

```sh
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"      # Windows, Git Bash
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"  # Windows, PowerShell
export ANDROID_HOME="$HOME/Android/Sdk"              # Linux; macOS: $HOME/Library/Android/sdk
```

```sh
npm run build -w apps/web                  # in the repository root
cd apps/mobile && npm ci && npm run sync   # copies the web build
cd android
./gradlew testDebugUnitTest lintDebug assembleDebug
./gradlew assembleRelease                  # app/build/outputs/apk/release
```

The release APK is only signed when these variables are set: `DUMPIT_KEYSTORE` (absolute path), `DUMPIT_KEYSTORE_PASSWORD`, `DUMPIT_KEY_ALIAS`, `DUMPIT_KEY_PASSWORD`. Keep the keystore safe: without it installed apps cannot be updated. The version comes from `package.json`; raise it for every release.
