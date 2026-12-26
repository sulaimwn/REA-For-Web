# Field Notes (Android) — answer key

A second hand-written Android app, for what `tiny-android` doesn't have: a resource table, code spread over helper
classes, a fragment, a class that runs first, and stand-ins for a tracking library and for Retrofit. `build.mjs` makes
it three times from the same sources:

- `field-notes.apk`, as written;
- `field-notes.cut.apk`, put through R8, which cuts the names of everything Android doesn't need and folds small
  functions into their callers. Most apps in the store look like this;
- `field-notes.aab`, the bundle that developers send to Google Play. It holds the same code as the first.

Neither is signed, installed or run.

What a complete reading should find in each:

| Fact | Value |
|---|---|
| Name | `Field Notes 🌿`, from the resources (`Notes de terrain` in French); 2.1, minSdk 24, targetSdk 36 |
| Permissions | `INTERNET`, `CAMERA`, `ACCESS_FINE_LOCATION` up to Android 11 (API 30) |
| Runs first | `FieldNotes`: loads `libfieldnotes.so`, opens the settings `first-run` |
| `MainActivity` | opens `SettingsActivity` on a long press; starts `SyncService` from `share` |
| Camera | on a tap: `MainActivity` → `PhotoTaker` → `Camera.open`, `Camera.startPreview` |
| Location | `MainActivity.share` → `Places.last` → `LocationManager.getLastKnownLocation` |
| Bridge | `window.FieldNotes` with `share` alone. `secret` is public too, but has no `@JavascriptInterface` |
| Page | `assets/help.html` |
| `SettingsActivity` | called “Your settings”; the settings `look`, and one whose name depends on the run; the clipboard; shows `LookFragment`, which vibrates |
| `SyncService` | not open to other apps (from a resource); `https://sync.example.com/v1/` (from a resource), over the network by way of `WebSender` |
| Database | `field-notes.db` with the tables `notes` and `tags` |
| Request | `GET /weather/{place}/today`. Nothing calls it, so it's only in the app as written: R8 drops it |
| Libraries | Adjust and Retrofit, going by the names of their classes |
