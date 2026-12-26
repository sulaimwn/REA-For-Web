// Answers are Markdown, and an app's own text must not be able to write any: every piece of it goes through one of these.
import { writeId } from './answer.js';
import { cleanLabel } from './brief.js';

export const link = (text: string, id: string) => `[${cleanLabel(text)}](node:${writeId(id)})`;
export const code = (text: string) => `\`${text.replaceAll('`', '’').replace(/\s+/gu, ' ').trim().slice(0, 160)}\``;
export const words = (text: string) => text.replace(/[\\`*_[\]<>|~]/gu, '\\$&').replace(/\s+/gu, ' ');
export const all = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
