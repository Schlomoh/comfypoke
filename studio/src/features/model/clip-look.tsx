// The Look tab in Video mode: which H3 checkpoint, the clips' own LoRA stack, and how they are sampled. No CFG and no
// negative prompt: H3 is distilled to run without them.
import { useAtom } from "jotai";

import { useCatalog } from "@/data/queries";
import { modelName, shortName, typedNumber } from "@/domain/format";
import type { VideoModel } from "@/domain/looks/catalog";
import { checkpointOf, checkpointsFor, sampling, withCheckpoint } from "@/domain/recipe/clip";
import type { VideoSettings } from "@/domain/recipe/recipe";
import { Loras } from "@/features/model/loras";
import { recipeAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Input, Labeled, Select } from "@/ui/field";
import { Section } from "@/ui/section";
import { Note } from "@/ui/text";

type Props = { video: VideoSettings; offered: VideoModel; put: (change: Partial<VideoSettings>) => void };
type File = VideoModel["models"][number];

const option = ({ file }: File) => (
  <option key={file} value={file}>
    {modelName(file)} · {shortName(file)}
  </option>
);

function Checkpoint({ video, offered, put }: Props) {
  const file = checkpointOf(video, offered);
  const model = offered.models.find((m) => m.file === file);
  const fitting = checkpointsFor(video, offered);
  const others = fitting.filter((m) => !m.verified);
  return (
    <Section
      title="Model"
      right={
        model &&
        !model.verified && <span className="font-mono text-[10.5px] text-warn uppercase">unverified</span>
      }
    >
      <Select mono value={file} onChange={(e) => put(withCheckpoint(video, offered, e.target.value))}>
        {!fitting.some((m) => m.file === file) && (
          <option value={file}>
            {shortName(file)} ({model ? "does not start a clip this way" : "not on the volume"})
          </option>
        )}
        <optgroup label="Verified">{fitting.filter((m) => m.verified).map(option)}</optgroup>
        {others.length > 0 && <optgroup label="Unverified, at your own risk">{others.map(option)}</optgroup>}
      </Select>
      {video.referenced && (
        <Note>For clips from references. One from words or an image runs on its own checkpoint.</Note>
      )}
      {model && !model.verified && (
        <Note tone="warn">
          Not tested in the studio.{" "}
          {model.turbo && "Its name says a turbo is merged in, so it runs without the turbo LoRA. "}
          If it is another kind of model, the clip fails after the GPU has loaded it, and that time is billed.
        </Note>
      )}
      {others.length === 0 && (
        <Note>
          Add another {offered.label} checkpoint with{" "}
          <code className="font-mono text-muted">
            tools/sync.sh civitai &lt;url&gt; diffusion_models --h3
          </code>
          .
        </Note>
      )}
    </Section>
  );
}

function Pick({ label, value, usual, options, onPick }: PickProps) {
  return (
    <Labeled label={label}>
      <Select value={value ?? ""} onChange={(e) => onPick(e.target.value || null)}>
        <option value="">{usual}</option>
        {options
          .filter((o) => o !== usual)
          .map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
      </Select>
    </Labeled>
  );
}
type PickProps = {
  label: string;
  value: string | null;
  usual: string;
  options: string[];
  onPick: (v: string | null) => void;
};

function ClipSampling({ video, offered, put }: Props) {
  const changed = [video.steps, video.turbo, video.sampler, video.scheduler].some((x) => x !== null);
  const { turbo, steps: usual } = sampling({ ...video, steps: null }, offered);
  return (
    <Section
      title="Sampling"
      tip="How a clip is worked out. The turbo LoRA makes few steps enough; without it H3 wants about 20. Time grows with the steps. H3 runs without CFG, so it has no negative prompt either."
      right={
        changed && (
          <Button
            variant="text"
            onClick={() => put({ turbo: null, steps: null, sampler: null, scheduler: null })}
          >
            reset
          </Button>
        )
      }
    >
      <Checkbox
        on={turbo}
        onChange={(on) => put({ turbo: on })}
        label="Turbo LoRA. Off for a checkpoint that has one merged in, or one of your own in the stack"
      />
      <div className="grid grid-cols-3 gap-2">
        <Labeled label="Steps">
          <Input
            mono
            inputMode="numeric"
            value={video.steps ?? ""}
            placeholder={String(usual)}
            onChange={(e) => {
              const steps = typedNumber(e.target.value, true);
              put({ steps: steps && Math.min(steps, offered.max_steps) });
            }}
          />
        </Labeled>
        <Pick
          label="Sampler"
          value={video.sampler}
          usual={offered.samplers[0]}
          options={offered.samplers}
          onPick={(sampler) => put({ sampler })}
        />
        <Pick
          label="Scheduler"
          value={video.scheduler}
          usual={offered.schedulers[0]}
          options={offered.schedulers}
          onPick={(scheduler) => put({ scheduler })}
        />
      </div>
    </Section>
  );
}

export function ClipLook() {
  const [{ video }, setRecipe] = useAtom(recipeAtom);
  const offered = useCatalog().catalog.video;
  const put = (change: Partial<VideoSettings>) =>
    setRecipe((r) => ({ ...r, video: { ...r.video, ...change } }));
  return (
    <div>
      {offered ? (
        <Checkpoint video={video} offered={offered} put={put} />
      ) : (
        <Section title="Model">
          <Note>No video model in this deploy.</Note>
        </Section>
      )}
      <Loras key="video" />
      {offered && <ClipSampling video={video} offered={offered} put={put} />}
    </div>
  );
}
