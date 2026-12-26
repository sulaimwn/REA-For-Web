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
const AFTER: Record<string, string> = { tap: 'After a tap', 'long press': 'After a long press', choice: 'When something is chosen', switch: 'When a switch is flipped', touch: 'When the screen is touched', later: 'Later' };
/** Starts a sentence about code that waits: `After a tap`. Null for code that runs right away. */
export const afterWords = (when: string | undefined): string | null => (when === undefined ? null : wordFor(AFTER, when) ?? AFTER['later']!);

/** Parts that other apps can start, besides the screen behind the icon: anyone's, and the ones that ask the caller for a permission first. */
export function openParts(ix: ProjectIndex): { free: NodeOf<'android-component'>[]; guarded: NodeOf<'android-component'>[] } {
  const open = nodesOf(ix, 'android-component').filter((c) => c.exported === true && !c.launcher);
  return { free: open.filter((c) => typeof c.permission !== 'string'), guarded: open.filter((c) => typeof c.permission === 'string') };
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
  'com.google.zxing.client.android.SCAN': 'scan a barcode', 'android.intent.action.APPLICATION_PREFERENCES': 'open its settings',
};
const EVENTS: Record<string, string> = {
  'android.intent.action.BOOT_COMPLETED': 'the phone starts', 'android.intent.action.LOCKED_BOOT_COMPLETED': 'the phone starts, still locked', 'android.intent.action.QUICKBOOT_POWERON': 'the phone starts', 'android.intent.action.MY_PACKAGE_REPLACED': 'the app is updated',
  'android.intent.action.PACKAGE_REPLACED': 'an app is updated', 'android.intent.action.PACKAGE_ADDED': 'an app is installed', 'android.intent.action.PACKAGE_REMOVED': 'an app is removed', 'android.net.conn.CONNECTIVITY_CHANGE': 'the connection changes',
  'android.intent.action.ACTION_POWER_CONNECTED': 'charging starts', 'android.intent.action.ACTION_POWER_DISCONNECTED': 'charging stops', 'android.intent.action.BATTERY_LOW': 'the battery is low', 'android.intent.action.TIME_SET': 'the clock is changed', 'android.intent.action.TIMEZONE_CHANGED': 'the time zone changes',
  'android.intent.action.PHONE_STATE': 'a call starts or ends', 'android.provider.Telephony.SMS_RECEIVED': 'a text message arrives', 'android.intent.action.MEDIA_BUTTON': 'a media button is pressed', 'android.appwidget.action.APPWIDGET_UPDATE': 'its home screen widget refreshes',
  'com.google.firebase.MESSAGING_EVENT': 'a push message arrives', 'com.google.android.c2dm.intent.RECEIVE': 'a push message arrives', 'com.google.firebase.INSTANCE_ID_EVENT': 'its push address changes', 'android.bluetooth.device.action.ACL_CONNECTED': 'a Bluetooth device connects',
  'android.service.quicksettings.action.QS_TILE': 'its quick settings tile is used', 'android.service.notification.NotificationListenerService': 'any app shows a notification', 'android.accessibilityservice.AccessibilityService': 'accessibility events happen', 'android.view.InputMethod': 'someone types with it as a keyboard',
  'android.service.wallpaper.WallpaperService': 'it’s used as live wallpaper', 'android.net.VpnService': 'it’s used as a VPN', 'android.media.browse.MediaBrowserService': 'a media app or car connects', 'android.service.autofill.AutofillService': 'a form needs filling in', 'android.app.action.DEVICE_ADMIN_ENABLED': 'it’s made a device admin',
};
/** What another app or the user does to reach a component. */
export const actionMeaning = (action: string): string | null => wordFor(ACTIONS, action) ?? /^to (.+?)(?: (?:with|to|from|in) it)?$/u.exec(wordFor(table('android').ANDROID_ACTIONS, action) ?? '')?.[1] ?? null;
/** What the system announces to reach a component. */
export const eventMeaning = (action: string): string | null => wordFor(EVENTS, action) ?? /^when (.+)$/u.exec(wordFor(table('android').ANDROID_ACTIONS, action) ?? '')?.[1] ?? null;
export const shortAction = (action: string) => action.replace(/^android\.(intent\.action|service|net|provider|media|bluetooth)\./u, '').split('.').pop() ?? action;
