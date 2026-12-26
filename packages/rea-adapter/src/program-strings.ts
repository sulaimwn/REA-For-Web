// URLs, registry paths and data-file names among the strings of a compiled program, native or .NET. A string says
// what the program names, not what it does with it, so everything made from one is labeled as Studio's reading.
import type { Evidence, StudioEdge, StudioNode } from '@rea-studio/schema';

const URL_STRING = /^(https?|wss?):\/\/\S+$/u;
const REGISTRY_STRING = /^(Software|SOFTWARE|HKEY_[A-Z_]+|System|SYSTEM)\\\S/u;
/** `math.Log` is a function: an ending is in small letters or in capitals. */
const FILE_STRING = /^[\w .-]+\.(?:txt|json|db|sqlite|ini|log|cfg|xml|dat|TXT|JSON|DB|SQLITE|INI|LOG|CFG|XML|DAT)$/u;
/** `System.Xml` and `Newtonsoft.Json` are .NET libraries. */
const LIBRARY_NAME = /^(?:[A-Z]\w*\.)+(?:Json|Xml)$/u;

const CLASSIFICATION = 'native-string-classification';
export const STRING_REFERENCE = 'native-string-reference';
export const STRING_LIMITATION = 'Endpoint/storage classification and possible uses of string references are Studio heuristics, not REA-reported network or storage operations.';

export type StringNode = Extract<StudioNode, { kind: 'endpoint' | 'storage' }>;

export const isTellingString = (value: string) => URL_STRING.test(value) || REGISTRY_STRING.test(value) || (FILE_STRING.test(value) && !LIBRARY_NAME.test(value));

/** REA can be sure that a string is there. What it is for is only our reading of it. */
const ourReading = ({ confidence }: Evidence): Evidence['confidence'] => (confidence === 'exact' || confidence === 'high' ? 'medium' : confidence);

/** The node for a string that `isTellingString` accepts. */
export function stringNode(id: string, value: string, literal: Evidence): StringNode {
  const origin = { source: 'studio-heuristic' as const, heuristic: CLASSIFICATION, basis: `Classify the observed string ${JSON.stringify(value)} by its spelling.` };
  const classification: Evidence = { ...literal, state: 'inferred', confidence: ourReading(literal), authority: 'studio-heuristic', extractor: CLASSIFICATION,
    limitations: [...literal.limitations, 'A URL, registry path or file-name string does not prove network or storage use.'] };
  const base = { id, label: value, evidence: [literal, classification], origin, mechanism: 'string-literal' };
  return URL_STRING.test(value)
    ? { ...base, kind: 'endpoint', endpointKind: 'network', value }
    : { ...base, kind: 'storage', storageKind: REGISTRY_STRING.test(value) ? 'registry' : 'file', name: value };
}

/** From the code that refers to a string to the string. `basis` says how that is known. */
export function stringUse(source: string, node: StringNode, reference: Evidence, basis: string): StudioEdge {
  return {
    id: `${source}->${node.id}`, source, target: node.id, relation: node.kind === 'endpoint' ? 'calls' : 'persists_to',
    evidence: { ...reference, state: 'inferred', confidence: ourReading(reference), authority: 'studio-heuristic', extractor: STRING_REFERENCE, limitations: [...reference.limitations, 'The function references this string; how it uses it is not analyzed.'] },
    origin: { source: 'studio-heuristic', heuristic: STRING_REFERENCE, basis: `${basis} Studio infers a possible use from the string spelling.` },
    details: { mechanism: 'string reference' },
  };
}
