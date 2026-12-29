// The full-screen layer a frame is set in: the picture opened, and what is done with it (face-crop.tsx, reframe.tsx).
import { useEffect, useState, type ReactNode } from "react";

import { loadImage } from "@/data/db/renders";
import { useSpace, type Space } from "@/data/db/space";
import { errorText } from "@/domain/format";
import { Button } from "@/ui/button";
import { Modal } from "@/ui/modal";
import { Note } from "@/ui/text";

/** What is framed: an image of the library, or a photo as it is. */
export type Source = { render: string } | { photo: Blob };
export type Opened = { photo: Blob; size: { width: number; height: number } };

const open = async (space: Space, from: Source): Promise<Opened> => {
  const photo = "photo" in from ? from.photo : await loadImage(space, from.render);
  const bmp = await createImageBitmap(photo, { imageOrientation: "from-image" });
  const size = { width: bmp.width, height: bmp.height };
  bmp.close();
  return { photo, size };
};

/** Open while there is something to frame; `children` get it once it is read. */
export function FrameLayer({
  from,
  title,
  label,
  onClose,
  children,
}: {
  from: Source | null;
  title: string;
  label: string;
  onClose: () => void;
  children: (opened: Opened, key: string) => ReactNode;
}) {
  const space = useSpace();
  const [opened, setOpened] = useState<{ from: Source; id: string; it?: Opened; why?: string }>();
  useEffect(() => {
    if (!from) return;
    let live = true;
    open(space, from).then(
      (it) => live && setOpened({ from, id: crypto.randomUUID(), it }),
      (e: unknown) => live && setOpened({ from, id: "", why: errorText(e) }),
    );
    return () => {
      live = false;
    };
  }, [space, from]);
  const now = opened?.from === from ? opened : undefined;
  return (
    <Modal
      open={!!from}
      onClose={onClose}
      label={label}
      className="m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden overscroll-none bg-bg open:flex open:flex-col data-keyboard:fixed data-keyboard:top-(--vv-top) data-keyboard:h-(--visible)"
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="relative min-w-0 flex-1">
          <h2 className="truncate label">{title}</h2>
          <div data-toast-slot className="absolute inset-0 z-10" />
        </div>
        <Button onClick={onClose}>Cancel</Button>
      </div>
      {now?.it ? (
        children(now.it, now.id)
      ) : (
        <Note tone={now?.why ? "bad" : undefined} className="p-4">
          {now?.why ? `Could not read that picture: ${now.why}` : "Opening…"}
        </Note>
      )}
    </Modal>
  );
}
