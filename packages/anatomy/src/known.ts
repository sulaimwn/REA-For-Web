// What a few well-known add-ons and packages are for, judged by their names. Our reading, not REA's.

const KNOWN: [name: RegExp, does: string][] = [
  [/(^|[^a-z])keytar/iu, 'passwords in the system’s own store'],
  [/(^|[^a-z])registry|registry-js|windows-registry/iu, 'the Windows registry'],
  [/fs_?-?admin|sudo-?prompt/iu, 'writing files that need administrator rights'],
  [/pv_?-?recorder|node-record|naudiodon/iu, 'recording from the microphone'],
  [/clipboard/iu, 'the clipboard'],
  [/notification/iu, 'desktop notifications'],
  [/foundry_?-?local|llama|onnxruntime|whisper/iu, 'running AI models on this computer'],
  [/sqlite|better_sqlite3|sqlcipher/iu, 'a local database'],
  [/leveldown|classic-level|rocksdb|lmdb/iu, 'a local database'],
  [/node-?pty|conpty|winpty/iu, 'running a terminal'],
  [/process-?_?tree|ps-list/iu, 'listing running programs'],
  [/argv-?_?parser/iu, 'reading command lines'],
  [/spellchecker|hunspell|nodehun/iu, 'checking spelling'],
  [/sharp|libvips|canvas|skia/iu, 'working with images'],
  [/(^|[^a-z])(robotjs|nut-?js|uiohook|iohook|node-key-sender)/iu, 'watching or controlling the keyboard and mouse'],
  [/active-?_?win|get-?windows|windows-?focus|foreground-?window/iu, 'seeing which window is in front'],
  [/serialport|usb|node-hid|(^|[^a-z])hid([^a-z]|$)/iu, 'talking to connected devices'],
  [/bluetooth|noble/iu, 'Bluetooth'],
  [/ffmpeg|(^|[^a-z])(wrtc|webrtc)/iu, 'audio and video'],
  [/bcrypt|argon2|sodium|(^|[^a-z])crypt/iu, 'encryption'],
  [/fsevents|watcher|chokidar/iu, 'noticing when files change'],
  [/electron-updater|squirrel/iu, 'updating the app'],
  [/electron-store|conf$/iu, 'saving settings to a file'],
  [/sentry|crashpad|bugsnag|crash/iu, 'crash reports'],
  [/segment|amplitude|mixpanel|posthog|analytics|telemetry|applicationinsights|1ds-/iu, 'usage statistics'],
  [/windows-?_?mutex/iu, 'making sure only one copy runs'],
  [/policy-?_?watcher/iu, 'settings managed by a company'],
  [/os-?_?proxy|proxy-agent/iu, 'network proxies'],
  [/device-?_?id|machine-?_?id/iu, 'an id for this computer'],
];

/** Position in the list above, which starts with what people most want to know about. */
export const knownRank = (name: string) => KNOWN.findIndex(([pattern]) => pattern.test(name));

/** `keytar.node` → "passwords in the system's own store", or null when the name isn't one we know. */
export function knownPurpose(name: string): string | null {
  return KNOWN.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}
