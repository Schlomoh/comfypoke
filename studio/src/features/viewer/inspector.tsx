// Everything recorded about one image. Title, notes, folder and character name are the user's and
// editable; how the image was made (prompt, model, seed, LoRAs, upscale) is the record and stays
// as it was. Exported PNGs carry the same record (@/domain/png).
import { useAtomValue } from "jotai";
import { useEffect, useState, type ReactNode } from "react";

import { loadImage, loadVideo, updateRender } from "@/data/db/renders";
import { useSpace } from "@/data/db/space";
import { extension, shortName } from "@/domain/format";
import { byId, pathName } from "@/domain/library/albums";
import { parameters } from "@/domain/library/png";
import { enhancedSaid, isPicture, type Render } from "@/domain/library/render";
import { FaceMatch } from "@/features/viewer/face-match";
import { Linked } from "@/features/viewer/linked";
import { useAlbumActions } from "@/state/albums";
import { allAlbumsAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { CommitInput, Labeled, Textarea } from "@/ui/field";
import { notify } from "@/ui/notify";
import { Heading, Note } from "@/ui/text";

function Field({
  label,
  value,
  onCommit,
  multiline,
  placeholder,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [was, setWas] = useState(value);
  if (value !== was) {
    // the stored value changed under the field: show it
    setWas(value);
    setDraft(value);
  }
  return (
    <Labeled label={label}>
      {multiline ? (
        <Textarea
          value={draft}
          placeholder={placeholder}
          rows={2}
          className="w-full"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft !== value && onCommit(draft)}
        />
      ) : (
        <CommitInput value={value} placeholder={placeholder} className="w-full" onCommit={onCommit} />
      )}
    </Labeled>
  );
}

const copy = (text: string, what: string) =>
  void navigator.clipboard?.writeText(text).then(
    () => notify(`${what} copied`),
    () => notify(`Could not copy the ${what.toLowerCase()}`, { bad: true }),
  );

function facts(render: Render, bytes?: number): [string, ReactNode][] {
  const type = extension(render).toUpperCase();
  const file = bytes ? `${type} · ${(bytes / 1024 / 1024).toFixed(2)} MB` : type;
  if (render.uploaded)
    // nothing rendered it: what it was made with is not a thing to show
    return [
      ["Added", new Date(render.createdAt).toLocaleString()],
      ["Photo", render.uploaded],
      ["Size", `${render.width} × ${render.height}`],
      ["File", file],
      ["Edits with", render.unet ? shortName(render.unet) : ""],
    ];
  const rows: [string, ReactNode][] = [
    ["Created", new Date(render.createdAt).toLocaleString()],
    ["Took", `${render.seconds} s`],
    ["Model", `${render.unet ? shortName(render.unet) : render.model}${finishedBy(render)}`],
    ["Family", render.family],
    ["Size", `${render.width} × ${render.height}`],
    ["Steps", render.steps],
    ["CFG", render.cfg],
    [
      "Seed",
      <Button
        key="seed"
        variant="link"
        size="inline"
        className="px-0"
        onClick={() => copy(String(render.seed), "Seed")}
      >
        {render.seed}
      </Button>,
    ],
    [
      "LoRAs",
      render.loras?.length
        ? render.loras.map((l) => `${shortName(l.name)} ${l.strength}`).join(", ")
        : "none",
    ],
    ["File", file],
  ];
  const clip = render.video;
  if (clip)
    rows.push(
      ["Length", `${clip.seconds} s`],
      ...(clip.sampler
        ? ([
            ["Turbo LoRA", clip.turbo ? "on" : "off"],
            ["Sampling", `${clip.sampler} · ${clip.scheduler}`],
          ] satisfies [string, ReactNode][])
        : ([["Quality", clip.quality]] satisfies [string, ReactNode][])),
    );
  if (clip?.references) rows.push(["References", String(clip.references)]);
  if (clip?.sound) rows.push(["Sound", clip.sound]);
  if (clip?.keep) rows.push(["Keeps", clip.keep]);
  if (render.reference) rows.push(["Face", "swapped in from a face photo"]);
  else if (render.face_pass) rows.push(["Face", `redrawn at ${render.face_pass}`]);
  const e = render.edit;
  if (e?.dress) {
    const d = e.dress;
    const finish = typeof d.finish === "string" ? d.finish : d.finish && "Krea 2";
    rows.push([
      "Outfit",
      `"${e.prompt}" in place of ${e.target}, body held ${d.hold} · dressed by ${d.dresser ?? "Z-Image Turbo"}${finish ? ` · finished by ${finish}${d.strength ? ` at ${d.strength}` : ""}` : ""}${e.face ? ` · ${e.face}'s face` : ""}`,
    ]);
  } else if (e)
    rows.push([
      "Edit",
      `repainted "${e.prompt}"${e.target ? ` where "${e.target}" was found` : ""}${e.setup ? ` · with ${e.setup}` : ""}${e.face ? ` · ${e.face}'s face` : ""}`,
    ]);
  const f = render.reframe;
  if (f)
    rows.push([
      "Reframed",
      `${f.box.w}×${f.box.h} of the image it came from${f.different ? ` · "${f.different}" at ${f.strength}` : ""}`,
    ]);
  const u = render.upscale;
  if (u)
    rows.push([
      "Upscale",
      `SeedVR2 ${u.megapixels} MP${u.prompt ? ` · touch-up "${u.prompt}" at ${u.denoise}` : ""}`,
    ]);
  for (const p of render.continued ?? []) rows.push(["Continued", `${p.text} · ${p.seconds} s`]);
  if (render.enhance) rows.push(["Enhanced", enhancedSaid(render.enhance)]);
  return rows;
}

/** A render's finish pass, after its model: " → krea2_raw_bf16 at 0.35". */
const finishedBy = (r: Render) =>
  r.finish && !r.edit ? ` → ${shortName(r.finish.unet)} at ${r.finish.denoise}` : "";

export function Inspector({ render }: { render: Render }) {
  const space = useSpace();
  const albums = useAtomValue(allAlbumsAtom);
  const { moveTo } = useAlbumActions();
  const clip = !!render.video;
  const prompt = render.video?.script ?? render.prompt; // a clip's as H3 read it
  const [bytes, setBytes] = useState<number>();
  useEffect(() => {
    (clip ? loadVideo : loadImage)(space, render.id).then(
      (b) => setBytes(b.size),
      () => setBytes(undefined),
    );
  }, [space, render.id, clip]);
  const edit = (patch: Partial<Render>) =>
    void updateRender(space, render.id, (r) => ({ ...r, ...patch })).then(() => notify("Saved"));
  const { recipe: _, ...record } = render;
  const json = JSON.stringify(record, null, 2);

  return (
    <div className="flex flex-col gap-4 p-4 text-xs">
      <Field
        label="Title"
        value={render.title ?? ""}
        placeholder="untitled"
        onCommit={(t) => edit({ title: t.trim() || undefined })}
      />
      <Field
        label="Notes"
        value={render.notes ?? ""}
        multiline
        placeholder="what works, what to change"
        onCommit={(n) => edit({ notes: n.trim() || undefined })}
      />
      <Labeled label="Folder">
        <Button
          className="justify-between"
          onClick={() => moveTo([render])}
          title="Move it, with what was made from it, to another folder (M)"
        >
          <span className="truncate">{pathName(byId(albums), render.album)}</span>
          <span aria-hidden className="text-faint">
            ›
          </span>
        </Button>
      </Labeled>
      <Field
        label="Character"
        value={render.characterName ?? ""}
        placeholder="none"
        onCommit={(c) => edit({ characterName: c.trim() || undefined })}
      />

      {prompt && (
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <Heading>Prompt</Heading>
            <Button variant="text" onClick={() => copy(prompt, "Prompt")}>
              copy
            </Button>
          </div>
          <p className="font-mono leading-relaxed whitespace-pre-wrap text-muted select-text">{prompt}</p>
          {render.negative && (
            <p className="font-mono leading-relaxed text-faint select-text">Negative: {render.negative}</p>
          )}
        </section>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 font-mono">
        {facts(render, bytes).map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-faint">{k}</dt>
            <dd className="min-w-0 break-words text-muted">{v ?? "–"}</dd>
          </div>
        ))}
      </dl>

      {isPicture(render) && <FaceMatch key={render.id} render={render} />}

      <Linked render={render} />

      <details className="border border-line">
        <summary className="flex h-11 cursor-pointer items-center px-2.5 font-mono text-[10.5px] text-muted uppercase fine:h-8">
          Everything, as stored
        </summary>
        <div className="flex flex-col gap-2 border-t border-line p-2.5">
          <div className="flex gap-3">
            <Button variant="text" size="inline" className="px-0" onClick={() => copy(json, "Record")}>
              copy json
            </Button>
            <Button
              variant="text"
              size="inline"
              className="px-0"
              onClick={() => copy(parameters(render), "Parameters")}
            >
              copy parameters
            </Button>
          </div>
          <pre className="max-h-80 overflow-auto font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted select-text">
            {json}
          </pre>
        </div>
      </details>
      <Note>
        {clip
          ? "A saved clip carries none of this; a folder or a zip gets it as JSON beside the file."
          : 'Saved and downloaded PNGs carry this as text chunks: "parameters" for other tools, "studio" as JSON.'}
      </Note>
    </div>
  );
}
