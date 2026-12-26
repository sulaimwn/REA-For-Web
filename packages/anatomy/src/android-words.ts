// Android's permission and intent names in plain words.
import { nodesOf, type NodeOf, type ProjectIndex } from './project.js';
import { table } from './tables.js';
import { wordFor } from './words.js';

/** `sensitive`: Android asks the user at run time, or sends them to settings, before the app gets it. */
export interface PermissionMeaning {
  label: string;
  sensitive: boolean;
  /** Only the phone's maker gets it. An ordinary app that lists it gets nothing. */
  reserved?: boolean;
}

const P = (label: string, sensitive = false): PermissionMeaning => ({ label, sensitive });
const PERMISSIONS: Record<string, PermissionMeaning> = {
  CAMERA: P('camera', true), RECORD_AUDIO: P('microphone', true),
  ACCESS_FINE_LOCATION: P('precise location', true), ACCESS_COARSE_LOCATION: P('rough location', true), ACCESS_BACKGROUND_LOCATION: P('location in the background', true),
  READ_CONTACTS: P('read contacts', true), WRITE_CONTACTS: P('change contacts', true), GET_ACCOUNTS: P('accounts on the phone', true),
  READ_CALENDAR: P('read the calendar', true), WRITE_CALENDAR: P('change the calendar', true),
  READ_SMS: P('read text messages', true), SEND_SMS: P('send text messages', true), RECEIVE_SMS: P('receive text messages', true), RECEIVE_MMS: P('receive picture messages', true), RECEIVE_WAP_PUSH: P('receive WAP messages', true),
  READ_PHONE_STATE: P('phone status and identity', true), READ_PHONE_NUMBERS: P('the phone number', true), CALL_PHONE: P('make calls', true), ANSWER_PHONE_CALLS: P('answer calls', true),
  READ_CALL_LOG: P('read the call log', true), WRITE_CALL_LOG: P('change the call log', true), PROCESS_OUTGOING_CALLS: P('see outgoing calls', true), ADD_VOICEMAIL: P('add voicemail', true), USE_SIP: P('internet calls', true),
  READ_EXTERNAL_STORAGE: P('read shared files', true), WRITE_EXTERNAL_STORAGE: P('write shared files', true), MANAGE_EXTERNAL_STORAGE: P('all files on the phone', true),
  READ_MEDIA_IMAGES: P('photos', true), READ_MEDIA_VIDEO: P('videos', true), READ_MEDIA_AUDIO: P('music and audio files', true), READ_MEDIA_VISUAL_USER_SELECTED: P('photos the user picks', true), ACCESS_MEDIA_LOCATION: P('where photos were taken', true),
  BODY_SENSORS: P('body sensors', true), BODY_SENSORS_BACKGROUND: P('body sensors in the background', true), ACTIVITY_RECOGNITION: P('physical activity', true),
  BLUETOOTH_CONNECT: P('paired Bluetooth devices', true), BLUETOOTH_SCAN: P('nearby Bluetooth devices', true), BLUETOOTH_ADVERTISE: P('be visible over Bluetooth', true), NEARBY_WIFI_DEVICES: P('nearby Wi-Fi devices', true), UWB_RANGING: P('distance to nearby devices', true),
  POST_NOTIFICATIONS: P('notifications', true), SYSTEM_ALERT_WINDOW: P('draw over other apps', true), WRITE_SETTINGS: P('change phone settings', true), REQUEST_INSTALL_PACKAGES: P('install apps', true), PACKAGE_USAGE_STATS: P('see which apps are used', true),
  SCHEDULE_EXACT_ALARM: P('exact alarms', true),
  INTERNET: P('internet'), ACCESS_NETWORK_STATE: P('see network status'), CHANGE_NETWORK_STATE: P('change network settings'), ACCESS_WIFI_STATE: P('see Wi-Fi details'), CHANGE_WIFI_STATE: P('change Wi-Fi'), CHANGE_WIFI_MULTICAST_STATE: P('Wi-Fi multicast'),
  BLUETOOTH: P('Bluetooth (older phones)'), BLUETOOTH_ADMIN: P('Bluetooth set-up (older phones)'), NFC: P('NFC'), TRANSMIT_IR: P('infrared'),
  VIBRATE: P('vibrate'), WAKE_LOCK: P('keep the phone awake'), RECEIVE_BOOT_COMPLETED: P('start with the phone'), USE_EXACT_ALARM: P('exact alarms'), SET_ALARM: P('set an alarm'),
  FOREGROUND_SERVICE: P('keep working while showing a notification'), REQUEST_IGNORE_BATTERY_OPTIMIZATIONS: P('ask to skip battery saving'), MODIFY_AUDIO_SETTINGS: P('change sound settings'),
  USE_BIOMETRIC: P('fingerprint or face unlock'), USE_FINGERPRINT: P('fingerprint unlock'), USE_FULL_SCREEN_INTENT: P('full-screen alerts'), QUERY_ALL_PACKAGES: P('see all installed apps'),
  GET_TASKS: P('see running apps'), KILL_BACKGROUND_PROCESSES: P('stop other apps’ background work'), EXPAND_STATUS_BAR: P('open the status bar'), DISABLE_KEYGUARD: P('skip the lock screen'), SET_WALLPAPER: P('set the wallpaper'),
  BROADCAST_STICKY: P('sticky broadcasts'), DOWNLOAD_WITHOUT_NOTIFICATION: P('download silently'), READ_SYNC_SETTINGS: P('read sync settings'), WRITE_SYNC_SETTINGS: P('change sync settings'), MANAGE_ACCOUNTS: P('manage accounts'), AUTHENTICATE_ACCOUNTS: P('act as an account provider'), USE_CREDENTIALS: P('use account sign-ins'),
  HIGH_SAMPLING_RATE_SENSORS: P('fast motion sensors'), DETECT_SCREEN_CAPTURE: P('notice screenshots'), RUN_USER_INITIATED_JOBS: P('long downloads'), REORDER_TASKS: P('bring itself to the front'), INSTALL_SHORTCUT: P('add home screen shortcuts'), READ_LOGS: P('read system logs'),
  READ_PROFILE: P('read the owner’s profile'), FLASHLIGHT: P('flashlight'), READ_CLIPBOARD_IN_BACKGROUND: P('read the clipboard in the background'),
};
const OTHERS: [RegExp, PermissionMeaning][] = [
  [/\.AD_ID$/u, P('the advertising ID')], [/\.vending\.BILLING$/u, P('in-app purchases')], [/c2dm\.permission\.RECEIVE$/u, P('push messages')], [/BIND_GET_INSTALL_REFERRER_SERVICE$/u, P('where the app was installed from')],
  [/ACCESS_ADSERVICES_/u, P('Android’s ad services')], [/\.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION$/u, P('internal: keeps its messages private')], [/\.CHECK_LICENSE$/u, P('Google Play licence check')],
  [/FOREGROUND_SERVICE_/u, P('one more reason to keep working in the background')], [/launcher\.permission\.|BADGE|badge/u, P('home screen icon badges')], [/\.permission\.C2D_MESSAGE$/u, P('internal: its own push messages')],
];

const HEALTH = /^android\.permission\.health\.(READ|WRITE)_(\w+)$/u;

/** Null for a permission this site doesn't know, such as another app's own. */
const AFTER: Record<string, string> = { tap: 'After a tap', 'long press': 'After a long press', choice: 'When something is chosen', switch: 'When a switch is flipped', touch: 'When the screen is touched', notification: 'From a notification, a widget or an alarm', later: 'Later' };
const RUNS: Record<string, string> = { tap: 'after a tap', 'long press': 'after a long press', choice: 'when something is chosen', switch: 'when a switch is flipped', touch: 'when the screen is touched', notification: 'from a notification, a widget or an alarm', later: 'later' };
/** Ends a sentence about something that was only set up: `a.onClick() runs after a tap`. */
export const runsWords = (when: string | undefined): string => (when === undefined ? undefined : wordFor(RUNS, when)) ?? 'later';
/** Starts a sentence about code that waits: `After a tap`. Null for code that runs right away. */
export const afterWords = (when: string | undefined): string | null => (when === undefined ? null : wordFor(AFTER, when) ?? AFTER['later']!);

type Component = NodeOf<'android-component'>;
/** One way into a part of the app: under its own name, or under another that has rules of its own. */
export interface Entry { part: Component; actions: readonly string[]; exported: boolean | null; permission: string | null | undefined; opens: readonly string[]; launcher: boolean; title: string | null }
export const entriesOf = (c: Component): Entry[] => [
  { part: c, actions: c.intentActions, exported: c.exported, permission: c.permission, opens: c.opens ?? [], launcher: c.launcher && !c.aliases?.some((a) => a.launcher), title: null },
  ...(c.aliases ?? []).map((a): Entry => ({ part: c, actions: a.intentActions, exported: a.exported, permission: a.permission, opens: a.opens, launcher: a.launcher, title: a.title ?? null })),
];
/** Before Android 12, a part that says what it answers to was open without saying so. */
export const isOpenDoor = (e: Pick<Entry, 'exported' | 'actions'>): boolean => e.exported === true || (e.exported === null && e.actions.some((a) => a !== 'android.intent.action.MAIN' && eventMeaning(a) === null));
/** Parts that other apps can start, besides the screen behind the icon: anyone's, and the ones that ask the caller for a permission first. */
export function openParts(ix: ProjectIndex): { free: Component[]; guarded: Component[] } {
  const open = nodesOf(ix, 'android-component').flatMap(entriesOf).filter((e) => isOpenDoor(e) && !e.launcher && !(e.part.launcher && e.actions.every((a) => a === 'android.intent.action.MAIN')));
  const free = [...new Set(open.filter((e) => typeof e.permission !== 'string').map((e) => e.part))];
  return { free, guarded: [...new Set(open.map((e) => e.part))].filter((c) => !free.includes(c)) };
}

export function permissionMeaning(name: string): PermissionMeaning | null {
  const short = name.replace(/^android\.permission\./u, '');
  const mine = Object.hasOwn(PERMISSIONS, short) ? PERMISSIONS[short]! : name.startsWith('com.android.launcher.permission.INSTALL_SHORTCUT') ? PERMISSIONS['INSTALL_SHORTCUT']! : OTHERS.find(([p]) => p.test(name))?.[1] ?? null;
  // How it's granted comes from Android's own list; the short label from ours, where there is one.
  const listed = table('android').ANDROID_PERMISSIONS.get(name);
  // Android asks about every kind of health data. New kinds arrive with every version.
  const health = HEALTH.exec(name);
  if (!listed) return mine ?? (health ? P(`${health[1] === 'READ' ? 'read' : 'add'} health data: ${health[2]!.toLowerCase().replaceAll('_', ' ')}`, true) : null);
  return { label: name.includes('FOREGROUND_SERVICE_') ? listed.to : mine?.label ?? listed.to, sensitive: listed.grant === 'asks' || listed.grant === 'settings', reserved: listed.grant === 'system' };
}

const VERSIONS: Record<number, string> = {
  14: '4.0', 15: '4.0', 16: '4.1', 17: '4.2', 18: '4.3', 19: '4.4', 20: '4.4', 21: '5.0', 22: '5.1', 23: '6', 24: '7.0', 25: '7.1', 26: '8.0', 27: '8.1',
  28: '9', 29: '10', 30: '11', 31: '12', 32: '12L', 33: '13', 34: '14', 35: '15', 36: '16',
};
/** `up to Android 9`, for a permission the app only asks for on older phones. */
export const upTo = (maxSdkVersion: number | null | undefined): string | null => (maxSdkVersion === null || maxSdkVersion === undefined ? null : `up to Android ${VERSIONS[maxSdkVersion] ?? `API ${maxSdkVersion}`}`);

const ACTIONS: Record<string, string> = {
  'android.intent.action.VIEW': 'open a link or file', 'android.intent.action.SEND': 'share something', 'android.intent.action.SEND_MULTIPLE': 'share several things', 'android.intent.action.SENDTO': 'write to someone',
  'android.intent.action.PICK': 'pick something', 'android.intent.action.GET_CONTENT': 'choose a file', 'android.intent.action.EDIT': 'edit something', 'android.intent.action.INSERT': 'add something', 'android.intent.action.SEARCH': 'search',
  'android.intent.action.DIAL': 'dial a number', 'android.intent.action.CALL': 'make a call', 'android.intent.action.PROCESS_TEXT': 'use selected text', 'android.intent.action.ASSIST': 'the assistant', 'android.intent.action.CREATE_SHORTCUT': 'make a shortcut',
  'android.media.action.IMAGE_CAPTURE': 'take a photo', 'android.nfc.action.NDEF_DISCOVERED': 'touch an NFC tag', 'android.nfc.action.TECH_DISCOVERED': 'touch an NFC tag', 'android.nfc.action.TAG_DISCOVERED': 'touch an NFC tag',
  'com.google.zxing.client.android.SCAN': 'scan a barcode', 'android.intent.action.APPLICATION_PREFERENCES': 'open its settings', 'com.android.vending.INSTALL_REFERRER': 'hear where the app was installed from',
  'android.media.action.STILL_IMAGE_CAMERA': 'open the camera', 'android.media.action.VIDEO_CAMERA': 'open the video camera', 'android.media.action.VIDEO_CAPTURE': 'record a video', 'android.media.action.STILL_IMAGE_CAMERA_SECURE': 'open the camera on the lock screen', 'android.media.action.IMAGE_CAPTURE_SECURE': 'take a photo on the lock screen',
  'android.intent.action.OPEN_DOCUMENT': 'choose a file', 'android.intent.action.CREATE_DOCUMENT': 'save a file', 'android.intent.action.OPEN_DOCUMENT_TREE': 'choose a folder', 'android.intent.action.RINGTONE_PICKER': 'choose a ringtone', 'android.intent.action.WEB_SEARCH': 'search the web',
  'android.intent.action.DELETE': 'remove an app', 'android.intent.action.UNINSTALL_PACKAGE': 'remove an app', 'android.intent.action.INSTALL_PACKAGE': 'install an app', 'android.intent.action.SET_WALLPAPER': 'set the wallpaper', 'android.speech.action.RECOGNIZE_SPEECH': 'turn speech into text', 'android.intent.action.SET_ALARM': 'set an alarm',
  'android.settings.SETTINGS': 'open the phone’s settings', 'android.settings.APPLICATION_DETAILS_SETTINGS': 'open the app’s page in the settings', 'android.settings.APP_NOTIFICATION_SETTINGS': 'open the app’s notification settings', 'android.settings.LOCATION_SOURCE_SETTINGS': 'open the location settings', 'android.settings.WIFI_SETTINGS': 'open the Wi-Fi settings',
  'android.settings.BLUETOOTH_SETTINGS': 'open the Bluetooth settings', 'android.settings.ACCESSIBILITY_SETTINGS': 'open the accessibility settings', 'android.settings.action.MANAGE_OVERLAY_PERMISSION': 'ask to draw over other apps', 'android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS': 'ask to run without battery limits', 'android.settings.USAGE_ACCESS_SETTINGS': 'ask to see which apps are used',
  'android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS': 'ask to read other apps’ notifications', 'android.settings.REQUEST_SCHEDULE_EXACT_ALARM': 'ask for exact alarms', 'android.settings.MANAGE_UNKNOWN_APP_SOURCES': 'ask to install apps', 'android.bluetooth.adapter.action.REQUEST_ENABLE': 'switch on Bluetooth',
};
const EVENTS: Record<string, string> = {
  'android.intent.action.BOOT_COMPLETED': 'the phone starts', 'android.intent.action.LOCKED_BOOT_COMPLETED': 'the phone starts, still locked', 'android.intent.action.QUICKBOOT_POWERON': 'the phone starts', 'android.intent.action.MY_PACKAGE_REPLACED': 'the app is updated',
  'android.intent.action.PACKAGE_REPLACED': 'an app is updated', 'android.intent.action.PACKAGE_ADDED': 'an app is installed', 'android.intent.action.PACKAGE_REMOVED': 'an app is removed', 'android.net.conn.CONNECTIVITY_CHANGE': 'the connection changes',
  'android.intent.action.ACTION_POWER_CONNECTED': 'charging starts', 'android.intent.action.ACTION_POWER_DISCONNECTED': 'charging stops', 'android.intent.action.BATTERY_LOW': 'the battery is low', 'android.intent.action.TIME_SET': 'the clock is changed', 'android.intent.action.TIMEZONE_CHANGED': 'the time zone changes',
  'android.intent.action.PHONE_STATE': 'a call starts or ends', 'android.provider.Telephony.SMS_RECEIVED': 'a text message arrives', 'android.intent.action.MEDIA_BUTTON': 'a media button is pressed', 'android.appwidget.action.APPWIDGET_UPDATE': 'its home screen widget refreshes',
  'com.google.firebase.MESSAGING_EVENT': 'a push message arrives', 'com.google.android.c2dm.intent.RECEIVE': 'a push message arrives', 'com.google.firebase.INSTANCE_ID_EVENT': 'its push address changes', 'android.bluetooth.device.action.ACL_CONNECTED': 'a Bluetooth device connects',
  'android.service.quicksettings.action.QS_TILE': 'its quick settings tile is used', 'android.service.notification.NotificationListenerService': 'any app shows a notification', 'android.accessibilityservice.AccessibilityService': 'accessibility events happen', 'android.view.InputMethod': 'someone types with it as a keyboard',
  'android.service.wallpaper.WallpaperService': 'it’s used as live wallpaper', 'android.net.VpnService': 'it’s used as a VPN', 'android.media.browse.MediaBrowserService': 'a media app or car connects', 'android.service.autofill.AutofillService': 'a form needs filling in', 'android.app.action.DEVICE_ADMIN_ENABLED': 'it’s made a device admin',
  'android.intent.action.SCREEN_OFF': 'the screen goes off', 'android.intent.action.SCREEN_ON': 'the screen comes on', 'android.intent.action.USER_PRESENT': 'the phone is unlocked', 'android.intent.action.USER_UNLOCKED': 'the phone is unlocked after a restart', 'android.intent.action.DREAMING_STARTED': 'the screen saver starts', 'android.intent.action.DREAMING_STOPPED': 'the screen saver ends',
  'android.intent.action.HEADSET_PLUG': 'headphones are plugged in or out', 'android.media.AUDIO_BECOMING_NOISY': 'headphones are pulled out', 'android.media.RINGER_MODE_CHANGED': 'the phone is set to ring or be silent', 'android.media.VOLUME_CHANGED_ACTION': 'the volume changes',
  'android.intent.action.TIME_TICK': 'another minute has passed', 'android.intent.action.DATE_CHANGED': 'the date changes', 'android.intent.action.LOCALE_CHANGED': 'the language changes', 'android.intent.action.CONFIGURATION_CHANGED': 'the screen is turned or a setting changes', 'android.intent.action.AIRPLANE_MODE': 'airplane mode is switched', 'android.intent.action.CLOSE_SYSTEM_DIALOGS': 'the home or recents button is pressed',
  'android.intent.action.BATTERY_CHANGED': 'the battery level changes', 'android.intent.action.BATTERY_OKAY': 'the battery is no longer low', 'android.os.action.POWER_SAVE_MODE_CHANGED': 'battery saver is switched', 'android.os.action.DEVICE_IDLE_MODE_CHANGED': 'the phone goes to sleep or wakes up', 'android.intent.action.DEVICE_STORAGE_LOW': 'the phone is nearly full',
  'android.intent.action.MEDIA_EJECT': 'a memory card is taken out', 'android.intent.action.MEDIA_UNMOUNTED': 'a memory card is switched off', 'android.intent.action.MEDIA_MOUNTED': 'a memory card is ready', 'android.intent.action.MEDIA_SCANNER_STARTED': 'the phone looks for new photos and music', 'android.intent.action.MEDIA_SCANNER_FINISHED': 'the phone has looked for new photos and music', 'android.intent.action.DOWNLOAD_COMPLETE': 'a download finishes',
  'android.bluetooth.adapter.action.STATE_CHANGED': 'Bluetooth is switched on or off', 'android.bluetooth.device.action.FOUND': 'a Bluetooth device is found', 'android.bluetooth.device.action.ACL_DISCONNECTED': 'a Bluetooth device is gone', 'android.bluetooth.device.action.BOND_STATE_CHANGED': 'a Bluetooth device is paired', 'android.bluetooth.a2dp.profile.action.CONNECTION_STATE_CHANGED': 'a Bluetooth speaker or headphones connect', 'android.bluetooth.headset.profile.action.CONNECTION_STATE_CHANGED': 'a Bluetooth headset connects',
  'android.net.wifi.SCAN_RESULTS': 'the phone has looked for Wi-Fi', 'android.net.wifi.WIFI_STATE_CHANGED': 'Wi-Fi is switched on or off', 'android.net.wifi.STATE_CHANGE': 'Wi-Fi connects or disconnects', 'android.location.PROVIDERS_CHANGED': 'location is switched on or off', 'android.nfc.action.ADAPTER_STATE_CHANGED': 'NFC is switched on or off',
  'android.hardware.usb.action.USB_DEVICE_ATTACHED': 'a USB device is plugged in', 'android.hardware.usb.action.USB_DEVICE_DETACHED': 'a USB device is pulled out', 'android.hardware.usb.action.USB_STATE': 'a USB cable is plugged in or out', 'android.accounts.LOGIN_ACCOUNTS_CHANGED': 'an account is added or removed', 'android.accounts.action.ACCOUNT_REMOVED': 'an account is removed',
  'android.app.action.APP_BLOCK_STATE_CHANGED': 'its notifications are blocked or allowed', 'android.app.action.NOTIFICATION_CHANNEL_BLOCK_STATE_CHANGED': 'one kind of its notifications is blocked or allowed', 'android.app.action.NOTIFICATION_CHANNEL_GROUP_BLOCK_STATE_CHANGED': 'some of its notifications are blocked or allowed', 'android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED': 'exact alarms are allowed',
  'android.intent.action.PACKAGE_CHANGED': 'an app is switched on or off', 'android.intent.action.PACKAGE_FULLY_REMOVED': 'an app is removed', 'android.intent.action.PACKAGE_DATA_CLEARED': 'an app’s data is wiped', 'android.intent.action.MANAGED_PROFILE_ADDED': 'a work profile is added', 'android.intent.action.MANAGED_PROFILE_REMOVED': 'a work profile is removed',
};
/** What another app or the user does to reach a component. */
export const actionMeaning = (action: string): string | null => wordFor(ACTIONS, action) ?? /^to (.+?)(?: (?:with|to|from|in) it)?$/u.exec(wordFor(table('android').ANDROID_ACTIONS, action) ?? '')?.[1] ?? null;
/** What the system announces to reach a component. */
export const eventMeaning = (action: string): string | null => wordFor(EVENTS, action) ?? /^when (.+)$/u.exec(wordFor(table('android').ANDROID_ACTIONS, action) ?? '')?.[1] ?? null;
export const shortAction = (action: string) => action.replace(/^android\.(intent\.action|service|net|provider|media|bluetooth)\./u, '').split('.').pop() ?? action;
