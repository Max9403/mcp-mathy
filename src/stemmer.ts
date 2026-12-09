/* Light Porter stemmer + spelling-variant fold, used only by the catalog search to widen
   recall ("solving"/"solves"/"solved"→"solv", "colour"→"color", "distances"→"distanc").
   Deliberately NOT general NLP: the corpus is ~250 fixed words, so we need just enough
   morphological folding that a query in one inflection finds a catalog entry written in
   another. Symmetric (query and every catalog word are stemmed) so matching is consistent. */

/* Words Porter leaves distinct but that are the same thing: the -our/-or and related
   Commonwealth/US pairs, plus -ise/-ize which Porter only partly folds. Folded BEFORE
   stemming so both spellings land on one stem. */
const VARIANTS: Record<string, string> = {
  colour: "color", coloured: "colored", colours: "colors", colouring: "coloring",
  behaviour: "behavior", honour: "honor", favour: "favor", labour: "labor", neighbour: "neighbor",
  centre: "center", metre: "meter", litre: "liter", fibre: "fiber", calibre: "caliber",
  defence: "defense", offence: "offense", licence: "license", practise: "practice",
  programme: "program", catalogue: "catalog", analyse: "analyze",
  // irregular plurals Porter can't reach without a vocabulary — fold so "matrix"↔"matrices" meet
  matrices: "matrix", indices: "index", vertices: "vertex", appendices: "appendix",
};

/* Porter (1980) reduced to the steps that matter for technical English. Deterministic; no
   vocabulary table. Consonant/vowel classification and the measure m drive the -ed/-ing/-s
   strips so stems stay unambiguous (only strip when the remainder has a vowel and m ≥ 1). */
const isConsonant = (w: string, i: number): boolean => {
  const c = w[i];
  if (c === "a" || c === "e" || c === "i" || c === "o" || c === "u") return false;
  if (c === "y") return i === 0 ? true : !isConsonant(w, i - 1);
  return true;
};
const measure = (w: string): number => {
  let m = 0, i = 0, n = w.length;
  while (i < n && isConsonant(w, i)) i++;
  while (i < n) {
    while (i < n && !isConsonant(w, i)) i++;
    if (i >= n) break;
    i++;
    while (i < n && isConsonant(w, i)) i++;
    m++;
  }
  return m;
};
const endsDouble = (w: string): boolean => w.length >= 2 && w.endsWith("bb") || w.endsWith("dd") || w.endsWith("ff") || w.endsWith("gg") || w.endsWith("mm") || w.endsWith("nn") || w.endsWith("pp") || w.endsWith("rr") || w.endsWith("ss") || w.endsWith("tt");
const cvc = (w: string): boolean => w.length >= 3 && isConsonant(w, w.length - 1) && !isConsonant(w, w.length - 2) && isConsonant(w, w.length - 3) && !"wxy".includes(w[w.length - 1]);

const strip = (w: string, suf: string, minM: number, rest?: (r: string) => string): string | null => {
  if (!w.endsWith(suf)) return null;
  const r = w.slice(0, w.length - suf.length);
  if (measure(r) < minM) return null;
  return rest ? rest(r) : r;
};

const step1b = (w: string): string => {
  let r: string | null = null;
  if (w.endsWith("izing")) r = w.slice(0, -5);
  else if (w.endsWith("ing") && measure(w.slice(0, -3)) >= 1) r = w.slice(0, -3);
  else if (w.endsWith("ed") && measure(w.slice(0, -2)) >= 1) r = w.slice(0, -2);
  if (r === null) return w;
  if (r.endsWith("at") || r.endsWith("bl") || r.endsWith("iz")) return r + "e";
  if (endsDouble(r) && !["ls", "us", "as"].some((p) => r.endsWith(p))) return r.slice(0, -1);
  if (measure(r) === 1 && cvc(r)) return r + "e";
  return r;
};

/** Canonical stem of a single lowercased word. */
export function stem(word: string): string {
  const folded = VARIANTS[word] ?? word;
  if (folded.length < 3) return folded;
  let w = folded;
  // step 1a: plurals
  if (w.endsWith("sses")) w = w.slice(0, -2);
  else if (w.endsWith("ies")) w = w.slice(0, -3) + "y";
  else if (w.endsWith("ss") || w.endsWith("us") || w.endsWith("is")) { /* leave */ }
  else if (w.endsWith("s") && w.length > 2 && (w.endsWith("s") && !w.endsWith("ss")) && measure(w.slice(0, -1)) >= 1) w = w.slice(0, -1);
  w = step1b(w);
  // step 2: -ational/-iveness/-fulness/-ousness/-ization/-iser … (a representative subset)
  for (const [suf, rep] of [
    ["ational", "ate"], ["tional", "tion"], ["ization", "ize"], ["isation", "ize"],
    ["fulness", "ful"], ["ousness", "ous"], ["iveness", "ive"], ["biliti", "ble"],
    ["li", ""], ["ism", ""], ["ist", ""], ["ity", ""],
  ] as const) {
    const r = strip(w, suf, 1);
    if (r !== null) { w = r + rep; break; }
  }
  // step 3
  for (const [suf, rep] of [["icate", "ic"], ["ative", ""], ["alize", "al"], ["alize", "al"], ["iciti", "ic"], ["ical", "ic"], ["ness", ""]] as const) {
    const r = strip(w, suf, 1);
    if (r !== null) { w = r + rep; break; }
  }
  // step 4: strip -al -e -er -ic -ance etc. when m > 1 (safe for our vocabulary)
  for (const suf of ["ement", "ance", "ence", "ment", "ness", "able", "ible", "ant", "ent", "ism", "ate", "ali", "ive", "ize", "ise", "ity", "ion", "al", "er", "ic"]) {
    const r = strip(w, suf, 2);
    if (r !== null) { w = r; break; }
  }
  if (w.endsWith("e") && (measure(w.slice(0, -1)) >= 2 || (measure(w.slice(0, -1)) === 1 && !cvc(w.slice(0, -1))))) w = w.slice(0, -1);
  if (w.endsWith("ll") && measure(w) >= 2) w = w.slice(0, -1);
  return w;
}

const SPLIT = /[^a-z0-9]+/;
/** Stemmed word set of a blob, for word-level (whole-word) matching. */
export const stemWords = (text: string): Set<string> => {
  const out = new Set<string>();
  for (const w of text.split(SPLIT)) if (w.length > 1) out.add(stem(w));
  return out;
};
