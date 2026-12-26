// Packed code laid out for reading. Whatever it's cut from and wherever the cut is, only white space may change.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { unfold } from '../src/unfold.js';

/** The statement around `place`, with the place itself in «these». */
const laid = (code: string, place: string, options?: Parameters<typeof unfold>[2]) => {
  const from = code.indexOf(place);
  return unfold(code, [from, from + place.length], options)?.lines.map((l) => `${l.before}${l.hit && `«${l.hit}»`}${l.after}`).join('\n') ?? null;
};
const all = { isStart: true, isEnd: true };

describe('packed code', () => {
  it('is laid out the way a person would write it', () => {
    const code = 'a.b=1;e.ipcMain.handle("notes:save",async(t,{id:n,text:r})=>{if(!n||r.length>1e6)throw Error("No such note, or too long");const o=`${dir}/${n}.md`,i=await s.stat(o).catch(()=>null);for(let e=0;e<3;e++)await d(-1);return i?.size!==0&&s.writeFile(o,r),l.info("saved",{id:n,at:Date.now(),size:r.length,path:o}),!0}),e.app.quit()';
    const place = code.slice(code.indexOf('e.ipcMain'), code.indexOf(',e.app.quit'));
    assert.equal(laid(code, place, all)!.replace(/[«»]/gu, ''), `e.ipcMain.handle("notes:save", async (t, { id: n, text: r }) => {
  if (!n || r.length > 1e6) throw Error("No such note, or too long");
  const o = \`\${dir}/\${n}.md\`,
    i = await s.stat(o).catch(() => null);
  for (let e = 0; e < 3; e++) await d(-1);
  return i?.size !== 0 && s.writeFile(o, r),
    l.info("saved", {
      id: n,
      at: Date.now(),
      size: r.length,
      path: o
    }),
    !0
})`);
  });

  it('keeps to the statement that the place is in', () => {
    assert.equal(laid('x();return e.send("save",t);y()', '"save"', all), 'return e.send(«"save"», t);');
    assert.equal(laid('var a=1,b=o.get("key")||{};z', '"key"', all), 'b = o.get(«"key"») || {};');
    assert.equal(laid('function f(){one();two("x")}three()', '"x"', all), 'two(«"x"»)');
    assert.equal(laid('switch(t){case 1:return a("x");default:b()}', '"x"', all), 'case 1:\n  return a(«"x"»);');
    assert.equal(laid('try{a("x")}catch(e){b()}finally{c()}d()', 'try{a("x")}catch(e){b()}', all), '«try { a("x") } catch (e) { b() }» finally { c() }');
  });

  it('tells a pattern from a division, and leaves texts alone', () => {
    assert.equal(laid('let a=b/c/d,e=/[/"({]+/g.test(f)?g("x"):h', 'e=/[/"({]+/g.test(f)?g("x"):h', all), '«e = /[/"({]+/g.test(f) ? g("x") : h»');
    assert.equal(laid('n(`a ${b?`{${c}`:"}"} d`,"}{",\'\\\'(\')', 'n', all), '«n»(`a ${b?`{${c}`:"}"} d`, "}{", \'\\\'(\')');
    assert.equal(laid('a=-1+-b- -c+ +d*!e,f++,--g', 'a', all), '«a» = -1 + -b - -c + +d * !e');
    assert.equal(laid('({a:1,"b-c":[1,2],...d,e(){return 1},get f(){return 2}})', '"b-c"', all), '«"b-c"»: [1, 2]');
  });

  it('leaves numbers in one piece', () => {
    for (const n of ['1.5', '0.25', '.5', '5.', '1e-3', '1e+3', '.5e-3', '0x1F', '10n', '1_000.5', '0b1']) assert.equal(laid(`f(${n},t*${n})`, 'f', all), `«f»(${n}, t * ${n})`);
    assert.equal(laid('a=5..toFixed(1),b=1..x', 'a', all), '«a» = 5..toFixed(1)');
  });

  it('begins a statement where it begins, not at any bracket that closes', () => {
    assert.equal(laid('a();const{open:e}=await import("yauzl");b()', 'import("yauzl")', all), 'const { open: e } = await «import("yauzl")»;');
    assert.equal(laid('a();let t={a:"b"}[e]||f("x");b()', '"x"', all), 'let t = { a: "b" }[e] || f(«"x"»);');
    // The bracket that this one closes was cut off.
    assert.equal(laid('b:c}=require("electron");d()', 'require("electron")'), '…= «require("electron")»;');
    assert.equal(laid('function a(){b()}c("x");d()', '"x"', all), 'c(«"x"»);');
  });

  it('ends where the place ends, when that’s with a semicolon', () => {
    assert.equal(laid('import d from"minimist";const e=d(process.argv),f=1;', 'import d from"minimist";', all), '«import d from "minimist";»');
    assert.equal(laid('a();b("x");c()', 'a();b("x");', all), '«a();»\n«b("x");»');
  });

  it('shows what only runs under a condition as that', () => {
    assert.equal(laid('if(null===o)return r.set(n),void(null!==q&&q.send());', 'if(null===o)return r.set(n),void(null!==q&&q.send());', all), '«if (null === o) return r.set(n),»\n  «void (null !== q && q.send());»');
    assert.equal(laid('a();if(!o&&this.busy)return e.stop(),send("installing"),void this.show();b()', '"installing"', all), '…send(«"installing"»)');
    assert.equal(laid('var a=1,b=get("key");', '"key"', all), 'b = get(«"key"»);', 'what comes before it in a list of names says nothing about it');
  });

  it('puts every block in a block on lines of its own, and knows one after a case', () => {
    assert.equal(laid('if(u){if(u===w){one("a long enough text to need its own lines");two()}else{three()}}', 'if(u)', all), '«if (u)» {\n  if (u === w) {\n    one("a long enough text to need its own lines");\n    two()\n  } else { three() }\n}');
    assert.equal(laid('switch(p){case"/callback":{let a=q.get("code"),b=q.get("state");if(!a)throw new Error("No code was given");done(a,b);break}default:{end()}}', 'switch(p)', all), '«switch (p)» {\n  case "/callback":\n    {\n      let a = q.get("code"),\n        b = q.get("state");\n      if (!a) throw new Error("No code was given");\n      done(a, b);\n      break\n    }\n  default:\n    { end() }\n}');
  });

  it('doesn’t take a sentence or a page in the middle of a text for code', () => {
    assert.equal(laid('as the server (e.g. \'https://notes.app\'). Required for kind=login;",…', '\'https://notes.app\''), null);
    assert.equal(laid(' the server (such as https://notes.app). Required.",', 'https'), null);
    assert.equal(laid('x,t=\'<script>\\n  new Chart(a, "https://notes.app/a.js")<\\/script>\''.slice(14), 'https://notes.app/a.js'), null);
    assert.ok(laid('for(const a of b)if(a in c)throw new Error(`x`+typeof d)', 'throw', all));
    assert.ok(laid('a=1\nb=2\nc', 'b', all), 'a new line can end a statement');
  });

  it('says where it’s cut, and reads on from inside a text', () => {
    const code = 'ing, with (brackets) and {braces}");e.on("save",()=>{one();two()});next()';
    assert.equal(laid(code, 'e.on("save",()=>{one();two()})'), '«e.on("save", () => { one(); two() })»;');
    assert.equal(laid('e.on("save",()=>{one();tw', 'e.on("save",()=>{one();tw', { isStart: true }), '«e.on("save", () => {»\n  «one();»\n  «tw»…');
    assert.equal(laid('"never closed', 'closed'), '…«closed»…', 'a place in the middle of a text');
    assert.equal(laid('e)}}else if(w)if(n.isSupported())try{m()}catch{}', 'n.isSupported()'), '…else if (w) if («n.isSupported()») try { m() } catch {}…', 'after brackets that were opened further up');
    assert.equal(laid('x)}),ae("open",e=>{f(e)}),be()', 'ae("open",e=>{f(e)})'), '«ae("open", e => { f(e) })»', 'and after a comma');
    assert.equal(unfold('a){b', [1, 2]), null, 'a bracket that closes something further up');
  });

  it('never changes anything but white space, wherever it’s cut', () => {
    const source = new URL('../../src/', import.meta.url);
    const files = readdirSync(source).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(new URL(f, source), 'utf8'));
    const bare = (text: string) => text.replace(/\s|…/gu, '');
    let [seed, read] = [3, 0];
    const any = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff; return seed % n; };
    for (let round = 0; round < 1_500; round++) {
      const file = files[any(files.length)]!;
      const [cut, size] = [any(Math.max(1, file.length - 2_000)), 300 + any(1_700)];
      const code = file.slice(cut, cut + size);
      const from = 160 + any(100);
      const found = unfold(code, [from, from + 1 + any(400)]);
      if (!found) continue;
      read++;
      const text = found.lines.map((l) => l.before + l.hit + l.after).join('\n');
      assert.ok(bare(code).includes(bare(text)), `round ${round}: ${text}`);
      assert.ok(found.lines[found.first]!.hit, 'the first line of the place is where it says');
    }
    // A piece that begins in the middle of a comment is a sentence, and isn't laid out.
    assert.ok(read > 500, `${read} of them could be read`);
  });

  it('isn’t held up by code made to do that', () => {
    const start = performance.now();
    for (const bad of ['`${', '(', '{', '/', '[', '"', 'a?', '\\', '/*', 'case ', ',']) {
      const code = bad.repeat(120_000);
      for (const from of [0, 500, 60_000]) unfold(code, [from, from + 50_000]);
    }
    assert.ok(performance.now() - start < 3_000, `${Math.round(performance.now() - start)} ms`);
  });
});
