// The little that's needed of XML, which installers and packages say things in. However long such a text is, and whoever
// wrote it, each of these goes through it once.

const WORDS = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', '\'']]);
/** Text the way it was before it went into XML. */
export const plain = (text: string): string => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/giu, (as, ten?: string, sixteen?: string, word?: string) => {
  const code = ten ? parseInt(ten, 10) : parseInt(sixteen ?? '', 16);
  return word ? WORDS.get(word) ?? as : code <= 0x10ffff ? String.fromCodePoint(code) : as;
});

/** What each tag of that name says, whatever is in front of its name. */
export const tagsIn = (xml: string, name: string): Record<string, string>[] => Array.from(xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(\\s[^<>]*)>`, 'gu')), ([, inside]) =>
  Object.fromEntries(Array.from(inside!.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu), ([, key, value, other]) => [key!, plain(value ?? other!)])));

/** The text in each tag of that name. */
export const wordsIn = (xml: string, name: string): string[] => Array.from(xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^<>]*)?>([^<]+)<`, 'gu')), ([, text]) => plain(text!).trim());
