// The zoom shared by the stage and the viewer: a scale and the point of the image at the center of the
// frame, as fractions, so it stays put when the image changes. `of` is the width of the image the scale was set on:
// another image (its upscale, say) is drawn as wide, so the same spot shows at the same size and two resolutions can
// be compared; none means the image shown.
export type View = { scale: number | null; cx: number; cy: number; of?: number }; // scale: screen px per px of `of`
export const FIT: View = { scale: null, cx: 0.5, cy: 0.5 };

/** The view's scale in the pixels of an image `width` wide, or null at fit: an image of another width than the one the
 * scale was set on is drawn as wide on screen. */
export const scaleFor = (view: View, width: number): number | null =>
  view.scale == null ? null : view.scale * (view.of && width ? view.of / width : 1);

/** The view to keep once the image shown is `width` wide: its scale re-based on it, or stamped with it when it names
 * no image; the same view when there is nothing to change. */
export const rebased = (view: View, width: number, changed: boolean): View => {
  if (view.scale == null || !width) return view;
  if (!view.of) return { ...view, of: width };
  if (changed && view.of !== width) return { ...view, scale: view.scale * (view.of / width), of: width };
  return view;
};
