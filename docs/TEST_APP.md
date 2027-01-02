# TestLyricFloat, the test app

The owner installs `TestLyricFloat.exe` once. Every later test version replaces the files of that installation, so nothing is installed again.

- Folder: `%USERPROFILE%\TestLyricFloat`. Not in AppData, because programs that run inside an app package can only change a private copy of AppData.
- Settings: `%APPDATA%\LyricFloat Test`, shared with the earlier portable test versions. Updates never touch them.
- It has its own app id and never updates itself (`testBuild`), so it can't turn into the public LyricFloat or replace it.

## Build a version

In `desktop`, with a clean checkout and `npm ci` done:

```powershell
$env:TEST_VERSION = '3.1.0-test.9'
npx --no-install electron-builder --win --dir --publish never --config scripts/test-build.js
```

This makes `release/dist/win-unpacked`. Leave out `--dir` to build the installer too; only someone who doesn't have the test app yet needs it.

## Update the installed app

```powershell
node scripts/update-test-app.js ../release/dist/win-unpacked
```

- If the app is running, nothing changes and the command ends with code 3. Never close the app for the owner: ask them to quit it from the tray icon, then run the command again.
- The version before stays in `%USERPROFILE%\TestLyricFloat.previous` until the next update. To go back, quit the app and swap the two folders.
- Windows' list of installed apps keeps showing the version that was installed first. The app itself shows the right one.
