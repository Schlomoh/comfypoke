// The shots a clip cuts to after its first, which is the rows': what happens, how close, how long.
import { useAtom } from "jotai";

import { endOf, endWaiting, LATER_SHOTS, SHOT_SECONDS, type LaterShot } from "@/domain/recipe/recipe";
import { VIEWS } from "@/domain/recipe/shots";
import { recipeAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Chip } from "@/ui/chip";
import { LineArea, Select } from "@/ui/field";
import { Heading, Note } from "@/ui/text";

export function Shots() {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const { video } = recipe;
  const edit = (change: (shots: LaterShot[]) => LaterShot[]) =>
    setRecipe((r) => ({ ...r, video: { ...r.video, shots: change(r.video.shots) } }));
  const set = (id: string, change: Partial<LaterShot>) =>
    edit((shots) => shots.map((s) => (s.id === id ? { ...s, ...change } : s)));
  const add = () =>
    edit((shots) => [...shots, { id: crypto.randomUUID(), text: "", view: null, seconds: 3 }]);
  if (endOf(video) || endWaiting(video)) return null; // one path to its last frame
  return (
    <section className="flex flex-col gap-3 border-b border-line px-4 py-3">
      {video.shots.map((s, i) => (
        <div key={s.id} className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <Heading>Shot {i + 2}</Heading>
            <Button
              variant="icon"
              size="square"
              onClick={() => edit((shots) => shots.filter((x) => x.id !== s.id))}
              aria-label={`Take shot ${i + 2} out`}
            >
              ×
            </Button>
          </div>
          <LineArea
            value={s.text}
            onText={(text) => set(s.id, { text })}
            maxLength={600}
            aria-label={`What happens in shot ${i + 2}`}
            placeholder="she opens the letter and smiles"
          />
          <div className="flex gap-2">
            <Select
              value={s.view ?? ""}
              onChange={(e) => set(s.id, { view: e.target.value || null })}
              aria-label={`How close shot ${i + 2} is`}
            >
              <option value="">Any distance</option>
              {VIEWS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </Select>
            <Select
              value={s.seconds}
              onChange={(e) => set(s.id, { seconds: Number(e.target.value) })}
              aria-label={`How long shot ${i + 2} is`}
            >
              {SHOT_SECONDS.map((n) => (
                <option key={n} value={n}>
                  {n} s
                </option>
              ))}
            </Select>
          </div>
        </div>
      ))}
      {video.shots.length < LATER_SHOTS && (
        <Chip tone="quiet" text="body" className="self-start" onClick={add}>
          + Shot {video.shots.length + 2}, after a cut
        </Chip>
      )}
      {video.shots.length > 0 && (
        <Note>
          The rows are the first shot, and what is spoken is spoken there. The clip stays {video.seconds} s.
        </Note>
      )}
    </section>
  );
}
