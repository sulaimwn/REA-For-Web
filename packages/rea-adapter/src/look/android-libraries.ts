// Libraries that Android apps bring along, by the start of their classes' names. The longest start that fits says which.
// Names are the ones their makers use. What each is for is in the site's own words, in anatomy's names/android-parts.ts.
const LIBRARIES = `
AndroidX: androidx android.support android.arch com.android.support
Jetpack Compose: androidx.compose org.jetbrains.compose com.google.accompanist
Room: androidx.room
WorkManager: androidx.work
Jetpack Navigation: androidx.navigation
CameraX: androidx.camera
ExoPlayer: androidx.media3 com.google.android.exoplayer com.google.android.exoplayer2
Material Components: com.google.android.material com.google.android.flexbox
Java for older phones: j$ java javax jdk sun
Kotlin: kotlin org.jetbrains.annotations org.intellij
Kotlin coroutines: kotlinx.coroutines
Kotlin serialization: kotlinx.serialization
Kotlin extras: kotlinx
Google advertising ID: com.google.android.gms.ads.identifier com.google.android.gms.internal.ads_identifier
Litho: com.facebook.litho com.facebook.rendercore
Yoga: com.facebook.yoga
Shimmer: com.facebook.shimmer
Facebook developer tools: com.facebook.stetho com.facebook.flipper com.facebook.rebound
AdMob: com.google.android.gms.ads com.google.ads com.google.android.gms.internal.ads
Google IMA video ads: com.google.ads.interactivemedia
Google Analytics: com.google.android.gms.analytics com.google.android.gms.measurement com.google.android.gms.internal.measurement com.google.firebase.analytics com.google.analytics
Google Tag Manager: com.google.android.gms.tagmanager com.google.tagmanager
Google Maps: com.google.android.gms.maps com.google.android.libraries.maps com.google.maps
Google Places: com.google.android.libraries.places
Google sign-in: com.google.android.gms.auth.api.signin.GoogleSignInClient com.google.android.gms.auth.api.signin.internal.SignInHubActivity com.google.android.gms.auth.api.identity com.google.android.gms.auth.api.credentials com.google.android.libraries.identity
Google Pay: com.google.android.gms.wallet
Google Cast: com.google.android.gms.cast
ML Kit: com.google.mlkit com.google.android.gms.vision com.google.android.gms.mlkit com.google.android.gms.internal.mlkit_vision_barcode
Google Play services: com.google.android.gms com.google.android.datatransport
Google consent form: com.google.android.ump
Google Play: com.google.android.play com.google.android.finsky
Google Play Billing: com.android.billingclient com.android.vending.billing
Play Install Referrer: com.android.installreferrer
Firebase Crashlytics: com.google.firebase.crashlytics com.crashlytics io.fabric
Firebase Cloud Messaging: com.google.firebase.messaging com.google.firebase.iid
Firebase Performance: com.google.firebase.perf
Firebase Remote Config: com.google.firebase.remoteconfig com.google.firebase.abt
Firebase Authentication: com.google.firebase.auth
Firebase In-App Messaging: com.google.firebase.inappmessaging
Cloud Firestore: com.google.firebase.firestore
Firebase Realtime Database: com.google.firebase.database
Firebase: com.google.firebase
ARCore: com.google.ar
Google VR: com.google.vr com.google.cardboard
MediaPipe: com.google.mediapipe
TensorFlow Lite: org.tensorflow com.google.ai.edge
Gson: com.google.gson
Protocol Buffers: com.google.protobuf com.google.protos
FlatBuffers: com.google.flatbuffers
Guava: com.google.common com.google.thirdparty com.google.errorprone com.google.j2objc
Tink: com.google.crypto.tink
ZXing: com.google.zxing com.journeyapps.barcodescanner me.dm7.barcodescanner
Google API client: com.google.api
Cronet: org.chromium.net
Chromium: org.chromium
Volley: com.android.volley
WebRTC: org.webrtc
gRPC: io.grpc
OpenTelemetry: io.opentelemetry io.opencensus
Dagger: dagger javax.inject
OkHttp: okhttp3 com.squareup.okhttp okhttp okio
Retrofit: retrofit2 retrofit
Picasso: com.squareup.picasso
Moshi: com.squareup.moshi
LeakCanary: leakcanary com.squareup.leakcanary shark
SQLDelight: com.squareup.sqldelight app.cash.sqldelight
Wire: com.squareup.wire
Square payments: com.squareup.sdk
Timber: timber.log com.jakewharton.timber
Butter Knife: butterknife
Glide: com.bumptech.glide
Coil: coil coil3
Fresco: com.facebook.fresco com.facebook.imagepipeline com.facebook.drawee com.facebook.imageutils com.facebook.imageformat com.facebook.cache com.facebook.common.memory
Universal Image Loader: com.nostra13.universalimageloader
Lottie: com.airbnb.lottie
Epoxy: com.airbnb.epoxy
Mavericks: com.airbnb.mvrx
android-gif-drawable: pl.droidsonroids
AndroidSVG: com.caverock.androidsvg
PhotoView: com.github.chrisbanes.photoview uk.co.senab.photoview
SubsamplingScaleImageView: com.davemorrissey.labs.subscaleview
MPAndroidChart: com.github.mikephil.charting
Material Dialogs: com.afollestad.materialdialogs
uCrop: com.yalantis.ucrop
Android Image Cropper: com.theartofdev.edmodo.cropper com.canhub.cropper
CircleImageView: de.hdodenhof.circleimageview
AndroidPdfViewer: com.github.barteksc com.shockwave.pdfium
Markwon: io.noties.markwon
jsoup: org.jsoup
ThreeTen: org.threeten com.jakewharton.threetenabp
Joda-Time: org.joda.time net.danlew.android.joda
RxJava: io.reactivex rx org.reactivestreams com.jakewharton.rxbinding com.jakewharton.rxrelay
EventBus: org.greenrobot.eventbus de.greenrobot.event
greenDAO: org.greenrobot.greendao de.greenrobot.dao
Realm: io.realm
ObjectBox: io.objectbox
DBFlow: com.raizlabs.android.dbflow com.dbflow5
ORMLite: com.j256.ormlite
SQLCipher: net.sqlcipher net.zetetic
MMKV: com.tencent.mmkv
Couchbase Lite: com.couchbase
Jackson: com.fasterxml.jackson org.codehaus.jackson
fastjson: com.alibaba.fastjson com.alibaba.fastjson2
Apache HttpClient: org.apache.http cz.msebera.android.httpclient
Apache Commons: org.apache.commons
Bouncy Castle: org.bouncycastle org.spongycastle
Conscrypt: org.conscrypt com.google.android.gms.org.conscrypt
SLF4J: org.slf4j
Rhino: org.mozilla.javascript
GeckoView: org.mozilla.geckoview org.mozilla.gecko
J2V8: com.eclipsesource.v8
Koin: org.koin
Kodein: org.kodein
Ktor: io.ktor
Apollo GraphQL: com.apollographql
Android Async HTTP: com.loopj.android.http
Ion: com.koushikdutta
Fast Android Networking: com.androidnetworking
Java-WebSocket: org.java_websocket
Socket.IO: io.socket
Paho MQTT: org.eclipse.paho
PubNub: com.pubnub
Pusher: com.pusher
Ably: io.ably
SignalR: com.microsoft.signalr microsoft.aspnet.signalr
Smack: org.jivesoftware.smack org.jivesoftware.smackx
Signal Protocol: org.signal.libsignal org.whispersystems.libsignal org.whispersystems.curve25519
Dexter: com.karumi.dexter
Flutter: io.flutter dev.flutter
Flutter plugins: io.flutter.plugins dev.fluttercommunity com.baseflow com.tekartik com.pichillilorenzo com.dexterous com.mr.flutter.plugin
React Native: com.facebook.react com.facebook.hermes com.facebook.jni com.facebook.soloader com.facebook.proguard com.facebook.debug com.facebook.systrace com.facebook.csslayout com.facebook.perftest com.facebook.fbreact com.facebook.common
React Native plugins: com.swmansion com.reactnativecommunity com.th3rdwave.safeareacontext com.horcrux.svg com.oblador com.learnium.RNDeviceInfo com.airbnb.android.react com.zoontek com.dylanvann.fastimage com.rnfs com.mrousavy com.shopify.reactnative com.RNFetchBlob com.brentvatne io.invertase com.henninghall com.imagepicker
Expo: expo host.exp versioned.host.exp
CodePush: com.microsoft.codepush
Cordova: org.apache.cordova
Capacitor: com.getcapacitor com.capacitorjs
Ionic: com.ionicframework io.ionic
Unity: com.unity3d.player com.unity bitter.jnibridge com.google.androidgamesdk
Unity Ads: com.unity3d.ads com.unity3d.services com.unity3d.scar com.unity3d.mediation
Unreal Engine: com.epicgames
Godot: org.godotengine
Cocos2d-x: org.cocos2dx com.cocos
libGDX: com.badlogic.gdx
Solar2D: com.ansca.corona
GameMaker: com.yoyogames
SDL: org.libsdl.app
Defold: com.defold com.dynamo.android
Ren'Py: org.renpy
Kivy: org.kivy
Chaquopy: com.chaquo.python
.NET for Android: mono com.xamarin net.dot.android net.dot.jni microsoft.maui crc64
Qt: org.qtproject
Delphi: com.embarcadero
Titanium: org.appcelerator ti.modules
NativeScript: com.tns org.nativescript
B4A: anywheresoftware.b4a
App Inventor: com.google.appinventor io.kodular io.makeroid com.kodular
Codename One: com.codename1
Meta Audience Network: com.facebook.ads
Facebook App Events: com.facebook.appevents
Facebook Login: com.facebook.login com.facebook.messenger
Facebook SDK: com.facebook.FacebookSdk com.facebook.internal com.facebook.core com.facebook.share com.facebook.applinks com.facebook.devicerequests com.facebook.gamingservices
Facebook libraries: com.facebook
AppLovin: com.applovin
ironSource: com.ironsource com.ironsrc
Vungle: com.vungle
Chartboost: com.chartboost
AdColony: com.adcolony
Tapjoy: com.tapjoy
InMobi: com.inmobi
MoPub: com.mopub
Start.io: com.startapp
Smaato: com.smaato
Pangle: com.bytedance.sdk com.bykv com.pangle com.pgl
Mintegral: com.mbridge com.mintegral
Digital Turbine: com.fyber com.digitalturbine
Criteo: com.criteo
Amazon ads: com.amazon.device.ads com.amazon.aps
Yandex Ads: com.yandex.mobile.ads
myTarget: com.my.target
Ogury: com.ogury io.presage
PubMatic: com.pubmatic
Equativ: com.smartadserver
Taboola: com.taboola
Outbrain: com.outbrain
Verve: net.pubnative com.verve
BidMachine: io.bidmachine
Appodeal: com.appodeal com.explorestack
Moloco: com.moloco
Prebid: org.prebid
Teads: tv.teads
Huawei Ads: com.huawei.hms.ads com.huawei.openalliance
Adjust: com.adjust.sdk
AppsFlyer: com.appsflyer
Kochava: com.kochava
Singular: com.singular.sdk
Branch: io.branch
Tenjin: com.tenjin
adjoe: io.adjoe
Flurry: com.flurry
Amplitude: com.amplitude
Mixpanel: com.mixpanel
Segment: com.segment
Heap: com.heapanalytics
Comscore: com.comscore
Nielsen: com.nielsen
Localytics: com.localytics
mParticle: com.mparticle
CleverTap: com.clevertap
MoEngage: com.moengage
WebEngage: com.webengage
Braze: com.braze com.appboy bo.app
Leanplum: com.leanplum
Airship: com.urbanairship
OneSignal: com.onesignal
Pushwoosh: com.pushwoosh
Batch: com.batch.android
Iterable: com.iterable
Klaviyo: com.klaviyo
Salesforce Marketing Cloud: com.salesforce.marketingcloud com.exacttarget
Adobe Experience Cloud: com.adobe.marketing com.adobe.mobile
AppMetrica: com.yandex.metrica io.appmetrica
Umeng: com.umeng
TalkingData: com.talkingdata com.tendcloud
Sensors Data: com.sensorsdata
JPush: cn.jpush cn.jiguang
Getui: com.igexin com.getui
Mi Push: com.xiaomi.mipush com.xiaomi.push com.xiaomi.xmpush
Huawei Mobile Services: com.huawei.hms com.huawei.agconnect com.huawei.hianalytics
OPPO Push: com.heytap
vivo Push: com.vivo.push
Baidu: com.baidu
Amap: com.amap.api com.autonavi com.loc
WeChat: com.tencent.mm.opensdk
QQ: com.tencent.connect com.tencent.tauth com.tencent.open
Bugly: com.tencent.bugly
Tencent: com.tencent
Alipay: com.alipay
Weibo: com.sina.weibo
Alibaba: com.alibaba com.taobao com.aliyun
Kakao: com.kakao
LINE: com.linecorp
Naver: com.naver com.navercorp
VK: com.vk
myTracker: com.my.tracker
Snap: com.snapchat.kit com.snap.creativekit com.snap.loginkit
TikTok: com.tiktok com.bytedance.sdk.open
Twitter Kit: com.twitter.sdk
Spotify: com.spotify.android com.spotify.sdk com.spotify.protocol
New Relic: com.newrelic
Datadog: com.datadog
Dynatrace: com.dynatrace
AppDynamics: com.appdynamics
Sentry: io.sentry
BugSnag: com.bugsnag
Instabug: com.instabug
Raygun: com.raygun
Rollbar: com.rollbar
ACRA: org.acra
Visual Studio App Center: com.microsoft.appcenter net.hockeyapp
Embrace: io.embrace
Microsoft Clarity: com.microsoft.clarity
FullStory: com.fullstory
Smartlook: com.smartlook
UXCam: com.uxcam
Contentsquare: com.contentsquare com.hotjar
Quantum Metric: com.quantummetric
Optimizely: com.optimizely
LaunchDarkly: com.launchdarkly
Statsig: com.statsig
Split: io.split
PostHog: com.posthog
RudderStack: com.rudderstack io.rudderstack
Snowplow: com.snowplowanalytics
Matomo: org.matomo org.piwik
Countly: ly.count.android
RevenueCat: com.revenuecat
Qonversion: com.qonversion io.qonversion
Adapty: com.adapty
Superwall: com.superwall
Stripe: com.stripe
PayPal: com.paypal
Braintree: com.braintreepayments
Adyen: com.adyen
Razorpay: com.razorpay
Paytm: com.paytm
Klarna: com.klarna
SumUp: com.sumup
Samsung SDK: com.samsung.android.sdk com.sec.android
Amazon Appstore: com.amazon.device.iap com.amazon.device.drm
AWS: com.amazonaws com.amplifyframework aws.sdk aws.smithy
Microsoft sign-in: com.microsoft.identity com.microsoft.aad
Okta: com.okta
Auth0: com.auth0
AppAuth: net.openid.appauth
Plaid: com.plaid
Onfido: com.onfido
Jumio: com.jumio
Zendesk: zendesk com.zendesk com.zopim
Intercom: io.intercom com.intercom
Freshchat: com.freshchat com.freshworks
Helpshift: com.helpshift
Sendbird: com.sendbird
Stream: io.getstream
Twilio: com.twilio tvi.webrtc
Vonage: com.opentok com.vonage
Agora: io.agora
Zoom: us.zoom com.zipow
Jitsi: org.jitsi
LiveKit: io.livekit
Mapbox: com.mapbox
MapLibre: org.maplibre
osmdroid: org.osmdroid
HERE: com.here
ArcGIS: com.esri
TomTom: com.tomtom
Yandex MapKit: com.yandex.mapkit com.yandex.runtime
Radar: io.radar
Foursquare: com.foursquare
Gimbal: com.gimbal
Estimote: com.estimote
AltBeacon: org.altbeacon
Nordic Bluetooth: no.nordicsemi
RxAndroidBle: com.polidea.rxandroidble com.polidea.rxandroidble2 com.polidea.rxandroidble3
libVLC: org.videolan
ijkplayer: tv.danmaku.ijk
FFmpegKit: com.arthenica
JavaCV: org.bytedeco
OpenCV: org.opencv
JW Player: com.jwplayer com.longtailvideo
Bitmovin: com.bitmovin
Android YouTube Player: com.pierfrancescosoffritti
YouTube player: com.google.android.youtube
Zip4j: net.lingala.zip4j
XZ: org.tukaani.xz
libsu: com.topjohnwu.superuser
libsuperuser: eu.chainfire.libsuperuser
Shizuku: rikka.shizuku moe.shizuku
RootBeer: com.scottyab.rootbeer
JNA: com.sun.jna
OpenCSV: com.opencsv
Vosk: org.vosk
Porcupine: ai.picovoice
`;

const byStart = new Map<string, string>();
for (const line of LIBRARIES.trim().split('\n')) {
  const [name, starts] = line.split(': ') as [string, string];
  for (const start of starts.split(' ')) byStart.set(start, name);
}

export const LIBRARY_NAMES: ReadonlySet<string> = new Set(byStart.values());

/** The library a class came with, judging by its name. Null for any other class. */
/** What nearly every app is built with. Which of its functions calls them says nothing about it. */
export const isEverywhere = (library: string): boolean => /^(?:AndroidX|Jetpack|Room$|WorkManager|Material|Java|Kotlin|Guava|Dagger|Gson|Moshi|RxJava|Protocol|FlatBuffers|Google Play services$|Firebase$|Tink|Timber|OkHttp|Okio)/u.test(library);

export function libraryOf(className: string): string | null {
  // Xamarin gives its classes a package named after a checksum.
  if (className.startsWith('crc64')) return '.NET for Android';
  // One leftover class for an account says nothing about signing in, so a few libraries are told by the class that does the work.
  const itself = byStart.get(className.split('$', 1)[0]!);
  if (itself) return itself;
  for (let end = className.lastIndexOf('.'); end > 0; end = className.lastIndexOf('.', end - 1)) {
    const name = byStart.get(className.slice(0, end));
    if (name) return name;
  }
  return null;
}
