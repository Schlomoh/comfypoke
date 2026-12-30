import type { ReactNode } from "react";

import { useThumb } from "@/data/db/renders";
import type { Render } from "@/domain/library/render";
import { ImageSource } from "@/features/prompt/image-source";
import { Button } from "@/ui/button";
import { Heading, Note } from "@/ui/text";

type PickedProps = {
  label: string;
  picked?: Render;
  note: string;
  offer?: (r: Render) => boolean;
  onPick: (id: string | null) => void;
  children?: ReactNode; // more ways to one
};

/** A picture or a clip that was picked, or the ways to one. */
export function Picked({ label, picked, note, offer, onPick, children }: PickedProps) {
  const url = useThumb(picked?.id ?? "");
  return (
    <div className="flex flex-col gap-1.5">
      <Heading>{label}</Heading>
      {picked ? (
        <div className="flex items-center gap-3">
          <div className="size-16 shrink-0 border border-line bg-panel">
            {url && <img src={url} alt="" className="size-full object-cover" />}
          </div>
          <Note className="min-w-0 flex-1">{note}</Note>
          <Button variant="icon" size="square" onClick={() => onPick(null)} aria-label={`${label}: nothing`}>
            ×
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {children}
          <ImageSource title={label} onPick={onPick} offer={offer} />
        </div>
      )}
    </div>
  );
}
