// Leaving the workspace and blanking what is on screen: in the workspace dialog, and in the activity sheet, which opens
// from every tab and from the viewer.
import { useAtom } from "jotai";

import { veilAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";

export function WorkspaceControls({ onSwitch }: { onSwitch: () => void }) {
  const [veil, setVeil] = useAtom(veilAtom);
  return (
    <div className="flex flex-col gap-2">
      <Button onClick={onSwitch} className="w-full">
        Switch workspace
      </Button>
      <Checkbox
        on={veil}
        onChange={setVeil}
        label={
          <span className="text-xs text-muted">
            Hide all images and clips, for working where others can see
            <span className="hidden [@media(pointer:fine)]:inline"> (H)</span>
          </span>
        }
      />
    </div>
  );
}
