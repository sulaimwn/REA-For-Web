// Names of functions the way their authors wrote them. Compilers pack a function's class and parameters into its name.
import { className } from './classes.js';

/** `_ZN5Notes4saveERKSs` → `Notes::save`, `?save@Notes@@QEAAXXZ` → `Notes::save`. What it takes is left out. Others stay as they are. */
export function readableSymbol(name: string): string {
  const plain = /^_{1,3}Z/u.test(name) ? name.replace(/^_+Z/u, '_Z') : name;
  if (plain.startsWith('_Z')) return itanium(plain.slice(2)) ?? name;
  if (name.startsWith('?') || name.startsWith('.?')) return microsoft(name) ?? name;
  const swift = /^_?\$[sS](.+)$/u.exec(name)?.[1];
  if (swift) return swiftName(swift) ?? name;
  return name;
}

function itanium(s: string): string | null {
  let at = 0;
  /** A name with its length in front. */
  const word = (): string | null => {
    const digits = /^\d+/u.exec(s.slice(at, at + 5))?.[0];
    if (!digits) return null;
    const text = s.slice(at + digits.length, at + digits.length + Number(digits));
    at += digits.length + Number(digits);
    return text.length === Number(digits) ? text : null;
  };
  /** What a template is made for: read past, up to its end. */
  const skipTemplate = () => {
    for (let depth = 0; at < s.length;) {
      const c = s[at]!;
      if (/\d/u.test(c)) { if (word() === null) return; continue; }
      at++;
      if (c === 'I' || c === 'N' || c === 'X' || c === 'L' || c === 'J' || c === 'F') depth++; else if (c === 'E' && --depth === 0) return;
      else if (c === 'S') { if (/[a-z]/u.test(s[at] ?? '')) at++; else { while (s[at] !== '_' && at < s.length) at++; at++; } }
    }
  };
  if (/^(?:T[VTIS]|G|Th|Tv)/u.test(s)) return null;
  const parts: string[] = [];
  const isNested = s[0] === 'N';
  if (isNested) { at = 1; while (/[KVrRO]/u.test(s[at] ?? '')) at++; } else if (s[0] === 'L') at = 1;
  while (at < s.length && parts.length < 24) {
    const c = s[at]!;
    if (/\d/u.test(c)) { const w = word(); if (w === null) return null; parts.push(w.startsWith('_GLOBAL__N') ? '(file)' : w); } else if (s.startsWith('St', at)) { at += 2; parts.push('std'); } else if (c === 'S' && isNested) { const more = /^S(?:[abiosd]|[0-9A-Z]*_)/u.exec(s.slice(at))?.[0]; if (!more) return null; at += more.length; parts.push(({ Sa: 'std::allocator', Sb: 'std::basic_string', Ss: 'std::string', Si: 'std::istream', So: 'std::ostream', Sd: 'std::iostream' } as Record<string, string>)[more] ?? ''); } else if (c === 'I') skipTemplate();
    else if (/^C[1-5I]/u.test(s.slice(at))) { at += 2; parts.push(parts.at(-1) ?? ''); } else if (/^D[0-5]/u.test(s.slice(at))) { at += 2; parts.push(`~${parts.at(-1) ?? ''}`); } else if (c === 'L') at++;
    else if (c === 'B') { at++; if (word() === null) return null; } else if (c === 'E') break;
    else { const op = /^(?:[a-z][a-zA-Z])/u.exec(s.slice(at))?.[0]; if (!op || !isNested) break; at += 2; parts.push('operator'); if (op === 'cv') break; }
    if (!isNested && c !== 'S' && c !== 'L') break;
  }
  // Rust writes its names the same way, with a fingerprint at the end.
  const own = parts.filter((p) => p && p !== '(file)' && p !== '__1' && p !== '__ndk1' && !/^h[0-9a-f]{16}$/u.test(p));
  const text = own.join('::').replace(/\$LT\$/gu, '<').replace(/\$GT\$/gu, '>').replace(/\$RF\$/gu, '&').replace(/\$BP\$/gu, '*').replace(/\$C\$/gu, ',').replace(/\$u([0-9a-f]{2,4})\$/gu, (_, h: string) => String.fromCharCode(parseInt(h, 16))).replaceAll('..', '::').replace(/(^|::)_</gu, '$1<');
  return text || null;
}

/** How Microsoft's compiler writes functions that have a sign or a job instead of a name. */
const SIGNS: Readonly<Record<string, string>> = {
  2: 'operator new', 3: 'operator delete', 4: 'operator=', 5: 'operator>>', 6: 'operator<<', 7: 'operator!', 8: 'operator==', 9: 'operator!=', A: 'operator[]', C: 'operator->', D: 'operator*', E: 'operator++', F: 'operator--', G: 'operator-', H: 'operator+', I: 'operator&',
  K: 'operator/', L: 'operator%', M: 'operator<', N: 'operator<=', O: 'operator>', P: 'operator>=', Q: 'operator,', R: 'operator()', S: 'operator~', T: 'operator^', U: 'operator|', V: 'operator&&', W: 'operator||', X: 'operator*=', Y: 'operator+=', Z: 'operator-=',
  _0: 'operator/=', _1: 'operator%=', _2: 'operator>>=', _3: 'operator<<=', _4: 'operator&=', _5: 'operator|=', _6: 'operator^=', _7: '(table of functions)', _8: '(table of bases)', _E: '(deletes several)', _F: '(starts empty)', _G: '(deletes)', _U: 'operator new[]', _V: 'operator delete[]',
};
function microsoft(name: string): string | null {
  const special = /^\?\?(_?[0-9A-Z])/u.exec(name)?.[1];
  if (special) {
    const rest = name.slice(2 + special.length);
    const sign = Object.hasOwn(SIGNS, special) ? SIGNS[special]! : null;
    if (rest.startsWith('@')) return sign;
    const of = className(rest);
    return !of ? null : special === '0' || special === '1' ? `${of}::${special === '1' ? '~' : ''}${of.split('::').pop()}` : sign && `${of}::${sign}`;
  }
  return name.startsWith('??') ? null : className(name.slice(1));
}

/** `$s5Notes5StoreC4saveyyF` → `Notes.Store.save`: the module, the class and the function, each with its length in front. */
function swiftName(s: string): string | null {
  const parts: string[] = [];
  for (let at = 0; at < s.length && parts.length < 8;) {
    const digits = /^\d+/u.exec(s.slice(at, at + 4))?.[0];
    if (!digits) { if (/[A-Z]/u.test(s[at]!) && /\d/u.test(s[at + 1] ?? '')) { at++; continue; } break; }
    const n = Number(digits);
    const text = s.slice(at + digits.length, at + digits.length + n);
    if (text.length !== n || !/^\w+$/u.test(text)) break;
    parts.push(text);
    at += digits.length + n;
  }
  return parts.length > 1 ? parts.join('.') : null;
}
