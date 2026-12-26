// What of the phone each of Android's functions uses, and the same for a few well-known libraries. Only functions that do
// the thing count: having a `Location` in hand isn't asking for one. People judge an app by this, so what has a harmless
// use as well is left out: `getExternalFilesDir` is the app's own folder, `getPackagesForUid` says who is calling, and
// `getRunningAppProcesses` has long told an app about nothing but itself. Android's own were checked against its list of
// functions (platforms/android-36/data/api-versions.xml). What each feature is called is in anatomy's names/android-parts.ts.
const FEATURES = `
camera
  android.hardware.Camera: open takePicture startPreview
  android.hardware.camera2.CameraManager: openCamera
  android.hardware.camera2.CameraDevice: createCaptureSession
  androidx.camera.lifecycle.ProcessCameraProvider: getInstance bindToLifecycle
  androidx.camera.core.ImageCapture: takePicture
  androidx.camera.view.CameraController: takePicture bindToLifecycle
  com.google.android.gms.vision.CameraSource: start
  com.journeyapps.barcodescanner.BarcodeView: resume
flashlight
  android.hardware.camera2.CameraManager: setTorchMode turnOnTorchWithStrengthLevel
microphone
  android.media.AudioRecord: <init> startRecording
  android.media.MediaRecorder: setAudioSource
  android.speech.SpeechRecognizer: createSpeechRecognizer startListening
screen-recording
  android.media.projection.MediaProjectionManager: createScreenCaptureIntent getMediaProjection
  android.media.projection.MediaProjection: createVirtualDisplay
location
  android.location.LocationManager: getLastKnownLocation getCurrentLocation requestLocationUpdates requestSingleUpdate addNmeaListener registerGnssStatusCallback addProximityAlert
  com.google.android.gms.location.LocationServices: getFusedLocationProviderClient getGeofencingClient
  com.google.android.gms.location.FusedLocationProviderClient: getLastLocation getCurrentLocation requestLocationUpdates
  com.google.android.gms.location.GeofencingClient: addGeofences
  com.huawei.hms.location.FusedLocationProviderClient: getLastLocation requestLocationUpdates
movement
  com.google.android.gms.location.ActivityRecognitionClient: requestActivityUpdates requestActivityTransitionUpdates
  android.health.connect.HealthConnectManager: readRecords insertRecords aggregate
sensors
  android.hardware.SensorManager: registerListener requestTriggerSensor
bluetooth
  android.bluetooth.BluetoothAdapter: startDiscovery getBondedDevices enable listenUsingRfcommWithServiceRecord listenUsingInsecureRfcommWithServiceRecord startLeScan
  android.bluetooth.BluetoothDevice: connectGatt createBond createRfcommSocketToServiceRecord createInsecureRfcommSocketToServiceRecord
  android.bluetooth.BluetoothManager: openGattServer
  android.bluetooth.le.BluetoothLeScanner: startScan
  android.bluetooth.le.BluetoothLeAdvertiser: startAdvertising
nfc
  android.nfc.NfcAdapter: enableForegroundDispatch enableReaderMode
  android.nfc.tech.Ndef: writeNdefMessage getNdefMessage
  android.nfc.tech.IsoDep: transceive
usb
  android.hardware.usb.UsbManager: getDeviceList openDevice requestPermission
infrared
  android.hardware.ConsumerIrManager: transmit
wifi
  android.net.wifi.WifiManager: getConnectionInfo getScanResults startScan setWifiEnabled getConfiguredNetworks addNetwork enableNetwork startLocalOnlyHotspot addNetworkSuggestions
  android.net.wifi.WifiInfo: getBSSID getSSID
  android.net.wifi.p2p.WifiP2pManager: discoverPeers connect createGroup
nearby
  android.net.nsd.NsdManager: discoverServices registerService
  com.google.android.gms.nearby.connection.ConnectionsClient: startAdvertising startDiscovery
network-state
  android.net.ConnectivityManager: getActiveNetworkInfo getActiveNetwork getNetworkCapabilities getAllNetworkInfo registerNetworkCallback registerDefaultNetworkCallback isActiveNetworkMetered
network
  java.net.URL: openConnection openStream
  java.net.Socket: <init> connect
  java.net.ServerSocket: <init>
  java.net.DatagramSocket: <init> send
  java.net.MulticastSocket: <init>
  java.net.InetAddress: getByName getAllByName
  java.nio.channels.SocketChannel: open connect
  javax.net.ssl.SSLSocketFactory: createSocket
  javax.net.SocketFactory: createSocket
  android.net.Network: openConnection
  android.net.http.HttpEngine: newUrlRequestBuilder
  org.apache.http.client.HttpClient: execute
  org.apache.http.impl.client.DefaultHttpClient: <init> execute
  okhttp3.OkHttpClient: newCall newWebSocket
  okhttp3.Call: execute enqueue
  retrofit2.Retrofit$Builder: baseUrl build
  retrofit2.Call: execute enqueue
  com.squareup.okhttp.OkHttpClient: newCall
  com.android.volley.RequestQueue: add
  com.loopj.android.http.AsyncHttpClient: get post
  io.ktor.client.HttpClientKt: HttpClient
  io.ktor.client.statement.HttpStatement: execute
  io.socket.client.IO: socket
  org.java_websocket.client.WebSocketClient: connect
  org.eclipse.paho.client.mqttv3.MqttAsyncClient: connect
  io.grpc.ManagedChannelBuilder: forAddress forTarget
  org.chromium.net.CronetEngine: newUrlRequestBuilder
  com.apollographql.apollo.ApolloClient: query mutation
  com.apollographql.apollo3.ApolloClient: query mutation
downloads
  android.app.DownloadManager: enqueue
web-pages
  android.webkit.WebView: loadUrl loadData loadDataWithBaseURL postUrl evaluateJavascript
  androidx.browser.customtabs.CustomTabsIntent: launchUrl
contacts
  android.provider.ContactsContract$Contacts: openContactPhotoInputStream getLookupUri
messages
  android.telephony.SmsManager: sendTextMessage sendMultipartTextMessage sendMultimediaMessage sendDataMessage
  android.provider.Telephony$Sms$Intents: getMessagesFromIntent
calls
  android.telecom.TelecomManager: placeCall endCall acceptRingingCall
phone-line
  android.telephony.TelephonyManager: listen registerTelephonyCallback getLine1Number getSimOperator getSimOperatorName getNetworkOperator getNetworkOperatorName getAllCellInfo getCellLocation getVoiceMailNumber
  android.telephony.SubscriptionManager: getActiveSubscriptionInfoList getPhoneNumber
phone-id
  android.telephony.TelephonyManager: getDeviceId getImei getMeid getSubscriberId getSimSerialNumber
  android.os.Build: getSerial
  android.net.wifi.WifiInfo: getMacAddress
  java.net.NetworkInterface: getHardwareAddress
  com.google.android.gms.ads.identifier.AdvertisingIdClient: getAdvertisingIdInfo
  com.google.android.gms.ads.identifier.AdvertisingIdClient$Info: getId
  com.google.android.gms.appset.AppSetIdClient: getAppSetIdInfo
  androidx.ads.identifier.AdvertisingIdClient: getAdvertisingIdInfo
accounts
  android.accounts.AccountManager: getAccounts getAccountsByType getAuthToken addAccount addAccountExplicitly newChooseAccountIntent
sign-in
  com.google.android.gms.auth.api.signin.GoogleSignIn: getClient getLastSignedInAccount
  com.google.android.gms.auth.api.identity.SignInClient: beginSignIn
  androidx.credentials.CredentialManager: getCredential createCredential
  com.facebook.login.LoginManager: logIn logInWithReadPermissions
  net.openid.appauth.AuthorizationService: performAuthorizationRequest getAuthorizationRequestIntent
photos
  android.provider.MediaStore$Images$Media: insertImage getBitmap
  android.provider.MediaStore: createDeleteRequest createWriteRequest setRequireOriginal
shared-files
  android.media.MediaScannerConnection: scanFile
  android.os.Environment: getExternalStorageDirectory getExternalStoragePublicDirectory isExternalStorageManager
  androidx.documentfile.provider.DocumentFile: fromTreeUri fromSingleUri
notifications
  android.app.NotificationManager: notify createNotificationChannel
  androidx.core.app.NotificationManagerCompat: notify createNotificationChannel
stay-running
  android.app.Service: startForeground
vibration
  android.os.Vibrator: vibrate
  android.os.VibratorManager: vibrate
fingerprint
  android.hardware.fingerprint.FingerprintManager: authenticate
  android.hardware.biometrics.BiometricPrompt: authenticate
  androidx.biometric.BiometricPrompt: authenticate
  android.app.KeyguardManager: createConfirmDeviceCredentialIntent
clipboard
  android.content.ClipboardManager: getPrimaryClip setPrimaryClip addPrimaryClipChangedListener getText setText
alarms
  android.app.AlarmManager: set setExact setExactAndAllowWhileIdle setAndAllowWhileIdle setRepeating setInexactRepeating setAlarmClock setWindow
planned-work
  android.app.job.JobScheduler: schedule enqueue
  androidx.work.WorkManager: enqueue enqueueUniqueWork enqueueUniquePeriodicWork beginWith beginUniqueWork
  com.firebase.jobdispatcher.FirebaseJobDispatcher: schedule mustSchedule
awake
  android.os.PowerManager$WakeLock: acquire
  android.net.wifi.WifiManager$WifiLock: acquire
overlay
  android.provider.Settings: canDrawOverlays
apps-list
  android.content.pm.PackageManager: getInstalledPackages getInstalledApplications
app-usage
  android.app.usage.UsageStatsManager: queryUsageStats queryEvents queryAndAggregateUsageStats
installs
  android.content.pm.PackageInstaller: createSession openSession uninstall
  com.google.android.play.core.appupdate.AppUpdateManager: startUpdateFlowForResult getAppUpdateInfo
admin
  android.app.admin.DevicePolicyManager: lockNow wipeData resetPassword setCameraDisabled
accessibility
  android.accessibilityservice.AccessibilityService: getRootInActiveWindow performGlobalAction dispatchGesture takeScreenshot
others-notifications
  android.service.notification.NotificationListenerService: getActiveNotifications cancelNotification requestRebind
vpn
  android.net.VpnService: prepare protect
  android.net.VpnService$Builder: establish addRoute
settings-change
  android.provider.Settings$System: putInt putString putFloat putLong
  android.provider.Settings$Secure: putInt putString
  android.provider.Settings$Global: putInt putString
  android.bluetooth.BluetoothAdapter: disable
  android.app.NotificationManager: setInterruptionFilter
wallpaper
  android.app.WallpaperManager: setBitmap setStream setResource
playback
  android.media.MediaPlayer: start setDataSource
  android.media.AudioTrack: play
  android.media.SoundPool: play
  androidx.media3.exoplayer.ExoPlayer$Builder: build
  com.google.android.exoplayer2.ExoPlayer$Builder: build
  com.google.android.exoplayer2.SimpleExoPlayer$Builder: build
speech
  android.speech.tts.TextToSpeech: speak synthesizeToFile
printing
  android.print.PrintManager: print
encryption
  javax.crypto.Cipher: getInstance
  javax.crypto.Mac: getInstance
  javax.crypto.SecretKeyFactory: getInstance
  java.security.KeyPairGenerator: getInstance
  java.security.Signature: getInstance
  android.security.keystore.KeyGenParameterSpec$Builder: <init>
  androidx.security.crypto.EncryptedSharedPreferences: create
  androidx.security.crypto.EncryptedFile$Builder: build
purchases
  com.android.billingclient.api.BillingClient: launchBillingFlow queryProductDetailsAsync querySkuDetailsAsync startConnection
  com.android.vending.billing.IInAppBillingService: getBuyIntent getSkuDetails
  com.revenuecat.purchases.Purchases: configure purchase
  com.stripe.android.paymentsheet.PaymentSheet: presentWithPaymentIntent
code-recognition
  com.google.mlkit.vision.barcode.BarcodeScanning: getClient
  com.google.mlkit.vision.codescanner.GmsBarcodeScanning: getClient
  com.google.zxing.MultiFormatReader: decode decodeWithState
  com.google.zxing.integration.android.IntentIntegrator: initiateScan
picture-recognition
  com.google.mlkit.vision.text.TextRecognition: getClient
  com.google.mlkit.vision.face.FaceDetection: getClient
  com.google.mlkit.vision.label.ImageLabeling: getClient
  org.tensorflow.lite.Interpreter: run runForMultipleInputsOutputs
maps
  com.google.android.gms.maps.SupportMapFragment: getMapAsync
  com.google.android.gms.maps.MapView: getMapAsync
  org.osmdroid.views.MapView: setTileSource
  com.mapbox.maps.MapView: getMapboxMap
  org.maplibre.android.maps.MapView: getMapAsync
ads
  com.google.android.gms.ads.MobileAds: initialize
  com.google.android.gms.ads.AdView: loadAd
  com.google.android.gms.ads.BaseAdView: loadAd
  com.google.android.gms.ads.interstitial.InterstitialAd: load
  com.google.android.gms.ads.rewarded.RewardedAd: load
  com.google.android.gms.ads.AdLoader: loadAd loadAds
  com.facebook.ads.AudienceNetworkAds: initialize
  com.applovin.sdk.AppLovinSdk: initialize initializeSdk
  com.unity3d.ads.UnityAds: initialize show
tracking
  com.google.firebase.analytics.FirebaseAnalytics: logEvent setUserId setUserProperty
  com.google.android.gms.analytics.Tracker: send
  com.facebook.appevents.AppEventsLogger: logEvent activateApp
  com.appsflyer.AppsFlyerLib: init start logEvent
  com.adjust.sdk.Adjust: onCreate trackEvent
  com.mixpanel.android.mpmetrics.MixpanelAPI: track identify
  com.amplitude.api.AmplitudeClient: logEvent
  com.flurry.android.FlurryAgent: logEvent
  io.branch.referral.Branch: getAutoInstance getInstance
crash-reports
  com.google.firebase.crashlytics.FirebaseCrashlytics: recordException log setUserId
  io.sentry.Sentry: captureException captureMessage
  com.bugsnag.android.Bugsnag: start notify
  org.acra.ACRA: init
online-data
  com.google.firebase.firestore.FirebaseFirestore: collection document
  com.google.firebase.database.FirebaseDatabase: getReference
  com.google.firebase.storage.FirebaseStorage: getReference
  com.google.firebase.remoteconfig.FirebaseRemoteConfig: fetchAndActivate fetch
code-loading
  dalvik.system.DexClassLoader: <init>
  dalvik.system.InMemoryDexClassLoader: <init>
  dalvik.system.PathClassLoader: <init>
commands
  java.lang.Runtime: exec
  java.lang.ProcessBuilder: start
  com.topjohnwu.superuser.Shell: cmd su sh
`;

/** Fixed values that stand for one of the phone's lists, or for what makes it this one. */
const FIELDS = `
contacts: android.provider.ContactsContract*
call-log: android.provider.CallLog*
calendar: android.provider.CalendarContract*
messages: android.provider.Telephony$Sms* android.provider.Telephony$Mms*
photos: android.provider.MediaStore$Images* android.provider.MediaStore$Video* android.provider.MediaStore$Audio* android.provider.MediaStore$Files* android.provider.MediaStore$Downloads*
`;
/** The same lists by address, as in \`content://sms/inbox\`, and the settings that hold what makes a phone this one. */
const TEXTS: [feature: string, text: RegExp, name: string, isPlace?: false][] = [
  ['messages', /^content:\/\/(?:sms|mms|mms-sms)(?:\/|$)/u, 'Telephony.Sms'],
  ['call-log', /^content:\/\/call_log(?:\/|$)/u, 'CallLog.Calls'],
  ['contacts', /^content:\/\/(?:com\.android\.contacts|contacts)(?:\/|$)/u, 'ContactsContract'],
  ['calendar', /^content:\/\/com\.android\.calendar(?:\/|$)/u, 'CalendarContract'],
  ['phone-id', /^android_id$/u, 'Settings.Secure.ANDROID_ID', false],
  ['phone-id', /^deviceUniqueId$/u, 'MediaDrm.PROPERTY_DEVICE_UNIQUE_ID', false],
  ['root-check', /^(?:\/(?:system|vendor|data|sbin|su)(?:\/\w+)*\/su|com\.topjohnwu\.magisk|eu\.chainfire\.supersu|com\.noshufou\.android\.su|\/system\/app\/Superuser\.apk)$/u, 'signs of a rooted phone', false],
];

const byClass = new Map<string, Map<string, string>>();
let feature = '';
for (const line of FEATURES.trim().split('\n')) {
  if (!line.startsWith(' ')) { feature = line; continue; }
  const [name, functions] = line.trim().split(': ') as [string, string];
  const known = byClass.get(name) ?? new Map<string, string>();
  for (const f of functions.split(' ')) known.set(f, feature);
  byClass.set(name, known);
}
const fields = FIELDS.trim().split('\n').flatMap((line) => { const [is, starts] = line.split(': ') as [string, string]; return starts.split(' ').map((s) => ({ is, start: s.slice(0, -1) })); });

/**
 * Classes that every phone has. An app that brings an empty one of its own by such a name, so that calls to it look like
 * calls to its own code, still gets the phone's when it runs.
 */
const PHONES = new Set(['android.content.Context', 'android.content.ContextWrapper', 'android.content.Intent', 'android.content.ComponentName', 'android.content.BroadcastReceiver', 'android.content.ContentProvider', 'android.app.Activity', 'android.app.Service', 'android.app.Application', 'android.app.Fragment', 'android.database.sqlite.SQLiteOpenHelper', 'android.database.sqlite.SQLiteDatabase', 'android.preference.PreferenceManager', 'java.lang.Object', 'java.lang.Class', 'java.lang.System', 'java.lang.Thread', 'java.net.InetSocketAddress']);
export const isPhonesOwn = (name: string): boolean => /^(?:android|java|javax|dalvik)\./u.test(name) && (PHONES.has(name) || byClass.has(name) || ASKS.has(name) || fields.some((f) => name.startsWith(f.start)));

export const FEATURE_NAMES: ReadonlySet<string> = new Set([...[...byClass.values()].flatMap((m) => [...m.values()]), ...fields.map((f) => f.is), ...TEXTS.map(([is]) => is)]);
export const FEATURE_FUNCTIONS: ReadonlyMap<string, ReadonlyMap<string, string>> = byClass;

/** Functions that ask one of the phone's lists. An address alone may only be handed to another app, such as the calendar's own. */
/**
 * What libraries write in their logs, which gives them away when their names were cut. AndroidX, which nearly every app
 * has, looks up where the phone is, if it may, to know when the sun sets and the dark colors go on.
 */
export const LOGGED_BY_LIBRARIES: ReadonlySet<string> = new Set(['TwilightManager']);

const ASKS = new Map(Object.entries({
  'android.content.ContentResolver': 'query insert update delete bulkInsert applyBatch openInputStream openOutputStream openFileDescriptor openAssetFileDescriptor registerContentObserver loadThumbnail',
  'android.content.ContentProviderClient': 'query insert update delete bulkInsert applyBatch', 'android.content.CursorLoader': '<init> setUri', 'androidx.loader.content.CursorLoader': '<init> setUri', 'android.support.v4.content.CursorLoader': '<init> setUri',
  'android.content.AsyncQueryHandler': 'startQuery startInsert startUpdate startDelete', 'android.provider.CalendarContract$Instances': 'query', 'android.provider.CallLog$Calls': 'getLastOutgoingCall',
}).map(([name, functions]) => [name, new Set(functions.split(' '))]));
export const asksAList = (className: string, name: string): boolean => ASKS.get(className)?.has(name) ?? false;

/** What of the phone a function uses. Null for most. */
export function featureOf(className: string, name: string): string | null {
  return byClass.get(className)?.get(name) ?? (name === 'startForeground' && /Service$/u.test(className) ? 'stay-running' : null);
}
export function featureOfField(className: string, name: string): string | null {
  return /(?:^|_)URI$/u.test(name) ? fields.find((f) => className.startsWith(f.start))?.is ?? null : null;
}
export function featureOfText(text: string): { feature: string; name: string; isPlace: boolean } | null {
  const found = text.length < 80 && /^(?:content:|\/|com\.|eu\.|android_id$|deviceUniqueId$)/u.test(text) ? TEXTS.find(([, t]) => t.test(text)) : undefined;
  return found ? { feature: found[0], name: found[2], isPlace: found[3] !== false } : null;
}
