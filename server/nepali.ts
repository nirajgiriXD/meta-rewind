// Turns chat text into something a Nepali voice can read.
//
// Most Nepali chat is typed in English letters, spelled any way people like: "xaina", "chaina"
// and "chhainaa" are all छैन. The voice needs Devanagari, so each word is
//
// 1. kept in English letters when it is an English word ("laptop"): the voice's pronunciation
//    program then says it as English
// 2. looked up among common Nepali words and verb forms, by a loose spelling key that is the
//    same for all the ways to type a word
// 3. split from an ending: "gharma" -> घर + मा, "officeko" -> office + को
// 4. else guessed: English or Nepali by how its letters look, and spelled out letter by letter

import { BOTH, ENGLISH, NEPALI, SHORT, VERBS, VERB_SPELLINGS } from './nepali-words.ts';

const V = '\u094D'; // the sign that takes a consonant's own vowel away
const LETTERS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'ng', च: 'ch', छ: 'ch', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'f', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'w', श: 's', ष: 's', स: 's', ह: 'h',
};
const VOWELS: Record<string, string> = { अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au' };
const SIGNS: Record<string, string> = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri' };

/** Devanagari in plain English letters. `nasal`: write the nose sound of ँ as n. */
function romanize(word: string, nasal: boolean): string {
  let out = '';
  const cs = [...word.replace(/\u200D/g, '')];
  cs.forEach((c, i) => {
    const next = cs[i + 1];
    if (LETTERS[c]) out += LETTERS[c] + (next === V || SIGNS[next] ? '' : 'a');
    else if (VOWELS[c] ?? SIGNS[c]) out += VOWELS[c] ?? SIGNS[c];
    else if (c === 'ं' || (c === 'ँ' && nasal)) out += 'n';
  });
  return out;
}

/** The same for every way to type a word: "hunxa", "hunchha", "hunchaaa" -> "huncha". */
export function spellingKey(word: string): string {
  return word
    .toLowerCase()
    .replace(/([^aeiou])\1{2,}/g, '$1').replace(/([aeiou])\1{2,}/g, '$1$1')
    .replace(/oo$/, 'o').replace(/oo/g, 'u').replace(/ee/g, 'i').replace(/([aiu])\1/g, '$1')
    .replace(/chh|x|c(?!h)/g, 'ch').replace(/sh/g, 's').replace(/ph/g, 'f').replace(/z/g, 'j').replace(/v/g, 'bh').replace(/q/g, 'k')
    .replace(/w(?=[^aeiou]|$)/g, 'u').replace(/uu/g, 'u')
    .replace(/([^aeiou])ey$/, '$1e').replace(/([aeiou])y([ei])/g, '$1$2')
    .replace(/([^aeiou])\1$/, '$1');
}
/** Looser still, for vowels left out: "jstai", "bhkhr". */
const bones = (key: string) => key[0] + key.slice(1).replace(/a(?!$)/g, '');

function verbForms(): string[] {
  const out: string[] = [];
  for (const item of VERBS.trim().split(/\s+/)) {
    const [stem, changed] = item.split(':');
    const vowelEnd = !LETTERS[stem.at(-1)!];
    // गर्दिनु: "do it for them", said together.
    const give = 'दिनु दिने दिन दिन्छ दिन्छु दिन्छौ दियो दिएँ दिएको दिएर दिऊँ देऊ देउ दिनुस् दिम'.split(' ');
    const ref = 'नु न ने नै नुस् नुहोस् नुभयो नुभएको नुहुन्छ नुपर्छ नुपर्ने नुपर्‍यो नलाई नको नी'.split(' ');
    const now = 'छ छु छौ छन् छस् छौँ छे छिन् छम्'.split(' ');
    const while_ = 'दै दा दैन दिन दैनौ दैनन् दैछ दैछु दो दैनथ्यो देको'.split(' ');
    const was = 'थ्यो थेँ थे थ्यौ थिस् थेन'.split(' ');
    if (vowelEnd || changed) {
      const au = stem.endsWith('उ');
      const n = au ? `${stem}ँ` : `${stem}न${V}`;
      out.push(...ref.map((e) => stem + e), ...now.map((e) => n + e), ...while_.map((e) => `${stem}ँ${e}`), ...was.map((e) => n + e));
      const p = changed ?? stem;
      out.push(...'यो यौ ए एँ ई एर एको एका एकी एपछि एसि एनि एन एनन् एनौ एछ एछु इन् इस् इसक्यो इसके इसकेको इरहेको इराको इराछ इराछु इराछौ म्ला इहाल्छ इहाल्यो इसक्नु इसक्या इराथ्यो इन्छ इँदैन इनँ उँला ला या'.split(' ').map((e) => p + e));
      out.push(...give.map((e) => `${p}इ${e}`), p === 'ग' ? 'गाको' : `${p}को`, p === 'ग' ? 'गाका' : `${p}का`);
      out.push(stem);
      if (au) out.push(...'ऊ उँ ऊँ ओस् ओ उन् उँदो'.split(' ').map((e) => (changed ?? '') + e));
      else out.push(...'ऊ उँ ऊँ ओस् ओ'.split(' ').map((e) => stem + e));
    } else {
      out.push(...[...ref, ...now, ...while_, ...was, ...give].map((e) => stem + V + e), stem);
      out.push(...'न म े ेँ म्ला ाको ेछौ िराछ िराछु िराछौ ्यो ्यौ ि ी ेर ेको ेका ेकी ेपछि ेसि ेनि ेन ेनन् ेनौ ेनस् ूँ ौँ ौ ू ोस् ्या ेछ ेछु ुन् ुम् ुला ्ला िन िनँ िस् िन् िसक्यो िसकेको िसके िरहेको िराको िरहेछ िरा िहाल्यो िदिनु िदेऊ िदियो िन्छ िँदैन िन्न िनु िने िसक्नु िसक्या िराथ्यो ्नाले'.split(' ').map((e) => stem + e));
    }
  }
  return out;
}

interface Lexicon {
  exact: Map<string, string>;
  loose: Map<string, { key: string; word: string }>;
  english: Set<string>;
  looksEnglish: (word: string) => boolean;
}
let lexicon: Lexicon | null = null;

function build(): Lexicon {
  const exact = new Map<string, string>();
  const add = (key: string, word: string) => key && !exact.has(key) && exact.set(key, word);
  const addWord = (word: string) => {
    for (const nasal of [false, true]) {
      const r = romanize(word, nasal);
      const last = [...word].at(-1)!;
      // A last consonant loses its vowel (घर "ghar"), but छ and one-letter words keep it.
      const forms = LETTERS[last] && last !== 'छ' && r.length > 2 ? [r.slice(0, -1), r] : [r];
      for (const f of forms) {
        add(spellingKey(f), word);
        add(spellingKey(f.replace(/yau$/, 'yeu')), word); // खायौ "khayeu"
        add(spellingKey(f.replace(/au$/, 'eu')), word);
        add(spellingKey(f.replace(/daina$/, 'dena')), word); // हुँदैन "hudena"
        add(spellingKey(f.replace(/th(yo|e)$/, 'thi$1')), word); // गर्थ्यो "garthiyo"
      }
    }
  };
  const listed = NEPALI.trim().split(/\s+/).map((x) => x.replace(/_/g, ' ').split(':'));
  for (const [word, typed] of listed) for (const t of typed?.split(',') ?? []) add(spellingKey(t), word);
  for (const [word] of listed) addWord(word);
  const forms = verbForms();
  forms.forEach(addWord);
  for (const [stem, typed] of Object.entries(VERB_SPELLINGS)) {
    const usual = romanize(stem, false).replace(/a$/, '');
    for (const word of forms.filter((f) => f.startsWith(stem))) {
      for (const nasal of [false, true]) for (const t of typed) add(spellingKey(t + romanize(word, nasal).slice(usual.length)), word);
    }
  }
  const loose: Lexicon['loose'] = new Map();
  for (const [k, w] of exact) if (k.length >= 4 && !loose.has(bones(k))) loose.set(bones(k), { key: k, word: w });
  const english = new Set(ENGLISH.trim().split(/\s+/));

  // Which language a word's letters look like: letter groups of three, counted in both lists.
  const grams = (w: string) => Array.from({ length: w.length }, (_, i) => `^${w}$`.slice(i, i + 3));
  const count = (ws: Iterable<string>) => {
    const c = new Map<string, number>();
    let n = 0;
    for (const w of ws) for (const gm of grams(w)) (c.set(gm, (c.get(gm) ?? 0) + 1), n++);
    return { c, n };
  };
  const en = count(english);
  const ne = count(exact.keys());
  const p = (m: typeof en, gm: string) => Math.log(((m.c.get(gm) ?? 0) + 0.3) / (m.n + 3000));
  const looksEnglish = (w: string) => {
    if (/x[aiueo]|x$|aa|[bdgjk]h|yo$|[^aeiou]ey$/.test(w)) return false; // spelled like Nepali
    return grams(w).reduce((s, gm) => s + p(en, gm) - p(ne, gm.replace('x', 'ch').slice(0, 3)), 0) > 1.5;
  };
  return { exact, loose, english, looksEnglish };
}
const lex = () => (lexicon ??= build());

const ENDINGS: [RegExp, string][] = [
  [/(haru|harulai|haruko|harule)$/, 'हरू'], [/sanga$|snga$/, 'सँग'], [/samma$/, 'सम्म'], [/dekhi$/, 'देखि'], [/bhanda$|vanda$/, 'भन्दा'], [/bata$|baata$/, 'बाट'], [/tira$/, 'तिर'], [/pani$/, 'पनि'],
  [/lai$/, 'लाई'], [/ko$/, 'को'], [/kai$/, 'कै'], [/ka$/, 'का'], [/ki$/, 'की'], [/ma$|maa$/, 'मा'], [/mai$/, 'मै'], [/le$/, 'ले'], [/nai$/, 'नै'], [/ta$/, ' त'],
];
const AFTER_HARU: Record<string, string> = { harulai: 'लाई', haruko: 'को', harule: 'ले' };

const SPELL_C: [string, string][] = Object.entries({
  chh: 'छ', ch: 'च', kh: 'ख', gh: 'घ', jh: 'झ', th: 'थ', dh: 'ध', ph: 'फ', bh: 'भ', sh: 'श', x: 'छ', k: 'क', g: 'ग', c: 'क', j: 'ज', z: 'ज', t: 'त', d: 'द', n: 'न', p: 'प', f: 'फ', b: 'ब', v: 'भ', m: 'म', y: 'य', r: 'र', l: 'ल', w: 'व', s: 'स', h: 'ह', q: 'क',
});
const SPELL_V: [string, string, string][] = [
  ['aau', 'आउ', 'ाउ'], ['aai', 'आइ', 'ाइ'], ['aa', 'आ', 'ा'], ['ai', 'ऐ', 'ै'], ['au', 'औ', 'ौ'], ['ee', 'ई', 'ी'], ['oo', 'ऊ', 'ू'], ['a', 'अ', ''], ['i', 'इ', 'ि'], ['u', 'उ', 'ु'], ['e', 'ए', 'े'], ['o', 'ओ', 'ो'],
];

/** Spells a word letter by letter, for words no list knows, such as names. */
export function spellOut(word: string): string {
  const w = word.toLowerCase().replace(/(.)\1{2,}/g, '$1$1');
  let out = '';
  let open = false; // the last letter is a consonant that still waits for its vowel
  for (let i = 0; i < w.length; ) {
    const v = SPELL_V.find(([r]) => w.startsWith(r, i));
    if (v) {
      const end = i + v[0].length === w.length;
      // A last "a" is a long one ("kura"), but not after छ ("garchha").
      out += open ? (v[0] === 'a' && end && !out.endsWith('छ') ? 'ा' : v[2]) : v[1];
      open = false;
      i += v[0].length;
      continue;
    }
    const c = SPELL_C.find(([r]) => w.startsWith(r, i));
    if (c) {
      if (open) out += V;
      out += c[1];
      open = true;
    }
    i += c ? c[0].length : 1;
  }
  return out;
}

export type Source = 'nepali' | 'english' | 'ending' | 'loose' | 'guess-en' | 'guess-ne';

// Laughs and hums, however long: "hahhaaa", "ummmm". Each pattern can fit a word in one way only:
// otherwise a long "hahaha…lol" is tried in millions of ways and stops the server.
const SOUNDS: [RegExp, string][] = [[/^a*(h+a+){2,}h*$/, 'हाहा'], [/^(h+[ie]+){2,}h*$/, 'हिहि'], [/^u+m+h*$/, 'उम्'], [/^h+m+$/, 'हम्']];

function look(word: string): { text: string; from: Source; sure: boolean } {
  const l = lex();
  const w = word.toLowerCase();
  const sound = SOUNDS.find(([re]) => re.test(w));
  if (sound) return { text: sound[1], from: 'nepali', sure: false };
  const plain = w.replace(/'/g, '');
  const short = plain.replace(/(.)\1{2,}/g, '$1').replace(/([a-z])\1$/, '$1'); // "byeee", "okk"
  const twice = plain.replace(/(.)\1{2,}/g, '$1$1'); // "irrritate"
  const isEn = [plain, short, twice].find((x) => l.english.has(x));
  if (isEn) return { text: SHORT[isEn] ?? (isEn === plain ? word : isEn), from: 'english', sure: !BOTH[isEn] };
  const key = spellingKey(plain);
  const hit = l.exact.get(key) ?? l.exact.get(spellingKey(plain.replace(/(.)\1+$/, '$1'))) ?? l.exact.get(spellingKey(plain.replace(/h+$/, ''))); // "thiyee", "hallah"
  if (hit) return { text: hit, from: 'nepali', sure: true };
  for (const [re, ending] of ENDINGS) {
    const m = re.exec(plain);
    if (!m || m.index < 2) continue;
    const base = plain.slice(0, m.index);
    const tail = ending + (AFTER_HARU[m[0]] ?? '');
    const ne = l.exact.get(spellingKey(base));
    if (ne && base.length > 2) return { text: ne + tail, from: 'ending', sure: true };
    if (l.english.has(base) && base.length > (/^(le|ma|maa|ka|ki|ta|nai)$/.test(m[0]) ? 3 : 2)) return { text: `${SHORT[base] ?? base} ${tail}`, from: 'ending', sure: true };
  }
  // Said "only that one": "lastai".
  if (/ai$/.test(plain) && plain.length > 5 && l.english.has(plain.slice(0, -2))) return { text: `${plain.slice(0, -2)} ऐ`, from: 'ending', sure: true };
  // "na" in front says no: "nagarnu".
  if (/^na[^aeiou]/.test(plain) && plain.length > 5) {
    const rest = l.exact.get(spellingKey(plain.slice(2)));
    if (rest) return { text: `न${rest}`, from: 'ending', sure: true };
  }
  // Vowels left out, never added: "mtra" is मात्र, but "katai" is not कति.
  const near = key.length >= 3 ? l.loose.get(bones(key)) : undefined;
  if (near && near.key.length > key.length) return { text: near.word, from: 'loose', sure: true };
  if (!/[aeiouy]/.test(plain) && plain.length < 6) return { text: [...plain.toUpperCase()].join(' '), from: 'guess-en', sure: false }; // "tsx"
  if (l.looksEnglish(plain)) return { text: word, from: 'guess-en', sure: false };
  return { text: spellOut(plain), from: 'guess-ne', sure: false };
}

// Words after which "ma" is "I" (म), not "in" (मा): little joining words, times, and verbs.
const BEFORE_I = /^(अनि|र|त|नि|तर|अब|पनि|कि|आज|हिजो|भोलि|अहिले|पछि|यो|हो|होला|सुरु|है|ल|एइ|हजुर|अँ|मात्र|किन|कहिले|नत्र|भने|होइन|लौ|फेरि|म|मा|okay|so|but|and|yes|no|hello|today)$|(छ|छु|छौ|छन्|यो|ेर|एर|थ्यो|थेँ|दा|दै|एपछि|ेपछि)$/;

/** Each word of a message as the voice should get it, and how that was decided. */
export function readWords(text: string): { word: string; text: string; from: Source }[] {
  const found = [...text.matchAll(/[A-Za-z]+(?:'[A-Za-z]+)?/g)].map((m) => ({
    word: m[0],
    stop: /^\s*[^\sA-Za-z]/.test(text.slice(m.index + m[0].length)), // something other than a word comes next
    ...look(m[0]),
  }));
  const ne = found.filter((x) => x.sure && x.from !== 'english').length;
  const en = found.filter((x) => x.sure && x.from === 'english').length;
  const nepali = ne > 0 || en === 0;
  return found.map(({ word, text: t, from }, i) => {
    const w = word.toLowerCase();
    // "ma" is "I" at the start of a sentence and "in" after a word: "ma ghar ma xu".
    if (w === 'ma' && i > 0 && !found[i - 1].stop && !BEFORE_I.test(found[i - 1].text)) return { word, text: 'मा', from: 'nepali' as const };
    // "the best", "so nice" are English even in a Nepali message.
    const next = found[i + 1];
    const phrase = /^(the|to|so|a|i|me|he|are|her)$/.test(w) && next?.sure && next.from === 'english';
    if (nepali && BOTH[w] && !phrase && !(from === 'english' && en > ne * 2)) {
      return { word, text: BOTH[w], from: 'nepali' as const };
    }
    return { word, text: t, from };
  });
}

/** A message for a Nepali voice: Nepali words in Devanagari, English words as they are. */
export function toNepali(text: string): string {
  const said = readWords(text);
  let i = 0;
  return text
    .replace(/[A-Za-z]+(?:'[A-Za-z]+)?/g, () => said[i++].text)
    .replace(/(\d)[-:](?=\d)/g, '$1 ') // "2-3", "10:30"
    .replace(/\d/g, (d) => String.fromCharCode(0x0966 + Number(d))) // or numbers are said in English
    .replace(/\u200D/g, ''); // splits पर्‍यो in two
}

/** Whether most messages here are Nepali, in either script. */
export function isNepali(texts: string[]): boolean {
  let ne = 0;
  let en = 0;
  for (const t of texts) {
    ne += (t.match(/[\u0900-\u097F]+/g) ?? []).length;
    for (const w of readWords(t)) {
      if (w.from === 'nepali' || w.from === 'ending') ne++;
      else if (w.from === 'english') en++;
    }
  }
  return ne > en;
}
