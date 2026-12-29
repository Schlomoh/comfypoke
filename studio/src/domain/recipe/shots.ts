// The shots of a clip after its first, which is the rows': where each cut falls, and how H3's prompt guide writes one.
import { FRAME } from "@/domain/recipe/camera";
import { article, cap, verbatim } from "@/domain/recipe/compose";
import { laterShots, type VideoSettings } from "@/domain/recipe/recipe";

const DISTANCE = FRAME.find((g) => g.name === "Distance")?.choices ?? [];
/** How close a shot can be. */
export const VIEWS = DISTANCE.map((c) => c.label);
const FIRST = 2; // seconds the first shot keeps, however long the others would be

/** When each later shot starts, in seconds: they end with the clip, shortened alike when they leave the first no room. */
export function cutsOf(v: VideoSettings): number[] {
  const shots = laterShots(v);
  const want = shots.reduce((n, s) => n + s.seconds, 0);
  const fit = want ? Math.min(1, (v.seconds - FIRST) / want) : 1;
  let at = v.seconds - want * fit;
  return shots.map((s) => {
    const start = at;
    at += s.seconds * fit;
    return start;
  });
}
const clock = (s: number) => `00:${s.toFixed(3).padStart(6, "0")}`;

/** "[Shot 2] At 00:03.500, the camera cuts to a close-up of the face. She opens the letter." `nameless`: a text with whom it
 * names as the clip shows them. */
export function cutTo(v: VideoSettings, nameless: (text: string) => string = (t) => t) {
  const cuts = cutsOf(v);
  return laterShots(v).map((s, i) => {
    const view = DISTANCE.find((c) => c.label === s.view)?.text;
    const to = view ? article(view) : "another view of the scene";
    return `[Shot ${i + 2}] At ${clock(cuts[i])}, the camera cuts to ${to}. ${cap(verbatim(nameless(s.text)))}.`;
  });
}
