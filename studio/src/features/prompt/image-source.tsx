// The ways to an image a clip starts from or refers to: the one on the stage, the library, or a photo from the device.
import { useAtomValue } from "jotai";
import { useRef, useState } from "react";

import { addPhoto } from "@/data/db/renders";
import { useSpace } from "@/data/db/space";
import { errorText } from "@/domain/format";
import { isPicture, type Render } from "@/domain/library/render";
import { Thumb } from "@/features/library/thumb";
import { rendersAtom, stageAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Input } from "@/ui/field";
import { Sheet } from "@/ui/modal";
import { notify } from "@/ui/notify";
import { Note } from "@/ui/text";

const PAGE = 60; // each tile is decrypted as it shows

type PickerProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  onPick: (r: Render) => void;
  offer?: (r: Render) => boolean;
};

/** `offer`: what can be picked, pictures unless said. */
export function LibraryPicker({ open, title, onClose, onPick, offer = isPicture }: PickerProps) {
  const images = (useAtomValue(rendersAtom) ?? []).filter(offer);
  const [shown, setShown] = useState(PAGE);
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {images.length === 0 && <Note>No images in this workspace yet.</Note>}
      <div className="grid grid-cols-3 gap-px sm:grid-cols-4">
        {open &&
          images.slice(0, shown).map((r) => (
            <Thumb
              key={r.id}
              render={r}
              active={false}
              onSelect={(x) => {
                onPick(x);
                onClose();
              }}
            />
          ))}
      </div>
      {images.length > shown && (
        <Button onClick={() => setShown(shown + PAGE)}>Show more of {images.length}</Button>
      )}
    </Sheet>
  );
}

type SourceProps = {
  title: string;
  onPick: (id: string) => void;
  /** Takes a photo from the device as it is; without it, the photo joins the library and is picked from there. */
  onPhoto?: (photo: File) => void;
  offer?: PickerProps["offer"];
};

export function ImageSource({ title, onPick, onPhoto, offer }: SourceProps) {
  const stage = useAtomValue(stageAtom).render;
  const space = useSpace();
  const [picking, setPicking] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const upload = (f: File) =>
    addPhoto(space, f).then(
      (r) => onPick(r.id),
      (e: unknown) => notify(`Could not read that photo: ${errorText(e)}`, { bad: true }),
    );
  return (
    <div className="flex flex-wrap gap-2">
      {stage && isPicture(stage) && <Button onClick={() => onPick(stage.id)}>On the stage</Button>}
      <Button onClick={() => setPicking(true)}>Library</Button>
      <Button onClick={() => file.current?.click()}>Photo</Button>
      <Input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f && onPhoto) onPhoto(f);
          else if (f) void upload(f);
        }}
      />
      <LibraryPicker
        open={picking}
        title={title}
        onClose={() => setPicking(false)}
        onPick={(r) => onPick(r.id)}
        offer={offer}
      />
    </div>
  );
}
