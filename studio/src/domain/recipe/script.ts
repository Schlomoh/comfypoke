// A clip's prompt as H3 reads it, in the format it was trained on (docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md in
// MiniMaxAI/MiniMax-H3): one field for what is seen and said, one for what is heard, one for the score, none left out. The
// line that ties a start image to the first frame goes before it on the server (graphs.FIRST_FRAME).
import type { Triggers } from "@/domain/looks/loras";
import { asWritten, cap, chosen, compose, sentences, verbatim, type Pick } from "@/domain/recipe/compose";
import { inUse, type Recipe } from "@/domain/recipe/recipe";

/** What a clip holds on to of its start image, unless told otherwise. */
export const KEEP = "its people, their faces and clothes";
const QUIET = "Natural ambient sound that fits the scene.";

/** A line of speech: "the woman, softly: I'm home". Who comes before the first colon, how after a comma; with no colon,
 * it is the person's. */
function line(text: string) {
  const [, said, words] = /^([^:]{1,60}):\s+(.+)$/s.exec(text.trim()) ?? [null, "the person", text.trim()];
  const [who, ...how] = said.split(",").map((s) => s.trim());
  return { who, how: how.filter(Boolean).join(", "), words: words.replace(/^["“](.*)["”]$/s, "$1") };
}

/** Each line as H3 has it: the words untouched in their tag, and one number a speaker keeps. */
function spoken(lines: string[], language: string) {
  const ids: string[] = [];
  return lines.map((text) => {
    const { who, how, words } = line(text);
    const key = who.toLowerCase();
    if (!ids.includes(key)) ids.push(key);
    return `${cap(who)} (S${ids.indexOf(key) + 1})${how && `, ${how},`} says: <d>[${language}] ${words}</d>`;
  });
}

const speech = (r: Recipe, pick: Pick) =>
  r.video.speech
    .filter((p) => p.on && p.t.trim())
    .map((p) => pick(p).trim())
    .filter(Boolean);

/** All of it after the first-frame line: what the rows say, or what was written by hand in their place. */
export function script(r: Recipe, triggers: Triggers, pick: Pick = asWritten) {
  const { video } = r;
  if (!inUse(r).rows) return (video.written ?? "").trim();
  const keep = verbatim(video.keep ?? KEEP);
  const scene = video.start
    ? [`The scene shown in <Picture 1> continues${keep && `, keeping ${keep}`}.`]
    : [];
  const seen = [...scene, compose(r, triggers, pick), ...spoken(speech(r, pick), video.language)];
  const music = chosen(video.music, pick).filter(Boolean).join(", ");
  return [
    `integrated_multimodal_description: [Shot 1] ${seen.filter(Boolean).join(" ")}`,
    `overall_soundscape: ${sentences(video.sound, pick).join(" ") || QUIET}`,
    `non_diegetic_music: ${music ? `${cap(music)}.` : "N/A"}`,
  ].join("\n\n");
}

/** The same in short, for the library to show and search: what happens and what is said. */
export function gist(r: Recipe, triggers: Triggers, pick: Pick = asWritten) {
  if (inUse(r).rows) return [compose(r, triggers, pick), ...speech(r, pick)].filter(Boolean).join(" ");
  const field =
    /integrated_multimodal_description:\s*(.*?)\s*(?=\n\s*(?:overall_soundscape|non_diegetic_music):|$)/s;
  const written = r.video.written ?? "";
  return (field.exec(written)?.[1] ?? written)
    .replace(/The scene shown in <Picture 1>[^.]*\.\s*|<\/?d>|\[Shot \d+\]\s*/g, "")
    .trim();
}

/** The trigger words a prompt written by hand does not have. */
export const untold = (written: string, { lead, of }: Triggers) =>
  [...lead, ...Object.values(of).flat()].filter(
    (t) => !written.toLowerCase().includes(verbatim(t).toLowerCase()),
  );
