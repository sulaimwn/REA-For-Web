// What Android permissions and intent actions mean, and which classes come from libraries.
// Android permissions. Levels checked against AOSP's core/res/AndroidManifest.xml (Android 16).

export type PermissionGrant =
  /** A "dangerous" permission: Android 6+ asks the person in a pop-up, and it can be refused. */
  | 'asks'
  /** Special access: the person must switch it on in Settings. */
  | 'settings'
  /** Granted when the app is installed, without asking. */
  | 'install'
  /** Only the system or its maker's apps get it; an ordinary app that lists it gets nothing. */
  | 'system';

export interface PermissionMeaning { /** Finishes "This app asks to ...". */ to: string; grant: PermissionGrant; note?: string }

const perms = (grant: PermissionGrant, rows: string): [string, PermissionMeaning][] => rows.trim().split('\n').map((line) => {
  const [name, to, note] = line.trim().split(' | ') as [string, string, string?];
  return [name.includes('.') ? name : `android.permission.${name}`, { to, grant, ...(note ? { note } : {}) }];
});

export const ANDROID_PERMISSIONS: ReadonlyMap<string, PermissionMeaning> = new Map([
  ...perms('asks', `
    CAMERA | use the camera
    RECORD_AUDIO | record sound with the microphone
    ACCESS_FINE_LOCATION | see your precise location
    ACCESS_COARSE_LOCATION | see your approximate location
    ACCESS_BACKGROUND_LOCATION | see your location while the app is not open | Android 10 and later
    ACCESS_MEDIA_LOCATION | read where your photos were taken | Android 10 and later
    READ_CONTACTS | read your contacts
    WRITE_CONTACTS | change your contacts
    GET_ACCOUNTS | see the accounts on this phone
    READ_CALENDAR | read your calendar
    WRITE_CALENDAR | change your calendar
    READ_CALL_LOG | read your call history
    WRITE_CALL_LOG | change your call history
    PROCESS_OUTGOING_CALLS | see or redirect the calls you make | Replaced in Android 10
    READ_PHONE_STATE | see whether you are on a call and details of your phone line
    READ_PHONE_NUMBERS | read your phone number
    CALL_PHONE | make phone calls without the dialer
    ANSWER_PHONE_CALLS | answer phone calls
    ACCEPT_HANDOVER | continue a call that started in another app
    com.android.voicemail.permission.ADD_VOICEMAIL | add voicemails
    USE_SIP | make internet calls
    SEND_SMS | send text messages
    RECEIVE_SMS | receive text messages
    READ_SMS | read your text messages
    RECEIVE_MMS | receive picture messages
    RECEIVE_WAP_PUSH | receive WAP messages
    READ_CELL_BROADCASTS | read emergency and other broadcast messages
    BODY_SENSORS | read body sensors such as heart rate | Replaced by health permissions in Android 16
    BODY_SENSORS_BACKGROUND | read body sensors while the app is not open | Android 13 to 15
    ACTIVITY_RECOGNITION | see your movement, such as steps or cycling | Android 10 and later
    READ_EXTERNAL_STORAGE | read shared files | Has no effect for apps made for Android 13 and later
    WRITE_EXTERNAL_STORAGE | change shared files | Has no effect for apps made for Android 11 and later
    READ_MEDIA_IMAGES | read your photos | Android 13 and later
    READ_MEDIA_VIDEO | read your videos | Android 13 and later
    READ_MEDIA_AUDIO | read your music and other audio | Android 13 and later
    READ_MEDIA_VISUAL_USER_SELECTED | read the photos and videos you pick | Android 14 and later
    BLUETOOTH_SCAN | find nearby Bluetooth devices | Android 12 and later
    BLUETOOTH_CONNECT | connect to paired Bluetooth devices | Android 12 and later
    BLUETOOTH_ADVERTISE | make this phone visible to Bluetooth devices | Android 12 and later
    UWB_RANGING | measure the distance to nearby devices | Android 12 and later
    RANGING | measure the distance to nearby devices | Android 16 and later
    NEARBY_WIFI_DEVICES | find and connect to nearby Wi-Fi devices | Android 13 and later
    POST_NOTIFICATIONS | show notifications | Android 13 and later; earlier versions don't ask
    android.permission.health.READ_HEART_RATE | read your heart rate | Android 14 and later
    android.permission.health.READ_STEPS | read your step count | Android 14 and later
    android.permission.health.READ_SLEEP | read your sleep data | Android 14 and later
    android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND | read health data while the app is not open | Android 15 and later`),
  ...perms('settings', `
    SYSTEM_ALERT_WINDOW | draw over other apps
    WRITE_SETTINGS | change system settings
    MANAGE_EXTERNAL_STORAGE | read and change all shared files | Android 11 and later
    MANAGE_MEDIA | change photos and videos without asking each time | Android 12 and later
    REQUEST_INSTALL_PACKAGES | ask to install other apps
    PACKAGE_USAGE_STATS | see which apps you use and for how long
    SCHEDULE_EXACT_ALARM | start at exact times | Android 12 and later
    ACCESS_NOTIFICATION_POLICY | change Do Not Disturb | Listed as a normal permission, but the access itself is switched on in Settings
    TURN_SCREEN_ON | turn the screen on
    MANAGE_ONGOING_CALLS | see and control calls in progress
    MEDIA_ROUTING_CONTROL | choose where sound plays
    INTERACT_ACROSS_PROFILES | work across your personal and work profiles`),
  ...perms('install', `
    INTERNET | use the internet | Says nothing about which servers
    ACCESS_NETWORK_STATE | see whether you are connected
    ACCESS_WIFI_STATE | see Wi-Fi connections
    CHANGE_WIFI_STATE | connect to or leave Wi-Fi networks
    CHANGE_NETWORK_STATE | change network connections
    CHANGE_WIFI_MULTICAST_STATE | receive messages sent to every device on the Wi-Fi network
    BLUETOOTH | connect to paired Bluetooth devices | Up to Android 11
    BLUETOOTH_ADMIN | find and pair Bluetooth devices | Up to Android 11
    NFC | use NFC
    NFC_TRANSACTION_EVENT | notice NFC payments
    TRANSMIT_IR | use the infrared transmitter
    VIBRATE | vibrate
    FLASHLIGHT | use the flashlight
    WAKE_LOCK | keep the phone from sleeping
    RECEIVE_BOOT_COMPLETED | start when the phone starts
    FOREGROUND_SERVICE | keep working while showing a notification
    FOREGROUND_SERVICE_CAMERA | use the camera in a foreground service | Android 14 and later
    FOREGROUND_SERVICE_MICROPHONE | use the microphone in a foreground service | Android 14 and later
    FOREGROUND_SERVICE_LOCATION | use location in a foreground service | Android 14 and later
    FOREGROUND_SERVICE_DATA_SYNC | move data in a foreground service | Android 14 and later
    FOREGROUND_SERVICE_MEDIA_PLAYBACK | play sound or video in a foreground service | Android 14 and later
    FOREGROUND_SERVICE_MEDIA_PROJECTION | record the screen in a foreground service, after you agree | Android 14 and later
    FOREGROUND_SERVICE_PHONE_CALL | handle calls in a foreground service | Android 14 and later
    FOREGROUND_SERVICE_CONNECTED_DEVICE | talk to connected devices in a foreground service | Android 14 and later
    FOREGROUND_SERVICE_HEALTH | track health or fitness in a foreground service | Android 14 and later
    FOREGROUND_SERVICE_REMOTE_MESSAGING | pass on text messages in a foreground service | Android 14 and later
    FOREGROUND_SERVICE_SPECIAL_USE | run a foreground service for another purpose | Android 14 and later
    USE_FULL_SCREEN_INTENT | fill the screen for a call or alarm
    USE_EXACT_ALARM | start at exact times | Android 13 and later
    com.android.alarm.permission.SET_ALARM | set an alarm in your clock app
    REQUEST_IGNORE_BATTERY_OPTIMIZATIONS | ask to be left out of battery saving
    RUN_USER_INITIATED_JOBS | carry on long transfers you started | Android 14 and later
    USE_BIOMETRIC | check your fingerprint or face | The app never sees the fingerprint or face
    USE_FINGERPRINT | check your fingerprint | The app never sees the fingerprint
    QUERY_ALL_PACKAGES | see every app you have installed | Android 11 and later
    REQUEST_DELETE_PACKAGES | ask to remove apps
    KILL_BACKGROUND_PROCESSES | close other apps in the background
    GET_TASKS | see running apps | Older Android only
    REORDER_TASKS | bring apps to the front
    MODIFY_AUDIO_SETTINGS | change sound settings
    SET_WALLPAPER | change the wallpaper
    EXPAND_STATUS_BAR | open the notification shade
    DISABLE_KEYGUARD | turn off the lock screen when it has no secure lock
    HIDE_OVERLAY_WINDOWS | hide things drawn over it | Android 12 and later
    DETECT_SCREEN_CAPTURE | notice screenshots of it | Android 14 and later
    DETECT_SCREEN_RECORDING | notice screen recording | Android 15 and later
    HIGH_SAMPLING_RATE_SENSORS | read motion sensors at high speed | Android 12 and later
    READ_BASIC_PHONE_STATE | see the type of mobile network
    MANAGE_OWN_CALLS | show its own calls to the system
    READ_SYNC_SETTINGS | see account sync settings
    WRITE_SYNC_SETTINGS | change account sync settings
    READ_SYNC_STATS | see account sync history
    AUTHENTICATE_ACCOUNTS | add its own kind of account | Older Android only
    MANAGE_ACCOUNTS | add and remove accounts | Older Android only
    USE_CREDENTIALS | use accounts on the phone | Older Android only
    GET_PACKAGE_SIZE | see how much space apps use
    BROADCAST_STICKY | leave messages for other apps
    com.android.launcher.permission.INSTALL_SHORTCUT | add icons to the home screen
    com.android.launcher.permission.UNINSTALL_SHORTCUT | remove icons from the home screen
    com.android.vending.BILLING | sell things through Google Play
    com.android.vending.CHECK_LICENSE | check with Google Play that it was bought
    com.google.android.c2dm.permission.RECEIVE | receive push messages from Google
    com.google.android.gms.permission.AD_ID | read the phone's advertising ID
    com.google.android.gms.permission.ACTIVITY_RECOGNITION | see your movement, such as steps or cycling | Up to Android 9
    com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE | see which link led to its installation
    ACCESS_ADSERVICES_AD_ID | read the phone's advertising ID | Android 13 and later
    ACCESS_ADSERVICES_ATTRIBUTION | measure which ads led to actions | Android 13 and later
    ACCESS_ADSERVICES_TOPICS | get topics you may be interested in, for ads | Android 13 and later`),
  ...perms('system', `
    READ_LOGS | read the system log
    WRITE_SECURE_SETTINGS | change protected system settings
    INSTALL_PACKAGES | install apps without asking
    DELETE_PACKAGES | remove apps without asking
    READ_PRIVILEGED_PHONE_STATE | read the phone's serial numbers
    CAPTURE_AUDIO_OUTPUT | record what other apps play
    MOUNT_UNMOUNT_FILESYSTEMS | mount storage
    REBOOT | restart the phone
    SET_TIME | set the clock
    STATUS_BAR | control the status bar
    DUMP | read the state of system services
    BATTERY_STATS | read battery statistics
    BIND_ACCESSIBILITY_SERVICE | be the only one to start an accessibility service | Seen on a service: the app can offer to read the screen and act for you, once you switch it on
    BIND_NOTIFICATION_LISTENER_SERVICE | be the only one to start a notification listener | Seen on a service: the app can offer to read your notifications, once you switch it on
    BIND_DEVICE_ADMIN | be the only one to talk to a device administrator | Seen on a receiver: the app can offer to manage the phone, once you agree
    BIND_VPN_SERVICE | be the only one to start a VPN | Seen on a service: the app can offer a VPN
    BIND_INPUT_METHOD | be the only one to start a keyboard | Seen on a service: the app offers a keyboard`),
]);

/** AndroidX adds this one to every app that uses it; it protects the app from others and asks for nothing. */
export const ANDROID_OWN_RECEIVER_PERMISSION = /\.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION$/u;

/**
 * Library code that ends up inside Android apps, by package prefix. The adapter keeps classes that share a package with
 * a declared component, so `androidx.startup.InitializationProvider` and its neighbors arrive as "the app's classes".
 */
export const ANDROID_LIBRARY_PACKAGES: readonly { test: RegExp; name: string; hide?: true }[] = [
  { test: /^(?:androidx|android\.(?:support|arch|databinding)|com\.android\.support)\./u, name: 'AndroidX', hide: true },
  { test: /^(?:kotlinx?|org\.jetbrains)\./u, name: 'Kotlin', hide: true }, { test: /^(?:java|javax|jdk|sun|dalvik|libcore)\./u, name: 'Java', hide: true },
  { test: /^com\.google\.android\.(?:gms|datatransport)\./u, name: 'Google Play services', hide: true }, { test: /^com\.google\.firebase\./u, name: 'Firebase' }, { test: /^com\.google\.(?:android\.material|android\.play|android\.libraries|android\.exoplayer2|android\.flexbox|mlkit|zxing|gson|common|protobuf|crypto|errorprone|j2objc|auto|dagger)\b/u, name: 'Google libraries', hide: true }, { test: /^com\.google\.ads\./u, name: 'Google Ads' }, { test: /^com\.android\.(?:billingclient|vending)\./u, name: 'Google Play billing' },
  { test: /^com\.facebook\.(?:react|hermes|jni|yoga|soloader|fresco|imagepipeline|drawee|common|proguard)\b/u, name: 'React Native' }, { test: /^com\.facebook\./u, name: 'Facebook SDK' }, { test: /^(?:io\.flutter|dev\.flutter|dev\.fluttercommunity)\./u, name: 'Flutter' }, { test: /^org\.apache\.cordova\./u, name: 'Cordova' }, { test: /^com\.getcapacitor\./u, name: 'Capacitor' }, { test: /^com\.unity3d\./u, name: 'Unity' }, { test: /^(?:org\.godotengine|com\.epicgames)\./u, name: 'a game engine' }, { test: /^(?:mono|crc64\w*|microsoft\.maui|com\.microsoft\.maui)\./u, name: '.NET for Android' },
  { test: /^(?:okhttp3|okio|retrofit2|com\.squareup)\./u, name: 'Square libraries', hide: true }, { test: /^(?:io\.reactivex|rx|org\.reactivestreams)\./u, name: 'RxJava', hide: true }, { test: /^(?:dagger|javax\.inject|org\.koin|toothpick)\./u, name: 'dependency injection', hide: true }, { test: /^(?:com\.bumptech\.glide|coil\d?|com\.github\.chrisbanes|com\.airbnb)\./u, name: 'picture libraries', hide: true }, { test: /^(?:org\.(?:apache|json|xml|w3c|slf4j|bouncycastle|jsoup|greenrobot|intellij|checkerframework|chromium|webrtc|tensorflow)|com\.fasterxml|net\.sqlcipher|io\.(?:realm|ktor|netty|grpc|perfmark|opencensus|objectbox)|ch\.qos|timber|butterknife|leakcanary)\b/u, name: 'other libraries', hide: true },
  { test: /^(?:io\.sentry|com\.bugsnag|com\.crashlytics|io\.fabric|com\.instabug)\./u, name: 'crash reporting' }, { test: /^(?:com\.appsflyer|com\.adjust\.sdk|com\.amplitude|com\.mixpanel|com\.segment|com\.flurry|io\.branch|com\.kochava|com\.singular|com\.onesignal|com\.braze|com\.appboy|com\.clevertap|com\.leanplum|com\.newrelic|com\.datadog|com\.yandex\.metrica|io\.appmetrica|com\.umeng)\./u, name: 'usage statistics or push' }, { test: /^(?:com\.applovin|com\.ironsource|com\.vungle|com\.unity3d\.ads|com\.chartboost|com\.inmobi|com\.mbridge|com\.mopub|com\.adcolony|com\.tapjoy|com\.bytedance\.sdk|com\.smaato|com\.fyber|net\.pubnative|com\.startapp|com\.amazon\.device\.ads)\./u, name: 'advertising' }, { test: /^(?:com\.stripe|com\.paypal|com\.braintreepayments|com\.razorpay|com\.revenuecat|com\.adyen)\./u, name: 'payments' }, { test: /^(?:com\.auth0|com\.okta|net\.openid|com\.microsoft\.identity)\./u, name: 'sign-in' }, { test: /^(?:defpackage)\./u, name: 'renamed classes', hide: true },
];
export function androidLibraryOf(className: string): { name: string; hide: boolean } | null {
  const l = ANDROID_LIBRARY_PACKAGES.find((x) => x.test.test(className));
  return l ? { name: l.name, hide: l.hide === true } : null;
}

/** What an intent action means when a component listens for it. Finishes "Other apps or the system can use it ...". */
export const ANDROID_ACTIONS: Readonly<Record<string, string>> = {
  'android.intent.action.MAIN': 'to open it from the home screen', 'android.intent.action.VIEW': 'to open a link or file with it', 'android.intent.action.SEND': 'to share something to it', 'android.intent.action.SEND_MULTIPLE': 'to share several things to it', 'android.intent.action.SENDTO': 'to write a message with it', 'android.intent.action.EDIT': 'to edit something with it', 'android.intent.action.PICK': 'to pick something from it', 'android.intent.action.GET_CONTENT': 'to pick a file from it', 'android.intent.action.SEARCH': 'to search in it', 'android.intent.action.PROCESS_TEXT': 'on text you select', 'android.intent.action.DIAL': 'to dial a number', 'android.intent.action.CALL': 'to call a number',
  'android.intent.action.BOOT_COMPLETED': 'when the phone starts', 'android.intent.action.LOCKED_BOOT_COMPLETED': 'when the phone starts, before it is unlocked', 'android.intent.action.QUICKBOOT_POWERON': 'when the phone starts', 'android.intent.action.MY_PACKAGE_REPLACED': 'after the app is updated', 'android.intent.action.PACKAGE_ADDED': 'when an app is installed', 'android.intent.action.PACKAGE_REMOVED': 'when an app is removed', 'android.intent.action.PACKAGE_REPLACED': 'when an app is updated', 'android.intent.action.ACTION_POWER_CONNECTED': 'when charging starts', 'android.intent.action.ACTION_POWER_DISCONNECTED': 'when charging stops', 'android.intent.action.BATTERY_LOW': 'when the battery is low', 'android.intent.action.USER_PRESENT': 'when the phone is unlocked', 'android.intent.action.SCREEN_ON': 'when the screen turns on', 'android.intent.action.TIME_SET': 'when the clock changes', 'android.intent.action.TIMEZONE_CHANGED': 'when the time zone changes', 'android.intent.action.LOCALE_CHANGED': 'when the language changes', 'android.intent.action.DOWNLOAD_COMPLETE': 'when a download finishes', 'android.intent.action.PHONE_STATE': 'when a call starts or ends', 'android.intent.action.NEW_OUTGOING_CALL': 'when you make a call', 'android.intent.action.MEDIA_BUTTON': 'when a media button is pressed', 'android.intent.action.HEADSET_PLUG': 'when headphones are connected',
  'android.net.conn.CONNECTIVITY_CHANGE': 'when the connection changes', 'android.net.wifi.STATE_CHANGE': 'when Wi-Fi changes', 'android.bluetooth.adapter.action.STATE_CHANGED': 'when Bluetooth is switched on or off', 'android.provider.Telephony.SMS_RECEIVED': 'when a text message arrives', 'android.provider.Telephony.SMS_DELIVER': 'to be the texting app', 'android.appwidget.action.APPWIDGET_UPDATE': 'to show a home-screen widget', 'android.service.quicksettings.action.QS_TILE': 'as a quick settings button', 'android.service.wallpaper.WallpaperService': 'as a live wallpaper', 'android.service.dreams.DreamService': 'as a screen saver', 'android.view.InputMethod': 'as a keyboard', 'android.accessibilityservice.AccessibilityService': 'as an accessibility service', 'android.service.notification.NotificationListenerService': 'to read notifications, once you allow it', 'android.net.VpnService': 'as a VPN', 'android.app.action.DEVICE_ADMIN_ENABLED': 'to manage the phone, once you allow it', 'android.nfc.action.NDEF_DISCOVERED': 'when an NFC tag is read', 'android.nfc.action.TECH_DISCOVERED': 'when an NFC tag is read', 'android.hardware.usb.action.USB_DEVICE_ATTACHED': 'when a USB device is connected', 'com.google.firebase.MESSAGING_EVENT': 'to receive push messages', 'com.google.android.c2dm.intent.RECEIVE': 'to receive push messages', 'android.media.browse.MediaBrowserService': 'to browse its music', 'android.telecom.InCallService': 'to be the phone app', 'androidx.profileinstaller.action.INSTALL_PROFILE': 'to set up start-up speed data',
};
