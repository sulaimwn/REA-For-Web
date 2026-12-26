// Studio heuristics: inferences REA doesn't make, always added with
// `origin.source = 'studio-heuristic'` and `inferred` evidence. They only add
// edges; they never change or remove REA facts.
import type { BridgeApiNode, EndpointAssessment, EndpointNode, StudioEdge, StudioNode } from '@rea-studio/schema';
import { toLocation } from './evidence.js';
import type { ReaSemanticNode } from './rea-types.js';

export const BRIDGE_MEMBER_READ = 'bridge-member-read';
export const ENDPOINT_SHAPE = 'endpoint-shape';

const URL_SCHEME = /^(https?|wss?):\/\/[^\s/]+/iu;
/** Names for kinds of document, most of them XML. They look like addresses, but nothing is fetched from them. */
const XML_NAMESPACE = /^https?:\/\/(?:(?:www\.)?w3\.org\/(?:\d{4}|XML|ns|TR\/)|schemas\.[\w.-]+(?:[/#]|$)|(?:www\.)?tempuri\.org(?:\/|$)|json-schema\.org\/|ogp\.me\/ns|purl\.(?:oclc\.)?org\/|ns\.[\w-]+\.com\/|xml\.(?:org|apache\.org)\/|xmlns\.|docs\.oasis-open\.org\/|relaxng\.org\/|(?:www\.)?topografix\.com\/GPX\/|xmlpull\.org\/|schema\.org(?:\/|$)|javax\.xml\.|iptc\.org\/std\/|dashif\.org\/|(?:www\.)?mozilla\.org\/(?:newlayout|keymaster|xbl|MPL|2004)\b|openoffice\.org\/20|(?:www\.)?microsoft\.com\/GroupPolicy\/|c2pa\.org\/|youtube\.com\/streaming\/|(?:www\.)?ccil\.org\/~cowan\/|[^?#]+\.(?:dtd|xsd|rng)(?:[?#]|$)|(?:www\.)?(?:aiim|npes)\.org\/|[^/?#]+\/(?:[^?#]*\/)?(?:ns|xmlns)(?:[/#]|$))/iu;
/** What the two ends of a call send along with sound and pictures goes by names like these. */
const CALL_EXTENSION = /^https?:\/\/[^/?#]+\/(?:[^?]*\/)?#?rtp-hdrext\/|rtp-header-extension$|^https?:\/\/www\.ietf\.org\/id\/draft-/iu;
/** `http://winscp.net/schema/session/1.0`. The same with https is as likely an address of an API. */
const SCHEMA = /^http:\/\/[^/?#]+\/(?:[^?#]*\/)?schemas?\/[^?]+$/iu;
/** `http://xml.org/sax/features/namespaces`: settings of XML readers. */
const XML_SETTING = /^http:\/\/[^/?#]+\/(?:[^?#]*\/)?(?:features?|propert(?:y|ies))\/[\w-]+$/iu;
/** Where a package keeps its own code, or its licence, as every package says of itself. */
const OF_A_PACKAGE = /^(?:git\+)?https?:\/\/(?:www\.)?(?:github|gitlab|bitbucket)\.(?:com|org)\/[\w.-]+\/[\w.-]+(?:\.git|\/(?:raw|blob)\/[^?#]*\/?(?:LICEN[CS]E|COPYING)[\w.-]*)(?:#[^/]*)?$/iu;
/** Something to go to: `example.com`, `localhost`, `127.0.0.1`, `[::1]`. `http://%s` is a pattern, and `https://images` the start of an address. */
const HOST = /^\w+:\/\/(?:[^\s/@?#]*@)?(?:(?:(?:[\w-]+\.)+[\w-]*[a-z0-9]|localhost|\[[\da-f:.]+\])(?::\d+)?|[\w-]+:\d+)(?=[/?#]|$)/iu;
/** Written for a person to put their own name in, or a name that's reserved for never being anybody's. */
const MADE_UP_HOST = /^\w+:\/\/(?:example\.(?!(?:com|net|org|edu)(?:[/:?#]|$))|your[-_]?(?:app|company|domain|host|instance|name|org(?:anization)?|project|server|site|subdomain|team|tenant|workspace)\b|[\w.-]+\.invalid(?=[/:?#]|$))/iu;
/** Google names what an app may do with an account like this. Nobody fetches it. */
const GOOGLE_SCOPE = /^https:\/\/www\.googleapis\.com\/auth\/[\w.]+$/u;
const METHOD_AND_PATH = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \/\S*$/u;
const PATH = /^\/[A-Za-z0-9_-]/u;
/** `call:fetch`, `call:request`, `call:l.fetch`, `call:octokit.request`: functions that make requests. */
const REQUEST_CALL = /^call:(?:[\w$]+\.)*(fetch|request)$/u;
/** `call:_client.post`, `call:axios.put`: methods that send a body; maps and headers have no such methods. */
const SEND_CALL = /^call:(?:[\w$]+\.)+(post|put|patch)$/u;
/** `call:_client.get`, `call:axios.delete`: `.get`/`.delete` also exist on maps, so the receiver must look like an HTTP client. */
const CLIENT_CALL = /^call:(?:[\w$]+\.)*[\w$]*(?:client|axios|http|api)\.(get|delete|head)$/iu;
/** `call:XA.CODES.get`, `call:headers.get`, `call:n.delete`: lookups in maps, headers or env. */
const LOOKUP_CALL = /^call:(?:[\w$]+\.)+(get|set|has|delete)$/u;

/**
 * Is this REA endpoint candidate a real network endpoint? REA 6.4.0 reports any string
 * passed to a `.get(...)`-like call as a candidate, so most are map keys, header names or
 * environment variables (87 of 89 in GitHub Desktop). Agreed rule (T012, `endpoint-shape`):
 * plausible when the value is an http(s)/ws(s) URL or `METHOD /path`, or a `/path` passed to
 * a fetch/request call or an HTTP client method (T078: `_client.post('/v1/messages')`);
 * otherwise, and for XML namespaces, unlikely. It never changes REA's node, value or evidence.
 */
export function assessEndpoint(n: Pick<EndpointNode, 'value' | 'mechanism'>): EndpointAssessment {
  const value = n.value.trim();
  const fn = REQUEST_CALL.exec(n.mechanism)?.[1];
  const verdict = (v: EndpointAssessment['verdict'], basis: string): EndpointAssessment => ({ verdict: v, heuristic: ENDPOINT_SHAPE, basis });
  const scheme = URL_SCHEME.exec(value)?.[1];
  if (scheme && !fn && n.mechanism === 'string-literal' && OF_A_PACKAGE.test(value)) return verdict('unlikely', 'Where a package keeps its own code or licence, as packages say of themselves.');
  if (scheme && !fn && (XML_NAMESPACE.test(value) || SCHEMA.test(value) || XML_SETTING.test(value) || CALL_EXTENSION.test(value))) return verdict('unlikely', 'The name of a kind of document, written like an address.');
  if (scheme && !fn && /^(?:string-literal|string-resource|string reference)$/u.test(n.mechanism) && !HOST.test(value)) return verdict('unlikely', 'It starts like an address, but names no server.');
  if (scheme && !fn && MADE_UP_HOST.test(value)) return verdict('unlikely', 'A made-up name, to show what an address looks like.');
  if (GOOGLE_SCOPE.test(value)) return verdict('unlikely', 'Google’s name for a kind of access to an account, written like an address.');
  if (scheme) return verdict('plausible', `A ${scheme.toLowerCase()}:// URL${fn ? ` passed to ${fn}` : ''}.`);
  if (METHOD_AND_PATH.test(value)) return verdict('plausible', `An HTTP method and path${fn ? ` passed to ${fn}` : ''}.`);
  if (fn && PATH.test(value)) return verdict('plausible', `A path passed to ${fn}.`);
  const clientMethod = (SEND_CALL.exec(n.mechanism) ?? CLIENT_CALL.exec(n.mechanism))?.[1];
  if (clientMethod && PATH.test(value)) return verdict('plausible', `A path passed to an HTTP client's .${clientMethod}().`);
  if (value === '') return verdict('unlikely', 'An empty string.');
  const lookup = LOOKUP_CALL.exec(n.mechanism)?.[1];
  if (lookup) return verdict('unlikely', `A key passed to .${lookup}(), like a map, header or environment lookup, not a network request.`);
  if (n.mechanism === 'property:path') return verdict('unlikely', 'A string in a `path` property, not a request URL.');
  return verdict('unlikely', 'Not a URL, an HTTP method and path, or a path passed to fetch/request.');
}

/** Adds an assessment to every endpoint candidate in place. Returns verdict counts. */
export function assessEndpoints(nodes: StudioNode[]): Record<EndpointAssessment['verdict'], number> {
  const counts = { plausible: 0, unlikely: 0 };
  for (const n of nodes) {
    if (n.kind !== 'endpoint') continue;
    n.assessment = assessEndpoint(n);
    counts[n.assessment.verdict]++;
  }
  return counts;
}

/**
 * Links renderer code to the contextBridge API it uses. REA records the bridge
 * (`contextBridge.exposeInMainWorld('notesApi', { save, ... })`) and, in its
 * semantic graph, property reads like `window.notesApi.save` (path
 * `['notesApi', 'save']`), but never connects them. When a read's first two
 * path segments equal a bridge's API key and one of its members, add
 * `<file> --calls--> <bridge-api>`. Matching is by name only, so confidence is
 * `medium`.
 */
export function linkBridgeMemberReads(semanticNodes: readonly ReaSemanticNode[], nodes: readonly StudioNode[]): StudioEdge[] {
  const bridges = new Map<string, BridgeApiNode[]>();
  for (const n of nodes) {
    if (n.kind !== 'bridge-api' || n.apiKey === null) continue;
    const list = bridges.get(n.apiKey);
    if (list) list.push(n);
    else bridges.set(n.apiKey, [n]);
  }
  if (bridges.size === 0) return [];
  const fileByPath = new Map<string, string>();
  for (const n of nodes) if (n.kind === 'file' && n.path !== '') fileByPath.set(n.path, n.id);

  const edges: StudioEdge[] = [];
  for (const s of semanticNodes) {
    const path = s.properties?.['property_path'];
    if (s.properties?.['operation_kind'] !== 'read' || !Array.isArray(path) || path.length < 2) continue;
    const [key, member] = path;
    if (typeof key !== 'string' || typeof member !== 'string') continue;
    const location = toLocation(s.evidence?.location);
    const fileId = location ? fileByPath.get(location.file) : undefined;
    if (!location || !fileId) continue;
    for (const bridge of bridges.get(key) ?? []) {
      if (!bridge.members.includes(member)) continue;
      edges.push({
        id: `heuristic:${BRIDGE_MEMBER_READ}:${s.node_id}:${bridge.id}`,
        source: fileId,
        target: bridge.id,
        relation: 'calls',
        origin: {
          source: 'studio-heuristic',
          heuristic: BRIDGE_MEMBER_READ,
          basis: `Reads window.${key}.${member}; a contextBridge API exposes '${key}' with member '${member}'.`,
        },
        evidence: {
          state: 'inferred',
          confidence: 'medium',
          authority: 'studio-heuristic',
          extractor: BRIDGE_MEMBER_READ,
          location,
          limitations: ['Matched by name only; not proven to be the same object at runtime.'],
        },
        details: { mechanism: `window.${key}.${member}` },
      });
    }
  }
  return edges;
}
