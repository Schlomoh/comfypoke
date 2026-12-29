// Models from Civitai or Hugging Face onto the volume: a link is looked up, one of its files picked and said what it is.
// They run on Modal and stay listed here until taken off.
import { useState } from "react";

import { useTokenSites } from "@/data/db/tokens";
import { useArrivals, useDownload, useDownloads, useFind, useForget } from "@/data/downloads";
import { useCatalog } from "@/data/queries";
import { errorText, shortName } from "@/domain/format";
import {
  doubts,
  progressSaid,
  saving,
  share,
  siteOf,
  SITES,
  size,
  type Download,
  type Found,
  type Kind,
} from "@/domain/looks/download";
import { Tokens } from "@/features/model/tokens";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Input, Labeled, Select } from "@/ui/field";
import { Sheet } from "@/ui/modal";
import { Segmented } from "@/ui/segmented";
import { Heading, Note, Progress } from "@/ui/text";

const KINDS = [
  { value: "lora", label: "LoRA" },
  { value: "checkpoint", label: "Checkpoint" },
] as const;

function Row({ of }: { of: Download }) {
  const { mutate: forget, isPending } = useForget();
  const running = of.state === "running";
  return (
    <div className="flex items-center gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate font-mono text-xs">{shortName(of.name)}</span>
        {running && <Progress value={share(of)} className="relative" />}
        {of.state === "failed" ? (
          <Note tone="warn">Failed: {of.error}</Note>
        ) : (
          <Note>
            {running ? progressSaid(of) : `Ready among the ${of.kind === "lora" ? "LoRAs" : "models"}.`}
          </Note>
        )}
      </div>
      {!saving(of) && (
        <Button
          variant={running ? "quiet" : "icon"}
          size={running ? undefined : "square"}
          disabled={isPending}
          onClick={() => forget(of.id)}
          aria-label={running ? `Cancel ${of.name}` : `Take ${of.name} off the list`}
        >
          {running ? "Cancel" : "×"}
        </Button>
      )}
    </div>
  );
}

function Pick({ found, onStarted }: { found: Found; onStarted: () => void }) {
  const { catalog } = useCatalog();
  const { mutate: download, isPending, error } = useDownload();
  const [at, setAt] = useState(0);
  const file = found.files[at];
  const [picked, setKind] = useState<Kind | null>(null);
  const kind = picked ?? file.kind;
  const [saidH3, setH3] = useState<boolean | null>(null);
  const h3 = saidH3 ?? file.family === "h3";
  const [trigger, setTrigger] = useState(found.triggers.join(", "));
  return (
    <div className="flex flex-col gap-3 border border-line p-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-ui">{found.title}</span>
        {found.base && <Note>for {found.base}</Note>}
      </div>
      {found.files.length > 1 ? (
        <Labeled label={`File, one of ${found.files.length}`}>
          <Select
            mono
            value={at}
            onChange={(e) => {
              setAt(Number(e.target.value));
              setKind(null);
              setH3(null);
            }}
          >
            {found.files.map((f, i) => (
              <option key={f.url} value={i}>
                {size(f.size)} · {shortName(f.name)}
              </option>
            ))}
          </Select>
        </Labeled>
      ) : (
        <span className="font-mono text-xs break-all text-muted">{file.name}</span>
      )}
      <Segmented value={kind} options={KINDS} onChange={setKind} />
      <Checkbox on={h3} onChange={setH3} label="Made for MiniMax H3: for clips" />
      {kind === "lora" && (
        <Labeled label="Trigger words">
          <Input value={trigger} onChange={(e) => setTrigger(e.target.value)} placeholder="none" />
        </Labeled>
      )}
      {doubts(found, file, kind, catalog).map((d) => (
        <Note key={d} tone="warn">
          {d}
        </Note>
      ))}
      {error && <Note tone="warn">{errorText(error)}</Note>}
      <Button
        variant="primary"
        disabled={isPending}
        onClick={() => download({ file, kind, h3, trigger }, { onSuccess: onStarted })}
      >
        {isPending ? "Starting…" : `Download ${size(file.size)}`}
      </Button>
    </div>
  );
}

function DownloadSheet({
  open,
  onClose,
  downloads,
}: {
  open: boolean;
  onClose: () => void;
  downloads: Download[];
}) {
  const [link, setLink] = useState("");
  const { mutate: find, data: found, isPending, error, reset } = useFind();
  const kept = useTokenSites();
  const site = SITES.find((s) => s.id === siteOf(link));
  const tokenless = !!error && /token/.test(error.message) && !!site && !!kept && !kept.includes(site.id);
  return (
    <Sheet open={open} onClose={onClose} title="Download a model">
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim()) find(link.trim());
        }}
      >
        <Labeled label="Link to its page">
          <Input
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
              reset();
            }}
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            placeholder="civitai.com/models/… or huggingface.co/…"
          />
        </Labeled>
        {!found && (
          <Button type="submit" disabled={isPending || !link.trim()}>
            {isPending ? "Looking…" : "Look up"}
          </Button>
        )}
      </form>
      {error && (
        <Note tone="warn">
          {errorText(error)}. {tokenless && `No ${site.label} token is kept yet: add yours under Tokens.`}
        </Note>
      )}
      {found && (
        <Pick
          key={found.files[0].url}
          found={found}
          onStarted={() => {
            setLink("");
            reset();
          }}
        />
      )}
      {downloads.length > 0 && <Heading>Downloads</Heading>}
      {downloads.map((d) => (
        <Row key={d.id} of={d} />
      ))}
      {downloads.some((d) => d.state === "running") && (
        <Note>They go on with this closed or the phone locked. No GPU runs for them.</Note>
      )}
      <Tokens />
    </Sheet>
  );
}

/** The Look tab's way in, with how far a running download is. */
export function DownloadModel() {
  const [open, setOpen] = useState(false);
  const downloads = useDownloads();
  useArrivals(downloads);
  const running = downloads.filter((d) => d.state === "running");
  const idle = downloads.some((d) => d.state === "failed") ? "one failed" : "Civitai, Hugging Face";
  const part = running.reduce((sum, d) => sum + share(d), 0) / (running.length || 1);
  return (
    <div className="border-b border-line px-4 py-3">
      <Button className="w-full justify-between" onClick={() => setOpen(true)}>
        <span>Download a model</span>
        <span className="font-mono text-xs text-faint tabular-nums">
          {running.length > 0 ? `${Math.floor(part * 100)}%` : idle}
        </span>
      </Button>
      <DownloadSheet open={open} onClose={() => setOpen(false)} downloads={downloads} />
    </div>
  );
}
