// What the features, classes and libraries inside an Android app are for, in the site's own words. Only maps made by this
// site's own reader have them: it says which feature a function belongs to and which library a class came with.

export interface FeatureWords {
  title: string;
  /** Finishes "It has code that …" and "… and then it …". */
  does: string;
  /** About the person holding the phone, rather than about the app's own work. */
  personal?: true;
  /** The permissions that go with it. */
  needs?: readonly string[];
  /** What Android does before it lets an app, where that isn't a permission. */
  asks?: string;
}
const f = (title: string, does: string, needs = '', personal?: true): FeatureWords => ({ title, does, ...(needs ? { needs: needs.split(' ').map((n) => (n.includes('.') ? n : `android.permission.${n}`)) } : {}), ...(personal ? { personal } : {}) });

/**
 * Which permission a function takes, where that differs from the rest of its feature: '' for none, so Android doesn't
 * ask. From Android's own notes on each function (`@RequiresPermission` in platforms/android-36/data/annotations.zip).
 */
const FUNCTION_NEEDS: Readonly<Record<string, string>> = {
  'Secure.ANDROID_ID': '', 'MediaDrm.PROPERTY_DEVICE_UNIQUE_ID': '', 'NetworkInterface.getHardwareAddress': '', 'WifiInfo.getMacAddress': '', 'AppSetIdClient.getAppSetIdInfo': '',
  'AdvertisingIdClient.getAdvertisingIdInfo': 'com.google.android.gms.permission.AD_ID', 'AdvertisingIdClient.Info.getId': 'com.google.android.gms.permission.AD_ID',
  'TelephonyManager.getSimOperator': '', 'TelephonyManager.getSimOperatorName': '', 'TelephonyManager.getNetworkOperator': '', 'TelephonyManager.getNetworkOperatorName': '',
  'TelephonyManager.getAllCellInfo': 'ACCESS_FINE_LOCATION', 'TelephonyManager.getCellLocation': 'ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION',
  'AccountManager.newChooseAccountIntent': '', 'AccountManager.getAuthToken': '', 'AccountManager.addAccount': '', 'AccountManager.addAccountExplicitly': '',
  'DocumentFile.fromTreeUri': '', 'DocumentFile.fromSingleUri': '', 'MediaScannerConnection.scanFile': '', 'MediaStore.createDeleteRequest': '', 'MediaStore.createWriteRequest': '',
};
/** Functions that take no permission because the user is asked in another way. */
const FUNCTION_ASKS: Readonly<Record<string, string>> = {
  'AccountManager.newChooseAccountIntent': 'The user picks the account, and the app gets to see only that one', 'AccountManager.getAuthToken': 'The user is asked before the app gets into an account for the first time',
};
export const asksOf = (words: FeatureWords, member: { declaringType?: string | null; name: string }): string | undefined => FUNCTION_ASKS[`${(member.declaringType ?? '').split('.').at(-1)}.${member.name}`] ?? words.asks;
/** The permissions that go with one function of a feature. None: it takes none. */
export function needsOf(words: FeatureWords, member: { declaringType?: string | null; name: string }): readonly string[] {
  const type = (member.declaringType ?? '').split('.');
  const [short, long] = [`${type.at(-1)}.${member.name}`, `${type.slice(-2).join('.')}.${member.name}`];
  const own = FUNCTION_NEEDS[long] ?? FUNCTION_NEEDS[short];
  return own === undefined ? words.needs ?? [] : own.split(' ').filter(Boolean).map((n) => (n.includes('.') ? n : `android.permission.${n}`));
}

/** Without the permission that goes with these, Android refuses outright. */
export const REFUSED_WITHOUT: ReadonlySet<string> = new Set(['camera', 'microphone', 'location', 'contacts', 'messages', 'call-log', 'calendar', 'overlay']);

/** The most telling first. */
export const ANDROID_FEATURES: Readonly<Record<string, FeatureWords>> = {
  camera: f('Camera', 'uses the camera', 'CAMERA FOREGROUND_SERVICE_CAMERA', true),
  microphone: f('Microphone', 'records sound', 'RECORD_AUDIO FOREGROUND_SERVICE_MICROPHONE', true),
  location: f('Location', 'finds out where the phone is', 'ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION ACCESS_BACKGROUND_LOCATION FOREGROUND_SERVICE_LOCATION', true),
  contacts: f('Contacts', 'uses the contacts', 'READ_CONTACTS WRITE_CONTACTS', true),
  messages: f('Text messages', 'sends or reads text messages', 'SEND_SMS READ_SMS RECEIVE_SMS RECEIVE_MMS RECEIVE_WAP_PUSH', true),
  'call-log': f('Call log', 'uses the call log', 'READ_CALL_LOG WRITE_CALL_LOG', true),
  calls: f('Phone calls', 'makes, answers or ends phone calls', 'CALL_PHONE ANSWER_PHONE_CALLS MANAGE_OWN_CALLS PROCESS_OUTGOING_CALLS', true),
  calendar: f('Calendar', 'uses the calendar', 'READ_CALENDAR WRITE_CALENDAR', true),
  photos: f('Photos and media', 'uses the photos, videos or music on the phone', 'READ_MEDIA_IMAGES READ_MEDIA_VIDEO READ_MEDIA_AUDIO READ_MEDIA_VISUAL_USER_SELECTED ACCESS_MEDIA_LOCATION READ_EXTERNAL_STORAGE WRITE_EXTERNAL_STORAGE', true),
  accounts: f('Accounts', 'uses the accounts on the phone', 'GET_ACCOUNTS MANAGE_ACCOUNTS USE_CREDENTIALS AUTHENTICATE_ACCOUNTS', true),
  'phone-id': f('What tells this phone apart', 'reads something that tells this phone from others', 'READ_PHONE_STATE com.google.android.gms.permission.AD_ID ACCESS_ADSERVICES_AD_ID', true),
  'phone-line': f('Phone line', 'reads details of the phone line', 'READ_PHONE_STATE READ_PHONE_NUMBERS READ_BASIC_PHONE_STATE', true),
  movement: f('Movement and health', 'follows your movement or health data', 'ACTIVITY_RECOGNITION com.google.android.gms.permission.ACTIVITY_RECOGNITION BODY_SENSORS', true),
  'screen-recording': { ...f('The screen', 'records the screen', 'FOREGROUND_SERVICE_MEDIA_PROJECTION', true), asks: 'Android asks the user before a recording starts' },
  'others-notifications': { ...f('Other apps’ notifications', 'reads other apps’ notifications', '', true), asks: 'It only works once the user switches it on in Android’s settings' },
  accessibility: { ...f('What’s on the screen', 'reads the screen or acts on it for you', '', true), asks: 'It only works once the user switches it on in Android’s settings' },
  'app-usage': f('Which apps are used', 'sees which apps are used', 'PACKAGE_USAGE_STATS GET_TASKS', true),
  'apps-list': f('Installed apps', 'sees which apps are installed', 'QUERY_ALL_PACKAGES', true),
  clipboard: { ...f('Clipboard', 'uses the clipboard', '', true), asks: 'It takes no permission. Since Android 12, a short notice shows when an app reads what another one copied' },
  'shared-files': f('Shared files', 'uses files outside its own folder', 'READ_EXTERNAL_STORAGE WRITE_EXTERNAL_STORAGE MANAGE_EXTERNAL_STORAGE', true),
  bluetooth: f('Bluetooth', 'uses Bluetooth', 'BLUETOOTH BLUETOOTH_ADMIN BLUETOOTH_CONNECT BLUETOOTH_SCAN BLUETOOTH_ADVERTISE FOREGROUND_SERVICE_CONNECTED_DEVICE'),
  wifi: f('Wi-Fi', 'reads or changes Wi-Fi', 'ACCESS_WIFI_STATE CHANGE_WIFI_STATE NEARBY_WIFI_DEVICES'),
  nearby: f('Nearby devices', 'finds devices nearby', 'CHANGE_WIFI_MULTICAST_STATE NEARBY_WIFI_DEVICES UWB_RANGING'),
  nfc: f('NFC', 'uses NFC', 'NFC'),
  usb: f('USB devices', 'uses USB devices'),
  infrared: f('Infrared', 'sends infrared signals', 'TRANSMIT_IR'),
  sensors: f('Motion sensors', 'reads motion and other sensors', 'HIGH_SAMPLING_RATE_SENSORS BODY_SENSORS'),
  flashlight: f('Flashlight', 'switches the flashlight', 'FLASHLIGHT CAMERA'),
  overlay: f('Drawing over other apps', 'draws over other apps', 'SYSTEM_ALERT_WINDOW'),
  vpn: f('VPN', 'runs a VPN', 'BIND_VPN_SERVICE'),
  admin: f('Managing the phone', 'manages the phone', 'BIND_DEVICE_ADMIN'),
  installs: f('Installing apps', 'installs or updates apps', 'REQUEST_INSTALL_PACKAGES REQUEST_DELETE_PACKAGES'),
  'settings-change': f('Phone settings', 'changes the phone’s settings', 'WRITE_SETTINGS WRITE_SECURE_SETTINGS ACCESS_NOTIFICATION_POLICY'),
  commands: f('System commands', 'runs system commands'),
  'code-loading': f('Code added later', 'loads code that isn’t in the app itself'),
  'root-check': f('Signs of a rooted phone', 'looks for signs of a rooted phone'),
  fingerprint: f('Fingerprint or face', 'checks your fingerprint or face', 'USE_BIOMETRIC USE_FINGERPRINT'),
  encryption: f('Encryption', 'encrypts or signs data'),
  'sign-in': f('Signing in', 'signs you in with another account'),
  purchases: f('Purchases', 'sells something', 'com.android.vending.BILLING'),
  ads: f('Ads', 'shows ads', 'com.google.android.gms.permission.AD_ID'),
  tracking: f('Usage statistics', 'reports how it’s used'),
  'crash-reports': f('Crash reports', 'reports crashes'),
  'online-data': f('Firebase data', 'keeps data with Google’s Firebase', 'INTERNET'),
  maps: f('Maps', 'shows a map'),
  'code-recognition': f('Barcodes', 'reads barcodes'),
  'picture-recognition': f('Picture recognition', 'recognizes what’s in pictures'),
  notifications: f('Notifications', 'shows notifications', 'POST_NOTIFICATIONS USE_FULL_SCREEN_INTENT'),
  playback: f('Sound and video', 'plays sound or video', 'MODIFY_AUDIO_SETTINGS FOREGROUND_SERVICE_MEDIA_PLAYBACK'),
  speech: f('Speech', 'reads text out loud'),
  printing: f('Printing', 'prints'),
  wallpaper: f('Wallpaper', 'changes the wallpaper', 'SET_WALLPAPER'),
  vibration: f('Vibration', 'makes the phone vibrate', 'VIBRATE'),
  alarms: f('Alarms', 'plans to run at a set time', 'SCHEDULE_EXACT_ALARM USE_EXACT_ALARM com.android.alarm.permission.SET_ALARM'),
  'planned-work': f('Planned work', 'plans work for later', 'RUN_USER_INITIATED_JOBS RECEIVE_BOOT_COMPLETED'),
  'stay-running': f('Staying on', 'keeps working while it shows a notification', 'FOREGROUND_SERVICE FOREGROUND_SERVICE_DATA_SYNC FOREGROUND_SERVICE_SPECIAL_USE FOREGROUND_SERVICE_PHONE_CALL FOREGROUND_SERVICE_HEALTH FOREGROUND_SERVICE_REMOTE_MESSAGING'),
  awake: f('Keeping the phone awake', 'keeps the phone awake', 'WAKE_LOCK'),
  downloads: f('Downloads', 'downloads files', 'INTERNET DOWNLOAD_WITHOUT_NOTIFICATION'),
  network: f('Network', 'connects to the network', 'INTERNET'),
  'network-state': f('Connection status', 'checks whether the phone is connected', 'ACCESS_NETWORK_STATE CHANGE_NETWORK_STATE'),
  'web-pages': f('Web pages', 'shows web pages', 'INTERNET'),
};

/** What a class is, judging by the Android class it builds on. */
export interface AndroidRole { is: string; many: string; /** People see it, or it works out of sight. */ seen: boolean }
const ROLES: [RegExp, AndroidRole][] = [
  [/(?:^|\.)(?:\w*DialogFragment\w*|\w*BottomSheetDialog\w*|(?:App)?(?:Alert)?Dialog(?:Compat)?|PopupWindow)$/u, { is: 'a pop-up', many: 'pop-ups', seen: true }],
  [/(?:^|\.)(?:\w*Fragment(?:Compat|V4|X)?)$/u, { is: 'part of a screen', many: 'parts of screens', seen: true }],
  [/^android(?:x|\.support)?\.(?:\w+\.)*(?:View|ViewGroup|\w+View|\w+Layout|Button|\w+Button|EditText|ViewPager2?)$/u, { is: 'a control of its own', many: 'controls of its own', seen: true }],
  [/^androidx\.work\.\w*Worker$|^android\.app\.job\.JobService$|^androidx\.core\.app\.JobIntentService$/u, { is: 'work it plans for later', many: 'kinds of planned work', seen: false }],
  [/^androidx\.lifecycle\.(?:Android)?ViewModel$/u, { is: 'keeps what a screen shows', many: 'classes that keep what a screen shows', seen: false }],
  [/^androidx\.room\.RoomDatabase$|\.SQLiteOpenHelper$/u, { is: 'a database', many: 'databases', seen: false }],
  [/^android\.(?:app\.Service|content\.BroadcastReceiver)$/u, { is: 'works in the background', many: 'background classes', seen: false }],
];
export const androidRole = (base: string | null | undefined): AndroidRole | null => (base ? ROLES.find(([p]) => p.test(base))?.[1] ?? null : null);

/** What the libraries inside are for. Names are the ones the reader gives them (android-libraries.ts in the adapter). */
export type LibraryKind = 'ads' | 'tracking' | 'adid' | 'crashes' | 'push' | 'payments' | 'accounts' | 'support' | 'location' | 'plain';
export const LIBRARY_KINDS: Readonly<Record<Exclude<LibraryKind, 'plain'>, { does: string; names: string }>> = {
  ads: { does: 'shows ads', names: 'AdMob|Google IMA video ads|Unity Ads|Meta Audience Network|AppLovin|ironSource|Vungle|Chartboost|AdColony|Tapjoy|InMobi|MoPub|Start.io|Smaato|Pangle|Mintegral|Digital Turbine|Criteo|Amazon ads|Yandex Ads|myTarget|Ogury|PubMatic|Equativ|Taboola|Outbrain|Verve|BidMachine|Appodeal|Moloco|Prebid|Teads|Huawei Ads|adjoe' },
  tracking: { does: 'measures how the app is used', names: 'Google Analytics|Google Tag Manager|Play Install Referrer|Facebook App Events|Adjust|AppsFlyer|Kochava|Singular|Branch|Tenjin|Flurry|Amplitude|Mixpanel|Segment|Heap|Comscore|Nielsen|Localytics|mParticle|CleverTap|MoEngage|WebEngage|Braze|Leanplum|Iterable|Klaviyo|Salesforce Marketing Cloud|Adobe Experience Cloud|AppMetrica|Umeng|TalkingData|Sensors Data|myTracker|Microsoft Clarity|FullStory|Smartlook|UXCam|Contentsquare|Quantum Metric|Optimizely|LaunchDarkly|Statsig|Split|PostHog|RudderStack|Snowplow|Matomo|Countly' },
  adid: { does: 'reads the phone’s advertising ID', names: 'Google advertising ID' },
  crashes: { does: 'reports crashes and slowness', names: 'Firebase Crashlytics|Firebase Performance|New Relic|Datadog|Dynatrace|AppDynamics|Sentry|BugSnag|Instabug|Raygun|Rollbar|ACRA|Visual Studio App Center|Embrace|Bugly|OpenTelemetry' },
  push: { does: 'receives push messages', names: 'Firebase Cloud Messaging|Firebase In-App Messaging|OneSignal|Airship|Pushwoosh|Batch|JPush|Getui|Mi Push|OPPO Push|vivo Push' },
  payments: { does: 'takes payments', names: 'Google Play Billing|Google Pay|RevenueCat|Qonversion|Adapty|Superwall|Stripe|PayPal|Braintree|Adyen|Razorpay|Paytm|Klarna|SumUp|Square payments|Amazon Appstore|Alipay|Plaid' },
  accounts: { does: 'signs people in or shares with that service', names: 'Google sign-in|Firebase Authentication|Facebook Login|Facebook SDK|Microsoft sign-in|Okta|Auth0|AppAuth|WeChat|QQ|Weibo|Kakao|LINE|Naver|VK|Snap|TikTok|Twitter Kit|Spotify' },
  support: { does: 'lets people chat with the company', names: 'Zendesk|Intercom|Freshchat|Helpshift|Sendbird' },
  location: { does: 'follows where the phone is, for other companies', names: 'Radar|Foursquare|Gimbal|Estimote' },
};
const kindOf = new Map(Object.entries(LIBRARY_KINDS).flatMap(([kind, { names }]) => names.split('|').map((name) => [name, kind as LibraryKind] as const)));
export const libraryKind = (name: string): LibraryKind => kindOf.get(name) ?? 'plain';

/** Machine code that well-known libraries bring, by file name. */
const NATIVE: [RegExp, string][] = [
  [/^libflutter\.so$/u, 'Flutter'], [/^libapp\.so$/u, 'the app’s own Dart code'], [/^libreactnative\w*\.so$|^libhermes\w*\.so$|^libjsi\w*\.so$|^libfbjni\.so$|^libyoga\.so$|^libfolly\w*\.so$|^libglog\.so$|^libturbomodule\w*\.so$|^libreact_\w+\.so$/u, 'React Native'], [/^libjsc\.so$/u, 'a JavaScript engine'],
  [/^libunity\.so$|^libmain\.so$/u, 'Unity'], [/^libil2cpp\.so$/u, 'the game’s own code'], [/^lib(?:UE4|Unreal)\.so$/u, 'Unreal Engine, with the game’s own code'], [/^libgodot_android\.so$/u, 'Godot'],
  [/^libmono\w*(?:-\d[\w.]*)?\.so$|^libmonosgen[\w.-]*\.so$|^libxamarin[\w-]*\.so$|^libcoreclr\.so$/u, '.NET'], [/^libsqlcipher\.so$/u, 'an encrypted database'], [/^libsqlite\w*\.so$/u, 'a database'], [/^librealm\w*\.so$/u, 'Realm, a database'], [/^libmmkv\.so$/u, 'MMKV, which stores settings'], [/^libobjectbox\w*\.so$/u, 'ObjectBox, a database'],
  [/^lib(?:avcodec|avformat|avutil|swscale|swresample|avfilter|ffmpeg\w*)(?:[-_]\w+)?\.so$/u, 'FFmpeg, for video and sound'], [/^libvlc\w*\.so$/u, 'VLC'], [/^libexoplayer\w*\.so$/u, 'ExoPlayer'], [/^libjingle_peerconnection\w*\.so$|^libwebrtc\w*\.so$/u, 'WebRTC, for calls'],
  [/^libopencv\w*\.so$/u, 'OpenCV, for pictures'], [/^libtensorflowlite\w*\.so$/u, 'TensorFlow Lite'], [/^libbarhopper\w*\.so$/u, 'Google’s barcode reader'], [/^libmlkit\w*\.so$|^libmediapipe\w*\.so$/u, 'Google’s picture recognition'], [/^libZXing\w*\.so$|^libzxing\w*\.so$/iu, 'ZXing, a barcode reader'],
  [/^libimage_processing_util_jni\.so$|^libsurface_util_jni\.so$|^libimagepipeline\.so$|^libnative-imagetranscoder\.so$|^libnative-filters\.so$|^libgifimage\.so$|^libstatic-webp\.so$/u, 'picture handling'], [/^libpl_droidsonroids_gif\.so$/u, 'GIF pictures'], [/^librive-android\.so$|^liblottie\w*\.so$/u, 'animations'],
  [/^libcrashlytics\w*\.so$|^libsentry\w*\.so$|^libbugsnag\w*\.so$|^libBugly\w*\.so$|^libbreakpad\w*\.so$|^libcrashpad\w*\.so$/u, 'crash reports'], [/^libmapbox\w*\.so$|^libmaplibre\w*\.so$|^libgmm\w*\.so$|^libMapboxGL\w*\.so$/u, 'maps'], [/^libconscrypt\w*\.so$|^libssl\w*\.so$|^libcrypto\w*\.so$|^libsodium\w*\.so$|^libtink\w*\.so$/u, 'encryption'], [/^libcronet\w*\.so$/u, 'Cronet, for the network'],
  [/^libc\+\+_shared\.so$|^libgnustl_shared\.so$|^libomp\.so$/u, 'a C++ runtime'], [/^libandroidx\.graphics\.path\.so$|^libdatastore_shared_counter\.so$|^libprofileinstaller\w*\.so$/u, 'AndroidX'], [/^libQt\w+\.so$/u, 'Qt'], [/^libpython\w*\.so$/u, 'Python'], [/^libv8\w*\.so$|^libj2v8\w*\.so$|^libquickjs\w*\.so$/u, 'a JavaScript engine'], [/^libpdfium\w*\.so$|^libmodpdfium\w*\.so$/u, 'PDF files'], [/^libarcore\w*\.so$/u, 'ARCore'],
];
export const nativeFileWords = (name: string): string | null => NATIVE.find(([p]) => p.test(name))?.[1] ?? null;
