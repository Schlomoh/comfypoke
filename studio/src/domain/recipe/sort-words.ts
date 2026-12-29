// What Sort it out knows of words, in English and German: which carry something, whom they name, and how a picture is said
// to be taken. sort.ts holds the model's answer against these.
import type { Gender } from "@/domain/presets/gender";

const set = (words: string) => new Set(words.split(" "));
const FILLER = set(
  "a an the and or of in on at to by as is it its be we i me my am are was were being has have had with for from that this their they them one some very into onto over under while then there where when what up so do who off out " +
    "der die das den dem des und oder mit ein eine einen einem einer eines von aus auf bei ist sind im am zu zum zur es wir ich ihre ihr sein seine an um da als wie",
);
export const tokens = (t: string): string[] => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** The words of a text that say something: numbers and "no" among them. */
export const telling = (t: string) => tokens(t).filter((w) => !FILLER.has(w));
/** "laughs" and "laughing", "sells" and "selling": the same as far as this goes. */
const alike = (a: string, b: string) =>
  a === b || (a.length > 3 && b.length > 3 && a.slice(0, 4) === b.slice(0, 4));
export const heard = (w: string, among: readonly string[]) => among.some((x) => alike(w, x));
export const quiet = (t: string) => tokens(t).join(" ");

const NO = /^(no|not|without|never|ohne|nicht|kein\p{L}*)$/u;
/** Whether the text says yes to what the idea says no to: "makeup" of "no makeup". */
export function denied(text: string, idea: string) {
  if (tokens(text).some((w) => NO.test(w))) return false;
  const said = tokens(idea);
  const first = telling(text)[0];
  return said.some((w, i) => NO.test(w) && said[i + 1] === first);
}

/** Plain words for somebody, which a person's gender says again. A wife or a son is told of in words of their own. */
const PLAIN: Readonly<Record<Gender, ReadonlySet<string>>> = {
  woman: set("woman women girl girls lady ladies female she her hers frau frauen mädchen dame damen sie"),
  man: set("man men boy boys guy guys male he his him mann männer junge jungen kerl er ihn ihm"),
  person: set("person people somebody someone leute menschen jemand"),
};
const KIN: Readonly<Record<Gender, ReadonlySet<string>>> = {
  woman: set(
    "mother mom sister daughter wife girlfriend bride grandmother mutter schwester tochter freundin braut oma",
  ),
  man: set(
    "father dad brother son husband boyfriend groom grandfather vater bruder sohn freund bräutigam opa",
  ),
  person: set(""),
};
export const isPlain = (w: string, g: Gender) => PLAIN[g].has(w);
export const saysGender = (idea: string, g: Gender) =>
  tokens(idea).some((w) => PLAIN[g].has(w) || KIN[g].has(w));
/** Words for how many, which that many people say again. */
export const COUNTS: Readonly<Record<string, number>> = {
  couple: 2,
  pair: 2,
  both: 2,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  paar: 2,
  beide: 2,
  zwei: 2,
  drei: 3,
  vier: 4,
  fünf: 5,
};

/** "a couple", "two friends": several, and nobody's name. */
export const several = (t: string) => tokens(t).some((w) => w in COUNTS);

// ---- how it is taken

const TOOK = "(?:taken|shot|photos?|photographed|pictures?|filmed|captured|recorded)";
const GEKNIPST = "(?:gefilmt|fotografiert|aufgenommen|geknipst)"; // "Foto von einem Kind" is of the child, not by it
const SOMEBODY =
  "(?:tourist|stranger|friend|passer-?by|photographer|husband|wife|boyfriend|girlfriend|partner|mother|mom|father|dad|son|daughter|sister|brother|neighbou?r|colleague|waiter|man|woman|child|kid|person|somebody|someone" +
  "|touristen|touristin|fremden|freund|freundin|passanten|passantin|fotografen|fotografin|mann|frau|partnerin|mutter|vater|sohn|tochter|schwester|bruder|nachbarn|nachbarin|kollegen|kollegin|kellner|kind|jemand|jemandem)";
const WHOSE =
  "(?:(?:an?|the|my|his|her|their|our|some|einem|einer|dem|der|meinem|meiner|ihrem|ihrer|seinem|seiner) )?(?:\\p{L}+ )?";
/** "photo taken by a tourist", "von einem Freund gefilmt": who took it, who would be drawn into it. Not "by a window". */
const TAKER = new RegExp(
  `(?<!\\p{L})(?:(?:${TOOK} )*${TOOK} by ${WHOSE}${SOMEBODY}|(?:(?:foto|bild|aufnahme) )?(?:${GEKNIPST} von ${WHOSE}${SOMEBODY}|von ${WHOSE}${SOMEBODY} ${GEKNIPST}))(?![\\p{L}'’-])`,
  "giu",
);
export const takerless = (t: string) =>
  t
    .replace(TAKER, "")
    .replace(/^[\s,;.]+|[\s,;.]+$/g, "")
    .replace(/\s{2,}/g, " ");

/** Only about the taking of it: these need no place. */
export const TAKING = set(
  "photo photos photograph photographed picture image shot taken filmed video clip captured recorded foto bild gefilmt fotografiert aufgenommen aufnahme geknipst",
);
export const HELD = set("camera phone iphone smartphone handy kamera");

const PHONE = "(?:i?phone|smartphone|handy)";
/** Taken with a phone, and not merely a phone in the picture: "a photo of a man on his phone". */
export const BY_PHONE = new RegExp(
  `\\b(?:filmed|shot|taken|photo|picture|captured|recorded|clip|video|gefilmt|fotografiert|aufgenommen) (?:on|with|by|from|using|mit) (?:(?:an?|my|the|old|dem|einem|meinem) )*${PHONE}\\b` +
    `|\\b${PHONE}[- ]?(?:photo|picture|shot|video|clip|capture|snapshot|foto|video|aufnahme)|\\bmit (?:dem|einem|meinem) ${PHONE} (?:gefilmt|fotografiert|aufgenommen|geknipst)`,
  "i",
);

const TAKEN =
  "seen|view|viewed|shot|photo|photographed|picture|taken|filmed|angle|close[- ]?up|selfie|portrait|gesehen|gefilmt|fotografiert|aufgenommen|foto|nahaufnahme";
/** Words that say where it is seen from only as a part of their own ("…, from above") or beside a word for taking it: light
 * comes from above too, and somebody is hugged from behind. */
const from = (words: string) =>
  new RegExp(
    `(?:^|[,;.] *)(?:${words})(?= *(?:$|[,;.]))|\\b(?:${TAKEN})\\b(?:[^,;.]{0,40} )?(?:${words})(?= *(?:$|[,;.]))|\\b(?:${words}) (?:view|shot|angle|photo|${TAKEN})\\b`,
    "i",
  );
/** A choice of the camera by its label, and the words that pick it. The first of a group wins. */
export const CUES: readonly (readonly [string, RegExp])[] = [
  ["Mirror", /\b(?:in (?:a|the) mirror|mirror[- ](?:selfie|photo|picture|shot)|im spiegel|spiegelselfie)\b/i],
  ["Selfie", /\bselfie\b/i],
  ["Unnoticed", /\b(?:candid|unnoticed|unbemerkt)\b/i],
  ["Own eyes", /\b(?:pov|first[- ]person view|point of view)\b/i],
  ["Detail", /\bextreme close[- ]?up\b/i],
  ["Face", /\b(?:close[- ]?up|nahaufnahme)\b/i],
  ["Waist up", /\bwaist[- ]up\b/i],
  ["Full body", /\bfull[- ]body\b|\bganzkörper\p{L}*/iu],
  ["Wide", /\bwide shot\b/i],
  ["From below", from("low angle|from below|von unten")],
  ["From above", from("high angle|from above|von oben")],
  ["Overhead", from("overhead|bird'?s[- ]eye(?: view)?|vogelperspektive")],
  ["Behind", from("from behind|von hinten")],
  ["Tilted", /\btilted (?:frame|camera|angle|shot|picture|horizon)\b/i],
  ["Soft background", /\b(?:blurred|blurry|soft) background\b|\bbokeh\b|\bunscharfer hintergrund\b/i],
];
