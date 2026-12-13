// A scale is kept in the pixels of an image (domain/view.ts): one set with none (the keyboard, 1:1) is stamped with the
// image shown, and when this view's own image changes to another width the scale is re-based on it, so it says this
// image's pixels again and the zoom bar stays true. Only on its own image's change: two views of two widths, the stage
// and the viewer, never undo each other.
import { useEffect, useRef } from "react";

import { rebased, type View } from "@/domain/view";

export function useKeptScale(view: View, setView: (v: View) => void, width: number) {
  const shown = useRef(0);
  useEffect(() => {
    if (!width) return;
    const changed = shown.current !== width;
    shown.current = width;
    const next = rebased(view, width, changed);
    if (next !== view) setView(next);
  }, [width, view, setView]);
}
