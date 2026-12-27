// Short questions in everyday words, such as "Does it have trackers?", that the map has an exact answer to. Anything
// longer, or that asks for a reason or a judgement, goes to the model.
import { nodesOf, permissionMeaning, type PhoneUse } from '@rea-studio/anatomy';
import type { AppIndex } from './tools.js';

/** What of the phone a question is about. The names are those of the features the map knows. */
const ABOUT_PHONE: [feature: string, words: RegExp, what: string][] = [
  ['camera', /\bcameras?\b/iu, 'the camera'],
  ['microphone', /\b(?:microphones?|mic|listen(?:s|ing)?|eavesdrop\w*|records? (?:me|sound|audio|my voice))\b/iu, 'the microphone'],
  ['location', /\b(?:locations?|gps|where (?:i am|i’m|i'm|the phone is))\b/iu, 'the phone’s location'],
  ['contacts', /\b(?:contacts|address book)\b/iu, 'the contacts'],
  ['messages', /\b(?:sms|texts|text messages?)\b/iu, 'text messages'],
  ['call-log', /\bcall (?:log|history)\b/iu, 'the call log'],
  ['calls', /\b(?:phone )?calls\b/iu, 'phone calls'],
  ['calendar', /\bcalendars?\b/iu, 'the calendar'],
  ['photos', /\b(?:photos?|pictures?|gallery|videos?)\b/iu, 'the photos and videos on the phone'],
  ['clipboard', /\b(?:clipboard|copied|copy and paste)\b/iu, 'the clipboard'],
  ['apps-list', /\b(?:installed|other) apps\b/iu, 'the list of installed apps'],
  ['others-notifications', /\bnotifications of other|other apps’ notifications\b/iu, 'other apps’ notifications'],
  ['accounts', /\baccounts\b/iu, 'the accounts on the phone'],
  ['bluetooth', /\bbluetooth\b/iu, 'Bluetooth'],
  ['nfc', /\bnfc\b/iu, 'NFC'],
  ['screen-recording', /\b(?:screen ?(?:shots?|record\w*)|records? (?:the|my) screen)\b/iu, 'the screen’s picture'],
];
const TRACKERS = /\b(?:track(?:ers?|ing|s)?|ads?|adverts?|advertis\w+|analytics|telemetry|spy(?:ing|ware)?|spies)\b/iu;
const PERMISSIONS = /\bpermissions?\b/iu;
const SERVERS = /\b(?:servers?|address(?:es)?|urls?|domains?|internet|online|network|cloud|uploads?|sends?|sent|sending|contact|connects?|talks? to|phones? home)\b/iu;
const INSTALLS = /\b(?:install(?:s|er|ing|ation)?|set ?up program|auto ?start\w*|starts? (?:by itself|automatically|on its own|with (?:windows|the system|my computer))|(?:at|on) (?:start-?up|login|boot)|runs? in the background)\b/iu;
/** Of a browser extension: what it learns about the person who has it. */
const WEBSITES = /\b(?:web ?sites?|sites|pages? (?:i|that)|tabs?|passwords?|(?:what|when) i type|typing|key ?(?:strokes?|logger|logs?)|browsing|histor(?:y|ies)|cookies|(?:see|read|watch|track|follow|spy on|record)s? (?:me|my|what i|everything|all)|spy(?:ing|ware)?|spies)\b/iu;
/** Of a code editor's: what it does with the computer of the person who has it. It may do anything, so that's a question of what's in its code. */
const RIGHTS = /\b(?:what (?:can|does|may|could) (?:it|this(?: extension)?) do|can (?:it|this(?: extension)?) (?:read|see|change|delete|edit|run|start|steal|use|access)|my (?:files?|computer|code|passwords?|keys?|clipboard|account|editor)|(?:what|when) i type|typing|rights|spy(?:ing|ware)?|(?:start|run|execute|launch)s? (?:other |any )?(?:programs?|commands?|scripts?|terminals?))\b/iu;
const STORES = /\b(?:stores?|stored|storage|saves?|saved|databases?|remembers?|keeps?)\b/iu;
/** These want more than a fact from the map. */
const DEEPER = /\b(?:why|explain|compare|contrast|versus|vs|should|safe|secure|security|danger\w*|risk\w*|legal|better|worse|malware|virus|trust|recommend|algorithm|exactly|payload|encrypt\w*|format)\b|[\w$]+\.[\w$]+\(|\w\(\)/iu;

const VERSION = String.raw`(?:version |v)?\d+(?:\.\d+)+`;
const WHAT_CHANGED = [
  /^(?:so |and |ok |tell me |show me )*what(?:[’']?s| is| was| are| has| have| did)? (?:all )?(?:changed|new|different|been (?:changed|added|removed)|the (?:changes|differences?|news))(?=\s*(?:[?!.,]|$)|\s+(?:in|since|here|about|with|now|between|from|there|after)\b)/iu,
  /\bwhat (?:did|does|do) (?:this|the|that|an?|its|their|your)? ?(?:last|latest|newest|new|recent)? ?(?:update|upgrade|release|version)s? (?:change|bring|add|remove|fix|do)\b/iu,
  new RegExp(String.raw`\b(?:changed?|changes|differences?|different|new|news|added|removed|gone|updates?)\b.*\b(?:since|between|compared|from|in|with|to)\b.* ${VERSION}\b`, 'iu'),
  /\b(?:release notes|change ?log)\b/iu,
];
/** Whether it's about what an update changed, which one map alone can't say. */
export const asksWhatChanged = (question: string): boolean => { const q = question.trim(); return q.length < 160 && WHAT_CHANGED.some((p) => p.test(q)); };

export type Everyday = { about: 'phone'; features: { id: string; what: string; use: PhoneUse | null }[] } | { about: 'trackers' | 'permissions' | 'servers' | 'stores' | 'installing' | 'npm-installing' | 'websites' | 'rights' };

export function everydayQuestion(app: AppIndex, question: string): Everyday | null {
  const q = question.trim();
  if (q.split(/\s+/u).length > 14 || DEEPER.test(q)) return null;
  const { ix, anatomy } = app;
  const isPhone = ix.project.target.appKind === 'android' && ix.reader !== 'REA';
  if (isPhone) {
    const features = ABOUT_PHONE.filter(([, words]) => words.test(q)).map(([id, , what]) => ({ id, what, use: anatomy.phone.find((u) => u.id === id) ?? null }));
    if (features.length && features.length <= 4) return { about: 'phone', features };
    if (TRACKERS.test(q)) return { about: 'trackers' };
  }
  if (ix.project.target.appKind === 'extension') { if (PERMISSIONS.test(q)) return { about: 'permissions' }; if (WEBSITES.test(q)) return { about: 'websites' }; }
  if (ix.project.target.appKind === 'editor-extension' && (PERMISSIONS.test(q) || TRACKERS.test(q) || RIGHTS.test(q))) return { about: 'rights' };
  if (INSTALLS.test(q) && ix.project.installer) return { about: 'installing' };
  if (ix.project.target.appKind === 'npm-package') { if (INSTALLS.test(q)) return { about: 'npm-installing' }; if (PERMISSIONS.test(q) || TRACKERS.test(q) || RIGHTS.test(q)) return { about: 'rights' }; }
  if (PERMISSIONS.test(q) && nodesOf(ix, 'android-permission').length) return { about: 'permissions' };
  if (SERVERS.test(q) && !STORES.test(q)) return { about: 'servers' };
  if (STORES.test(q) && !SERVERS.test(q)) return { about: 'stores' };
  return null;
}

/** Which permission a feature takes, for saying that the app doesn't ask for it either. */
export const asksFor = (app: AppIndex, feature: string): boolean => {
  const names: Record<string, RegExp> = { camera: /\.CAMERA$/u, microphone: /\.RECORD_AUDIO$/u, location: /_LOCATION$/u, contacts: /_CONTACTS$/u, messages: /_SMS$/u, 'call-log': /_CALL_LOG$/u, calendar: /_CALENDAR$/u, photos: /READ_MEDIA_|_EXTERNAL_STORAGE$/u, bluetooth: /\.BLUETOOTH/u, nfc: /\.NFC$/u };
  const name = names[feature];
  return name !== undefined && nodesOf(app.ix, 'android-permission').some((p) => name.test(p.name) && !permissionMeaning(p.name)?.reserved);
};
