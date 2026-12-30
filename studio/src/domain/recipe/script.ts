// A clip's prompt as H3 reads it, in the format it was trained on (docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md in
// MiniMaxAI/MiniMax-H3): one field for what is seen and said, one for what is heard, one for the score, none left out. The
// line that ties a start image to the first frame goes before it on the server (graphs.FIRST_FRAME). From references it is
// six fields (VIDEO_PROMPT_WRITING_GUIDE_ref_en.md there), which first say what each image is for.
import type { Triggers } from "@/domain/looks/loras";
import { isPlaceholder } from "@/domain/people/cast";
import { filmed, filmedText } from "@/domain/recipe/camera";
import {
  and,
  asWritten,
  cap,
  chosen,
  compose,
  describedIn,
  reference,
  sentences,
  verbatim,
  type Pick,
} from "@/domain/recipe/compose";
import { marked, marking } from "@/domain/recipe/marked";
import {
  amongOthers,
  endOf,
  inUse,
  laterShots,
  startOf,
  type Phrase,
  type Recipe,
} from "@/domain/recipe/recipe";
import { subjects, type Subjects } from "@/domain/recipe/references";
import { cutTo } from "@/domain/recipe/shots";

/** What a clip holds on to of its start image, unless told otherwise. */
export const KEEP = "its people, their faces and clothes";
const QUIET = "Natural ambient sound that fits the scene.";

const BEFORE_COLON = /^([^:"“]{1,60}):(?!\d)\s*(.+)$/s;
const SOMEBODY = /^(an?|the|he|she|they|both|everyone|someone)\b/i;

const ANYBODY = ["the person", "she", "he", "they"];
type Known = ReadonlyMap<string, string>;
const speaker = (said: string) => said.split(",")[0].trim().toLowerCase();
/** Whom a reference shows, as a line of speech may call them: "mia", "the woman on the left"; somebody alone in the clip by
 * any word for them. */
function knownIn(r: Recipe, pick: Pick, s: Subjects | null): Known {
  const { described } = describedIn(r, pick, s?.labels);
  return new Map(
    described.flatMap((c) => {
      const label = s?.labels.person[c.id];
      const alone = described.length === 1 && !amongOthers(r) ? ANYBODY : [];
      return label
        ? [c.name, reference(c, described), ...alone].map((n) => [n.trim().toLowerCase(), label])
        : [];
    }),
  );
}
const referenced = (r: Recipe, pick: Pick) =>
  inUse(r).clip && r.video.referenced ? subjects(r, pick) : null;

/** A line of speech: "the woman, softly: I'm home". Who comes before the first colon and how after a comma. It has to read
 * as somebody the clip shows, or "Listen: I'm leaving" would lose its first word; H3 knows nobody by name either. What names
 * nobody is the person's, all of it. Whom a reference shows is `known`, by name and by how the prompt tells them apart. */
function line(text: string, known: Known) {
  const [, said = "", words = ""] = BEFORE_COLON.exec(text.trim()) ?? [];
  const somebody = SOMEBODY.test(said) || known.has(speaker(said));
  const only = new Set(known.values()).size === 1 ? [...known.values()][0] : "the person";
  const [first, ...how] = somebody ? said.split(",").map((x) => x.trim()) : [only];
  const who = known.get(first.toLowerCase()) ?? first;
  const rest = somebody ? words : text.trim();
  return { who, how: how.filter(Boolean).join(", "), words: rest.replace(/^["“](.*)["”]$/s, "$1") };
}

/** What stands before a colon and is spoken all the same, as it names nobody the clip shows: "Mia", "Listen". */
export function spokenNames(r: Recipe) {
  const texts = lines(r.video.speech).flatMap((p) => [p.t, ...p.versions]);
  const said = texts.map((t) => BEFORE_COLON.exec(t.trim())?.[1] ?? "");
  const known = knownIn(r, asWritten, referenced(r, asWritten));
  return [...new Set(said.filter((who) => who && !SOMEBODY.test(who) && !known.has(speaker(who))))];
}

/** Each line as H3 has it: the words untouched in their tag, and one number a speaker keeps. */
function spoken(r: Recipe, pick: Pick, s: Subjects | null) {
  const { video } = r;
  const known = knownIn(r, pick, s);
  let heard: string[] = []; // who has spoken, in order: their numbers
  const say = (text: string) => {
    const { who, how, words } = line(text, known);
    const key = who.toLowerCase();
    const ids = heard.includes(key) ? heard : [...heard, key];
    const said = `${cap(who)} (S${ids.indexOf(key) + 1})${how && `, ${how},`} says: <d>[${video.language}] ${words}</d>`;
    return { said, ids };
  };
  return lines(video.speech).map((p) => {
    // the view of every version at once: each as it is sent, and the lines after it as they follow the first
    const every = pick === marking && p.versions.length ? [p.t, ...p.versions].map(say) : null;
    const { said, ids } = every?.[0] ?? say(pick(p));
    heard = ids;
    return every ? marked(every.map((v) => v.said)) : said;
  });
}

/** A text with each person's name as the clip shows them, as H3 knows nobody by name: "<Subject 1>", or "the woman". */
const namelessIn = (r: Recipe, pick: Pick, s: Subjects | null) => (text: string) => {
  const { described } = describedIn(r, pick, s?.labels);
  return described
    .filter((c) => !isPlaceholder(c.name))
    .reduce((t, c) => {
      const name = c.name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const shown = s?.labels.person[c.id] ?? reference(c, described);
      return t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`, "giu"), () => shown);
    }, text);
};

const lines = (ps: Phrase[]) => ps.filter((p) => p.on && p.t.trim());

function scoreOf({ video }: Recipe, pick: Pick) {
  const music = chosen(video.music, pick).filter(Boolean).join(", ");
  return music ? `${cap(music)}.` : "N/A";
}

/** The same rows as the six fields of a clip from references. The look opens the description there, before the shot. */
function fromReferences(r: Recipe, triggers: Triggers, pick: Pick, [sound, music]: string[]) {
  const s = subjects(r, pick);
  const { described } = describedIn(r, pick, s.labels);
  const shown = described.map((c) => s.labels.person[c.id] ?? reference(c, described));
  const look = chosen(r.scene.style, asFilmed(pick)).filter(Boolean).join(", ");
  const style = [s.style && `The target video is in the style of ${s.style}.`, look && `Its look: ${look}.`];
  const plain = { ...r, scene: { ...r.scene, style: [] } };
  const where = s.labels.place ? ` in ${s.labels.place}` : "";
  const fields = {
    subject_definitions: s.defined.join("\n"),
    summary: [
      `[reference generation] The target video shows ${and(shown) || "a scene"}${where}.`,
      ...sentences(r.video.motion, pick),
    ].join(" "),
    retention_analysis: s.kept.join("\n"),
    detailed_description: [
      ...style.filter(Boolean),
      [
        "[Shot 1]",
        compose(plain, triggers, asFilmed(pick), s.labels),
        ...spoken(r, pick, s),
        ...cutTo(r.video, namelessIn(r, pick, s)),
      ]
        .filter(Boolean)
        .join(" "),
    ].join("\n"),
    overall_soundscape: sound,
    non_diegetic_music: music,
  };
  return Object.entries(fields)
    .map(([name, text]) => `${name}:\n${text}`)
    .join("\n\n");
}

const name = (n: number) => `<Picture ${n}>`;
/** Which of `count` images a prompt written by hand says nothing of, and which it speaks of that are not there. */
export function pictured(written: string, count: number) {
  const said = new Set([...written.matchAll(/<Picture (\d+)>/g)].map((m) => Number(m[1])));
  const sent = Array.from({ length: count }, (_, i) => i + 1);
  return {
    missing: sent.filter((n) => !said.has(n)).map(name),
    unknown: [...said].filter((n) => !sent.includes(n)).map(name),
  };
}

const asClip = (r: Recipe): Recipe => ({
  ...r,
  scene: { ...r.scene, shot: filmed(r.scene.shot), style: filmed(r.scene.style) },
});

/** A phrase's text as it is picked, a version of it too; the view of every version has them from asClip. */
const asFilmed = (pick: Pick): Pick => (pick === marking ? pick : (p) => filmedText(pick(p)));

/** All of it after the first-frame line: what the rows say, or what was written by hand in their place. */
export function script(recipe: Recipe, triggers: Triggers, pick: Pick = asWritten) {
  const r = asClip(recipe);
  const filmedPick = asFilmed(pick);
  const { video } = r;
  if (!inUse(r).rows) return (video.written ?? "").trim();
  const heard = [sentences(video.sound, pick).join(" ") || QUIET, scoreOf(r, pick)];
  if (video.referenced) return fromReferences(r, triggers, pick, heard);
  const keep = verbatim(video.keep ?? KEEP);
  const scene = startOf(video)
    ? [`The scene shown in <Picture 1> continues${keep && `, keeping ${keep}`}.`]
    : [];
  const landing = endOf(video) ? ["By the end it arrives at the scene shown in <Picture 2>."] : [];
  const seen = [
    ...scene,
    compose(r, triggers, filmedPick),
    ...spoken(r, pick, null),
    ...landing,
    ...cutTo(video, namelessIn(r, pick, null)),
  ];
  return [
    `integrated_multimodal_description: [Shot 1] ${seen.filter(Boolean).join(" ")}`,
    `overall_soundscape: ${heard[0]}`,
    `non_diegetic_music: ${heard[1]}`,
  ].join("\n\n");
}

/** The same in short, for the library to show and search: what happens and what is said. */
export function gist(r: Recipe, triggers: Triggers, pick: Pick = asWritten) {
  if (inUse(r).rows)
    return [
      compose(asClip(r), triggers, asFilmed(pick)),
      ...lines(r.video.speech).map((p) => pick(p).trim()),
      ...laterShots(r.video).map((s) => `${cap(verbatim(s.text))}.`),
    ]
      .filter(Boolean)
      .join(" ");
  const field =
    /(?:integrated_multimodal|detailed)_description:\s*(.*?)\s*(?=\n\s*(?:overall_soundscape|non_diegetic_music):|$)/s;
  const written = r.video.written ?? "";
  const own =
    /The scene shown in <Picture 1> continues(, keeping [^.]*)?\.\s*|By the end it arrives at the scene shown in <Picture 2>\.\s*|<\/?d>|\[Shot \d+\]\s*|<Subject \d+>( \(S\d+\))?,?\s*/g;
  return (field.exec(written)?.[1] ?? written).replace(own, "").trim() || written.trim();
}

/** The trigger words a prompt written by hand does not have. */
export const untold = (written: string, { lead, of }: Triggers) =>
  [...lead, ...Object.values(of).flat()].filter(
    (t) => !written.toLowerCase().includes(verbatim(t).toLowerCase()),
  );
