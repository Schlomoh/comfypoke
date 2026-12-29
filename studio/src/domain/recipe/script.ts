// A clip's prompt as H3 reads it, in the format it was trained on (docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md in
// MiniMaxAI/MiniMax-H3): one field for what is seen and said, one for what is heard, one for the score, none left out. The
// line that ties a start image to the first frame goes before it on the server (graphs.FIRST_FRAME).
import type { Triggers } from "@/domain/looks/loras";
import { asWritten, cap, chosen, compose, sentences, verbatim, type Pick } from "@/domain/recipe/compose";
import { marked, marking } from "@/domain/recipe/marked";
import { inUse, type Phrase, type Recipe } from "@/domain/recipe/recipe";

/** What a clip holds on to of its start image, unless told otherwise. */
export const KEEP = "its people, their faces and clothes";
const QUIET = "Natural ambient sound that fits the scene.";

const BEFORE_COLON = /^([^:"“]{1,60}):(?!\d)\s*(.+)$/s;
const SOMEBODY = /^(an?|the|he|she|they|both|everyone|someone)\b/i;

/** A line of speech: "the woman, softly: I'm home". Who comes before the first colon and how after a comma. It has to read
 * as somebody the clip shows, or "Listen: I'm leaving" would lose its first word; H3 knows nobody by name either. What names
 * nobody is the person's, all of it. */
function line(text: string) {
  const [, said = "", words = ""] = BEFORE_COLON.exec(text.trim()) ?? [];
  const somebody = SOMEBODY.test(said);
  const [who, ...how] = somebody ? said.split(",").map((x) => x.trim()) : ["the person"];
  const rest = somebody ? words : text.trim();
  return { who, how: how.filter(Boolean).join(", "), words: rest.replace(/^["“](.*)["”]$/s, "$1") };
}

/** What stands before a colon and is spoken all the same, as it names nobody the clip shows: "Mia", "Listen". */
export function spokenNames(r: Recipe) {
  const texts = lines(r.video.speech).flatMap((p) => [p.t, ...p.versions]);
  const said = texts.map((t) => BEFORE_COLON.exec(t.trim())?.[1] ?? "");
  return [...new Set(said.filter((who) => who && !SOMEBODY.test(who)))];
}

/** Each line as H3 has it: the words untouched in their tag, and one number a speaker keeps. */
function spoken({ video }: Recipe, pick: Pick) {
  let known: string[] = []; // who has spoken, in order: their numbers
  const say = (text: string) => {
    const { who, how, words } = line(text);
    const key = who.toLowerCase();
    const ids = known.includes(key) ? known : [...known, key];
    const said = `${cap(who)} (S${ids.indexOf(key) + 1})${how && `, ${how},`} says: <d>[${video.language}] ${words}</d>`;
    return { said, ids };
  };
  return lines(video.speech).map((p) => {
    // the view of every version at once: each as it is sent, and the lines after it as they follow the first
    const every = pick === marking && p.versions.length ? [p.t, ...p.versions].map(say) : null;
    const { said, ids } = every?.[0] ?? say(pick(p));
    known = ids;
    return every ? marked(every.map((v) => v.said)) : said;
  });
}

const lines = (ps: Phrase[]) => ps.filter((p) => p.on && p.t.trim());

/** All of it after the first-frame line: what the rows say, or what was written by hand in their place. */
export function script(r: Recipe, triggers: Triggers, pick: Pick = asWritten) {
  const { video } = r;
  if (!inUse(r).rows) return (video.written ?? "").trim();
  const keep = verbatim(video.keep ?? KEEP);
  const scene = video.start
    ? [`The scene shown in <Picture 1> continues${keep && `, keeping ${keep}`}.`]
    : [];
  const seen = [...scene, compose(r, triggers, pick), ...spoken(r, pick)];
  const music = chosen(video.music, pick).filter(Boolean).join(", ");
  return [
    `integrated_multimodal_description: [Shot 1] ${seen.filter(Boolean).join(" ")}`,
    `overall_soundscape: ${sentences(video.sound, pick).join(" ") || QUIET}`,
    `non_diegetic_music: ${music ? `${cap(music)}.` : "N/A"}`,
  ].join("\n\n");
}

/** The same in short, for the library to show and search: what happens and what is said. */
export function gist(r: Recipe, triggers: Triggers, pick: Pick = asWritten) {
  if (inUse(r).rows)
    return [compose(r, triggers, pick), ...lines(r.video.speech).map((p) => pick(p).trim())]
      .filter(Boolean)
      .join(" ");
  const field =
    /integrated_multimodal_description:\s*(.*?)\s*(?=\n\s*(?:overall_soundscape|non_diegetic_music):|$)/s;
  const written = r.video.written ?? "";
  const own = /The scene shown in <Picture 1> continues(, keeping [^.]*)?\.\s*|<\/?d>|\[Shot \d+\]\s*/g;
  return (field.exec(written)?.[1] ?? written).replace(own, "").trim() || written.trim();
}

/** The trigger words a prompt written by hand does not have. */
export const untold = (written: string, { lead, of }: Triggers) =>
  [...lead, ...Object.values(of).flat()].filter(
    (t) => !written.toLowerCase().includes(verbatim(t).toLowerCase()),
  );
