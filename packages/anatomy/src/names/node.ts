// What Node.js modules, Electron features and well-known npm packages are for.
//
// Every answer here is our reading of a NAME, never an REA finding, and it says what code CAN do, not what it does.
// `weak`: the name fits but proves nothing alone (`CloseHandle`), so it must not open a card by itself.
// `runtime`: compilers put it in nearly every program, whoever wrote it.
import type { Purpose } from '../purposes.js';
import { w } from './split.js';

// Node built-ins, Electron and npm packages. `means` finishes the sentence "This part imports <name>, which ...".

export interface ModuleMeaning { purpose: Purpose; means: string; /** `true`: ships with Node. */ builtin?: true; weak?: true }

export const NODE_BUILTINS: Readonly<Record<string, ModuleMeaning>> = Object.fromEntries((([
  ['fs', 'files', 'reads and writes files'], ['fs/promises', 'files', 'reads and writes files'], ['original-fs', 'files', 'reads and writes files without looking inside app.asar'],
  ['path', 'files', 'joins and splits file paths', 'weak'], ['path/posix', 'files', 'joins and splits file paths', 'weak'], ['path/win32', 'files', 'joins and splits file paths', 'weak'],
  ['http', 'network', 'makes web requests or runs a web server'], ['https', 'network', 'makes secure web requests or runs a web server'], ['http2', 'network', 'makes HTTP/2 requests or runs a server'], ['net', 'network', 'opens raw network or local pipe connections'], ['tls', 'network', 'opens encrypted connections'], ['dgram', 'network', 'sends and receives UDP messages'], ['dns', 'network', 'looks up internet addresses'], ['dns/promises', 'network', 'looks up internet addresses'],
  ['child_process', 'processes', 'starts other programs'], ['cluster', 'processes', 'runs several copies of itself'], ['process', 'system', 'knows about the running program itself', 'weak'],
  ['worker_threads', 'threads', 'runs JavaScript on other threads'], ['async_hooks', 'threads', 'follows asynchronous work'],
  ['crypto', 'crypto', 'hashes, encrypts and makes random values'], ['webcrypto', 'crypto', 'hashes, encrypts and makes random values'],
  ['os', 'system', 'asks about this computer'], ['v8', 'system', 'asks about the JavaScript engine'], ['perf_hooks', 'time', 'measures time'], ['timers', 'time', 'waits'], ['timers/promises', 'time', 'waits'],
  ['readline', 'console', 'reads typed lines'], ['readline/promises', 'console', 'reads typed lines'], ['repl', 'console', 'offers a JavaScript prompt'], ['tty', 'console', 'talks to a terminal'], ['console', 'console', 'prints messages', 'weak'],
  ['module', 'loading', 'loads other code'], ['vm', 'loading', 'runs JavaScript held in text'], ['wasi', 'loading', 'runs WebAssembly programs'], ['sea', 'loading', 'reads files packed into a single-file program'],
  ['sqlite', 'data', 'uses an SQLite database'],
  ['url', 'text', 'takes web addresses apart'], ['querystring', 'text', 'takes web address parameters apart'], ['punycode', 'text', 'converts international domain names'], ['string_decoder', 'text', 'turns bytes into text'], ['zlib', 'text', 'compresses and unpacks data'], ['buffer', 'text', 'holds raw bytes', 'weak'],
  ['stream', 'basics', 'passes data along in pieces'], ['stream/promises', 'basics', 'passes data along in pieces'], ['stream/web', 'basics', 'passes data along in pieces'], ['stream/consumers', 'basics', 'collects streamed data'], ['stream/iter', 'basics', 'passes data along in pieces'], ['events', 'basics', 'sends and receives events inside the program'], ['util', 'basics', 'offers small helpers'], ['util/types', 'basics', 'offers small helpers'], ['sys', 'basics', 'offers small helpers'], ['constants', 'basics', 'holds system constants'],
  ['assert', 'errors', 'checks its own assumptions'], ['assert/strict', 'errors', 'checks its own assumptions'], ['domain', 'errors', 'groups error handling'], ['inspector', 'errors', 'lets a debugger attach'], ['inspector/promises', 'errors', 'lets a debugger attach'], ['trace_events', 'logging', 'records timing traces'], ['diagnostics_channel', 'logging', 'passes diagnostic messages'], ['test', 'errors', 'runs tests'], ['test/reporters', 'errors', 'reports test results'],
] as [string, Purpose, string, 'weak'?][]).map(([n, purpose, means, weak]) => [n, { purpose, means, builtin: true as const, ...(weak ? { weak: true as const } : {}) }])));

/** Named exports of `electron`; REA gives the name in `details.importedName` on `module -imports-> electron`. */
export const ELECTRON_APIS: Readonly<Record<string, ModuleMeaning>> = Object.fromEntries((([
  ['app', 'startup', 'starts and quits the app'], ['BrowserWindow', 'ui', 'opens windows'], ['BaseWindow', 'ui', 'opens windows'], ['BrowserView', 'ui', 'puts a web page inside a window'], ['WebContentsView', 'ui', 'puts a web page inside a window'], ['webContents', 'ui', 'controls the page shown in a window'], ['Menu', 'ui', 'shows menus'], ['MenuItem', 'ui', 'shows menus'], ['Tray', 'ui', 'puts an icon in the system tray'], ['TouchBar', 'ui', 'uses the MacBook Touch Bar'], ['Notification', 'ui', 'shows notifications'], ['dialog', 'ui', 'shows open, save and message boxes'], ['nativeTheme', 'ui', 'follows light or dark mode'], ['nativeImage', 'ui', 'works with pictures'], ['screen', 'ui', 'asks about the displays'], ['globalShortcut', 'ui', 'listens for keyboard shortcuts everywhere'], ['clipboard', 'ui', 'uses the clipboard'], ['desktopCapturer', 'ui', 'can capture the screen or other windows'], ['ImageView', 'ui', 'shows a picture'],
  ['ipcMain', 'components', 'receives messages from pages'], ['ipcRenderer', 'components', 'sends messages to the main process'], ['contextBridge', 'components', 'gives pages a safe set of functions'], ['MessageChannelMain', 'components', 'passes messages between parts of the app'], ['webFrame', 'ui', 'adjusts how the page is shown'], ['webFrameMain', 'ui', 'controls frames inside a page'], ['webUtils', 'files', 'finds the path of a file dropped on the page'],
  ['shell', 'processes', 'opens files and links in their usual programs'], ['utilityProcess', 'processes', 'runs a helper process'], ['net', 'network', 'makes web requests'], ['netLog', 'logging', 'records network activity'], ['session', 'network', 'manages cookies, cache and requests'], ['protocol', 'network', 'answers its own kind of web address'], ['autoUpdater', 'network', 'updates the app'], ['safeStorage', 'crypto', 'encrypts text with a key kept by the system'], ['systemPreferences', 'system', 'reads system settings'], ['powerMonitor', 'system', 'notices sleep, lock and battery changes'], ['powerSaveBlocker', 'system', 'keeps the computer awake'], ['crashReporter', 'errors', 'collects crash reports'], ['contentTracing', 'logging', 'records performance traces'], ['inAppPurchase', 'network', 'sells through the Mac App Store'], ['pushNotifications', 'network', 'receives push messages'], ['ShareMenu', 'ui', 'shows the share menu'], ['parentPort', 'components', 'talks to the process that started it'],
] as [string, Purpose, string][]).map(([n, purpose, means]) => [n, { purpose, means }])));

const pkgs = (purpose: Purpose, means: string, names: string): [string, ModuleMeaning][] => w(names).map((n) => [n, { purpose, means }]);
/** Common npm packages. A name ending in `/*` covers a whole scope. */
export const NPM_PACKAGES: ReadonlyMap<string, ModuleMeaning> = new Map<string, ModuleMeaning>([
  ...pkgs('ui', 'draws the interface', 'react react-dom react-dom/client preact vue vue-router pinia vuex svelte solid-js lit lit-html lit-element @angular/* @lit/* @vue/* @sveltejs/* mithril hyperapp riot alpinejs inferno backbone knockout ember-source jquery jquery-ui react-router react-router-dom @tanstack/react-router next nuxt gatsby @remix-run/* styled-components @emotion/* @stitches/* classnames clsx tailwind-merge class-variance-authority'),
  ...pkgs('ui', 'offers ready-made interface parts', 'bootstrap @mui/* @material-ui/* antd @ant-design/* @chakra-ui/* @radix-ui/* @headlessui/* @fluentui/* @blueprintjs/* @mantine/* element-ui element-plus vuetify primevue primereact quasar semantic-ui-react react-select react-modal react-table @tanstack/react-table @tanstack/react-virtual react-window react-virtualized react-dnd sortablejs dragula popper.js @popperjs/core @floating-ui/* tippy.js sweetalert2 lucide-react react-icons @heroicons/* @fortawesome/* framer-motion gsap animejs lottie-web swiper'),
  ...pkgs('ui', 'draws charts or graphics', 'd3 chart.js echarts highcharts plotly.js recharts vis-network cytoscape three pixi.js konva fabric paper p5 babylonjs @babylonjs/* phaser matter-js leaflet mapbox-gl maplibre-gl ol cesium @xyflow/react reactflow mermaid'),
  ...pkgs('ui', 'edits text or code', 'monaco-editor @monaco-editor/* codemirror @codemirror/* ace-builds quill slate slate-react prosemirror-view prosemirror-state @tiptap/* draft-js lexical @lexical/* tinymce ckeditor4 trix xterm @xterm/xterm'),
  ...pkgs('ui', 'works with pictures', 'sharp jimp canvas @napi-rs/canvas image-size pngjs jpeg-js gifencoder gm imagemagick svgo icojs png-to-ico qrcode jsqr html2canvas exifr'),
  ...pkgs('network', 'makes web requests', 'axios node-fetch node-fetch-native got undici request request-promise superagent ky ofetch cross-fetch isomorphic-fetch whatwg-fetch needle phin bent wretch follow-redirects make-fetch-happen agentkeepalive https-proxy-agent http-proxy-agent socks-proxy-agent proxy-agent tough-cookie form-data @octokit/* octokit graphql-request @apollo/client apollo-client urql @tanstack/react-query swr @trpc/client'),
  ...pkgs('network', 'runs a web server', 'live-server http-server browser-sync livereload express koa fastify @fastify/* hapi @hapi/hapi restify polka connect serve-static finalhandler http-proxy http-proxy-middleware body-parser cors cookie-parser express-session multer @nestjs/* socket.io engine.io json-server hono @hono/* @trpc/server apollo-server graphql-yoga'),
  ...pkgs('network', 'keeps live connections open', 'ws socket.io-client engine.io-client sockjs sockjs-client faye-websocket reconnecting-websocket mqtt amqplib kafkajs nats zeromq @grpc/grpc-js grpc centrifuge pusher-js ably simple-peer peerjs webrtc-adapter discord.js discord-rpc @discordjs/* telegraf whatsapp-web.js matrix-js-sdk irc-framework'),
  ...pkgs('network', 'moves files over the network', 'ssh2 ssh2-sftp-client basic-ftp ftp webtorrent bittorrent-protocol ipfs-http-client'),
  ...pkgs('network', 'uses a cloud service', 'aws-sdk @aws-sdk/* @azure/* @google-cloud/* googleapis firebase firebase-admin @firebase/* @supabase/* stripe twilio nodemailer @sendgrid/mail mailgun-js openai @anthropic-ai/* @google/generative-ai @google/genai cohere-ai replicate @huggingface/* langchain @langchain/* contentful dropbox @slack/* @notionhq/client'),
  ...pkgs('network', 'checks whether the internet is reachable', 'is-online is-reachable ping'),
  ...pkgs('network', 'finds this computer on the network', 'public-ip internal-ip address network default-gateway'),
  ...pkgs('network', 'finds devices on the local network', 'bonjour bonjour-service multicast-dns node-ssdp'),
  ...pkgs('network', 'finds a free network port', 'portfinder get-port detect-port'),
  ...pkgs('network', 'downloads files', 'electron-dl electron-download-manager'),
  ...pkgs('security', 'protects a web server', 'helmet csurf'),
  ...pkgs('network', 'sends usage statistics', 'posthog-js posthog-node mixpanel mixpanel-browser @amplitude/* amplitude-js @segment/* analytics-node universal-analytics electron-google-analytics react-ga react-ga4 @vercel/analytics countly-sdk-nodejs hotjar @fullstory/browser matomo-tracker'),
  ...pkgs('errors', 'sends crash reports', '@sentry/* raven bugsnag @bugsnag/* rollbar airbrake @rollbar/react @datadog/* dd-trace newrelic applicationinsights elastic-apm-node'),
  ...pkgs('files', 'reads and writes files', 'fs-extra graceful-fs glob fast-glob globby tiny-glob tinyglobby readdirp klaw walk walkdir mkdirp rimraf del trash move-file cpy cp-file ncp copy-webpack-plugin write-file-atomic atomically steno tmp tmp-promise tempy temp temp-dir temp-write proper-lockfile lockfile load-json-file write-json-file read-pkg read-pkg-up'),
  ...pkgs('files', 'works out file types or folders', 'find-up pkg-up locate-path path-exists app-root-path env-paths xdg-basedir file-type mime mime-types istextorbinary chardet'),
  ...pkgs('files', 'works with Git', 'simple-git isomorphic-git dugite nodegit'),
  ...pkgs('files', 'keeps downloaded data on disk', 'cacache'),
  ...pkgs('files', 'makes shortcuts', 'windows-shortcuts create-desktop-shortcuts bin-links'),
  ...pkgs('files', 'watches files for changes', 'chokidar watchpack node-watch @parcel/watcher fsevents gaze sane nsfw'),
  ...pkgs('files', 'packs and unpacks archives', 'tar tar-stream tar-fs archiver adm-zip jszip yauzl yazl unzipper extract-zip decompress node-7z 7zip-bin node-unrar-js @electron/asar asar'),
  ...pkgs('files', 'saves the app\'s settings to a file', 'electron-store conf configstore electron-settings electron-json-storage electron-json-config node-persist nconf preferences'),
  ...pkgs('memory', 'keeps recent results in memory', 'lru-cache node-cache'),
  ...pkgs('data', 'uses a database', 'better-sqlite3 sqlite3 sqlite sql.js @journeyapps/sqlcipher knex typeorm sequelize prisma @prisma/client drizzle-orm objection bookshelf mikro-orm mongodb mongoose pg pg-promise postgres mysql mysql2 mariadb mssql tedious oracledb redis ioredis nedb @seald-io/nedb lowdb level levelup leveldown leveldb classic-level lmdb rocksdb pouchdb rxdb realm dexie idb idb-keyval localforage lokijs @libsql/* duckdb @duckdb/* cassandra-driver neo4j-driver @elastic/elasticsearch keyv @lancedb/* hnswlib-node'),
  ...pkgs('processes', 'starts other programs', 'execa cross-spawn cross-spawn-promise spawn-sync shelljs zx child-process-promise npm-run-path foreground-child sudo-prompt @vscode/sudo-prompt node-powershell python-shell'),
  ...pkgs('processes', 'runs a terminal session', 'node-pty node-pty-prebuilt-multiarch @lydell/node-pty node-pty-prebuilt pty.js'),
  ...pkgs('processes', 'lists or stops running programs', 'ps-list ps-tree pidtree tree-kill find-process fkill kill-port'),
  ...pkgs('processes', 'opens files and links in their usual programs', 'open opn opener openurl better-opn launch-editor'),
  ...pkgs('processes', 'starts the app when you sign in', 'auto-launch easy-auto-launch'),
  ...pkgs('network', 'updates the app', 'electron-updater update-electron-app electron-simple-updater electron-differential-updater'),
  ...pkgs('components', 'passes messages between the app\'s processes; this analysis does not read the channel names it uses', 'electron-better-ipc @electron-toolkit/preload @electron-toolkit/typed-ipc electron-trpc @egoist/tipc electron-ipc-cat electron-typed-ipc typesafe-ipc electron-promise-ipc electron-ipc-promise promise-ipc electron-common-ipc electron-redux @zoubingwu/electron-shared-state zutron @zubridge/electron comlink electron-rpc'),
  ...pkgs('components', 'lets pages call the main process directly', '@electron/remote electron-remote'),
  ...pkgs('ui', 'adds Electron window features', 'electron-context-menu electron-localshortcut electron-window-state electron-window-manager electron-positioner menubar electron-traywindow-positioner custom-electron-titlebar electron-titlebar-windows electron-acrylic-window glasstron mica-electron electron-prompt electron-custom-dialog electron-progressbar electron-tabs electron-find-in-page electron-print-preview electron-pdf-window'),
  ...pkgs('basics', 'offers small Electron helpers', 'electron-util electron-is-dev electron-is electron-serve electron-squirrel-startup electron-unhandled electron-debug electron-devtools-installer electron-reload electron-reloader @electron-toolkit/utils @electron/fuses @electron/get electron-nightly electron-first-run electron-root-path electron-app-path'),
  ...pkgs('security', 'keeps passwords in the system\'s password store', 'keytar @napi-rs/keyring node-keychain keychain'),
  ...pkgs('security', 'handles sign-in', 'passport passport-local passport-google-oauth20 passport-jwt openid-client oauth oauth-1.0a simple-oauth2 @auth0/* auth0 next-auth @auth/* @clerk/* @okta/* @azure/msal-node @azure/msal-browser msal google-auth-library oidc-client oidc-client-ts @openid/appauth express-jwt'),
  ...pkgs('crypto', 'encrypts, hashes or signs', 'crypto-js crypto-browserify bcrypt bcryptjs argon2 scrypt-js pbkdf2 tweetnacl libsodium-wrappers sodium-native @noble/* @stablelib/* elliptic secp256k1 node-forge node-rsa jsrsasign jose jsonwebtoken jws openpgp md5 md5-file sha.js sha1 js-sha256 js-sha3 hash.js hash-sum object-hash hasha blake3 xxhash-wasm imurmurhash murmurhash asn1.js asn1 pem jsbn selfsigned acme-client win-ca mac-ca ethers web3 @solana/web3.js bitcoinjs-lib bip39'),
  ...pkgs('basics', 'makes unique ids', 'uuid nanoid shortid cuid @paralleldrive/cuid2 ulid short-uuid uniqid hashids'),
  ...pkgs('devices', 'talks to USB, serial or Bluetooth devices', 'serialport @serialport/* usb node-hid noble @abandonware/noble bleno node-bluetooth bluetooth-serial-port johnny-five firmata onoff raspi-io escpos node-thermal-printer @thiagoelg/node-printer pdf-to-printer node-printer midi easymidi node-gamepad smartcard pcsclite'),
  ...pkgs('devices', 'records sound', '@picovoice/pvrecorder-node mic node-mic node-microphone'),
  ...pkgs('data', 'uses a database', '@vscode/sqlite3 @photostructure/sqlite node-sqlite3-wasm'),
  ...pkgs('registry', 'reads or changes the Windows registry', 'registry-js winreg regedit native-reg windows-registry @vscode/windows-registry @github/registry-js winreg-vbs'),
  ...pkgs('processes', 'lists or stops running programs', '@vscode/windows-process-tree windows-process-tree'),
  ...pkgs('threads', 'keeps a second copy from starting', '@vscode/windows-mutex windows-mutex single-instance'),
  ...pkgs('security', 'signs in with Windows or company accounts', 'kerberos node-sspi node-expose-sspi'),
  ...pkgs('network', 'finds the proxy to use', '@vscode/os-proxy-resolver @vscode/proxy-agent proxy-from-env global-agent get-proxy-settings os-proxy-config'),
  ...pkgs('system', 'asks about this computer', '@vscode/deviceid native-is-elevated'),
  ...pkgs('ui', 'asks which keyboard layout is used', 'native-keymap'),
  ...pkgs('files', 'searches inside files', '@vscode/ripgrep @vscode/ripgrep-universal vscode-ripgrep ripgrep-js'),
  ...pkgs('logging', 'keeps a log', '@vscode/spdlog spdlog'),
  ...pkgs('devices', 'plays, records or converts sound and video', 'howler tone wavesurfer.js play-sound sound-play node-wav wav speaker node-record-lpcm16 naudiodon @discordjs/voice opusscript @discordjs/opus prism-media fluent-ffmpeg ffmpeg-static ffprobe-static @ffmpeg-installer/ffmpeg @ffmpeg/ffmpeg hls.js video.js plyr shaka-player dashjs music-metadata node-id3 ytdl-core @distube/ytdl-core youtube-dl-exec node-vibrant mediasoup-client'),
  ...pkgs('ui', 'can press keys or move the mouse', 'robotjs @nut-tree/nut-js @nut-tree-fork/nut-js @hurdlegroup/robotjs node-key-sender'),
  ...pkgs('ui', 'can listen for keys and clicks everywhere', 'iohook uiohook-napi node-global-key-listener iohook-macos globkey'),
  ...pkgs('ui', 'can take screenshots', 'screenshot-desktop node-screenshots desktop-screenshot'),
  ...pkgs('system', 'reads this computer\'s own id', 'node-machine-id machine-uuid'),
  ...pkgs('system', 'reads settings from a file or the environment', 'dotenv dotenv-expand envalid rc cosmiconfig'),
  ...pkgs('system', 'reads settings an administrator made', '@vscode/policy-watcher'),
  ...pkgs('processes', 'measures what a program uses', 'pidusage'),
  ...pkgs('processes', 'sees which window is in front', 'active-win get-windows'),
  ...pkgs('processes', 'lets another program come to the front', 'windows-foreground-love'),
  ...pkgs('processes', 'runs a program as a system service', 'node-windows node-mac node-linux'),
  ...pkgs('loading', 'builds a Windows installer', 'electron-winstaller'),
  ...pkgs('loading', 'makes code start faster', 'v8-compile-cache'),
  ...pkgs('errors', 'makes errors point at the original code', 'source-map-support'),
  ...pkgs('ui', 'shows notifications', 'node-notifier'),
  ...pkgs('ui', 'says when there\'s an update', 'update-notifier'),
  ...pkgs('crypto', 'prepares passwords for signing in', '@mongodb-js/saslprep'),
  ...pkgs('system', 'asks about this computer', 'systeminformation os-name osx-release windows-release os-locale os-utils node-os-utils diskusage check-disk-space getos macos-version is-wsl is-docker is-root is-elevated is-admin ci-info supports-color supports-hyperlinks @sindresorhus/do-not-disturb macos-notification-state windows-focus-assist detect-libc'),
  ...pkgs('logging', 'keeps a log', 'electron-log winston winston-daily-rotate-file pino pino-pretty bunyan log4js loglevel signale consola tslog morgan debug npmlog roarr log-symbols'),
  ...pkgs('console', 'talks to a terminal', 'chalk kleur picocolors ansi-colors colors colorette cli-color ansi-styles ansi-escapes strip-ansi ansi-regex string-width wrap-ansi cli-cursor cli-spinners ora listr listr2 inquirer @inquirer/* prompts enquirer readline-sync blessed ink figlet boxen cli-table cli-table3 progress cli-progress terminal-link'),
  ...pkgs('startup', 'reads the command line', 'yargs yargs-parser commander minimist mri meow cac arg optimist nopt command-line-args command-line-usage oclif @oclif/* clipanion sade'),
  ...pkgs('loading', 'loads native code', 'bindings node-gyp-build node-gyp-build-optional-packages node-pre-gyp @mapbox/node-pre-gyp prebuild-install node-addon-api nan napi-macros ffi-napi ref-napi ref-struct-napi koffi node-ffi-rs edge-js electron-edge-js win32-api node-api-headers node-calls-python'),
  ...pkgs('loading', 'loads or builds other code', 'import-fresh require-from-string resolve resolve-from resolve-cwd import-local pkg-dir esm jiti tsx ts-node @babel/* @swc/* esbuild webpack rollup vite terser uglify-js acorn espree esprima typescript less sass node-sass postcss vm2 isolated-vm quickjs-emscripten live-plugin-manager proxyquire module-alias'),
  ...pkgs('time', 'works with dates', 'moment moment-timezone dayjs date-fns date-fns-tz luxon @js-joda/core ms pretty-ms humanize-duration timeago.js cron-parser'),
  ...pkgs('time', 'runs things on a schedule', 'node-cron cron node-schedule agenda bull bullmq bree toad-scheduler later'),
  ...pkgs('text', 'works with text or data formats', 'marked markdown-it remark @mdx-js/* showdown highlight.js prismjs shiki cheerio jsdom linkedom htmlparser2 parse5 domhandler domutils entities he sanitize-html dompurify turndown juice xml2js fast-xml-parser xmlbuilder xml-js sax js-yaml yaml toml @iarna/toml ini json5 jsonc-parser jsonfile csv-parse csv-stringify papaparse fast-csv iconv-lite encoding string_decoder safe-buffer base64-js diff diff2html jsdiff semver validator joi zod yup ajv ajv-formats superstruct io-ts valibot class-validator pdf-lib pdfkit pdfjs-dist pdf-parse jspdf xlsx exceljs docx mammoth handlebars mustache ejs pug nunjucks i18next react-i18next intl-messageformat @formatjs/* natural fuse.js lunr minisearch flexsearch linkifyjs linkify-it facebook-locales emoji-regex slugify url-join normalize-url query-string qs whatwg-url tldts psl protobufjs @bufbuild/* msgpack5 @msgpack/msgpack msgpackr bson cbor avsc'),
  ...pkgs('basics', 'offers small helpers', 'lodash lodash-es lodash.debounce lodash.throttle lodash.merge lodash.get underscore ramda fp-ts immer immutable rxjs zone.js tslib core-js regenerator-runtime @babel/runtime reflect-metadata inversify awilix async bluebird q p-limit p-queue p-map p-retry p-wait-for p-debounce p-throttle p-defer p-timeout p-event p-series p-all delay throttle-debounce debounce events eventemitter3 mitt emittery nanoevents inherits util util-deprecate object-assign deepmerge fast-deep-equal clone clone-deep rfdc is-plain-obj type-fest ts-pattern neverthrow once wrappy yallist bignumber.js decimal.js big.js mathjs readable-stream through2 split2 pump end-of-stream stream-browserify buffer process-nextick-args isarray element-ready'),
  ...pkgs('basics', 'keeps the interface\'s state', 'redux react-redux @reduxjs/toolkit redux-thunk redux-saga redux-persist zustand mobx mobx-react mobx-react-lite recoil jotai valtio xstate @xstate/react effector nanostores'),
  ...pkgs('loading', 'runs machine-learning models', '@tensorflow/* onnxruntime-node onnxruntime-web onnxruntime-common @xenova/transformers @huggingface/transformers node-llama-cpp tesseract.js @picovoice/* vosk whisper-node ml5 brain.js'),
  ['electron', { purpose: 'components', means: 'is the framework the app runs on' }], ['electron/main', { purpose: 'components', means: 'is the framework the app runs on' }], ['electron/renderer', { purpose: 'components', means: 'is the framework the app runs on' }], ['electron/common', { purpose: 'components', means: 'is the framework the app runs on' }],
]);

/** Message libraries: when an app uses one, REA's channel list is missing the app's own messages. */
export const IPC_LIBRARIES: ReadonlySet<string> = new Set([...NPM_PACKAGES].filter(([, m]) => m.means.startsWith('passes messages between the app')).map(([n]) => n));

/** `@scope/name/lib/x.js` and `name/lib/x.js` → the package's own name. */
export function packageOf(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] as string);
}
/** The package a shipped file belongs to (the innermost `node_modules`), or null for the app's own files. pnpm's store is understood. */
export function packageOfPath(path: string): string | null {
  const at = path.lastIndexOf('node_modules/');
  if (at < 0 || (at > 0 && path[at - 1] !== '/')) return null;
  const rest = path.slice(at + 'node_modules/'.length);
  return rest.startsWith('.') ? null : packageOf(rest);
}

/**
 * Native packages ship one copy per platform and try each in turn: GitHub Desktop "imports" 50 of them for one clipboard
 * package. Returns the package they stand for, so the UI can show one entry instead.
 */
export function platformVariantOf(specifier: string): string | null {
  const m = /^(?:\.\/)?(@[\w.-]+\/[\w.-]+?|[\w-]+?)[-.](?:win32|windows|darwin|macos|linux|linuxmusl|android|freebsd|openbsd|netbsd|sunos|openharmony|wasi|wasm32)(?:[-.][\w.-]+)?(?:\/package\.json)?$/u.exec(specifier);
  return m ? (m[1] as string) : null;
}

/** What an imported module is for. Relative paths and bundler keys give null: they are parts of the app, not packages. */
export function classifyModule(specifier: string): (ModuleMeaning & { name: string }) | null {
  if (!specifier || /^[./]|^(?:chunk|module|webpack|vite|data|blob|https?):|^#|^\d+$/u.test(specifier)) return null;
  const bare = specifier.replace(/^node:/u, '');
  if (Object.hasOwn(NODE_BUILTINS, bare)) return { ...(NODE_BUILTINS[bare] as ModuleMeaning), name: bare };
  if (specifier.startsWith('node:') || /^_(?:http|stream|tls)_\w+$/u.test(bare)) return { purpose: 'basics', means: 'is part of Node', builtin: true, name: bare };
  const pkg = packageOf(specifier);
  const m = NPM_PACKAGES.get(specifier) ?? NPM_PACKAGES.get(pkg) ?? (pkg.startsWith('@') ? NPM_PACKAGES.get(`${pkg.split('/')[0]}/*`) : undefined);
  return m ? { ...m, name: pkg } : null;
}

/** Frameworks REA recognizes in a website's scripts, by a text pattern in the code, not by an import. */
export const WEB_FINGERPRINTS: Readonly<Record<string, string>> = {
  React: 'draws the page', Vue: 'draws the page', Angular: 'draws the page', Svelte: 'draws the page', 'Next.js': 'serves and draws the pages', webpack: 'bundled the scripts', Vite: 'bundled the scripts', Supabase: 'talks to a Supabase database', 'React Router-compatible route API': 'switches between pages', 'Generic route registration API': 'switches between pages',
};
