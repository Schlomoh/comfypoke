import { markedParts } from "@/domain/recipe/marked";

/** Prompt text with what varies between the renders picked out. */
export function Marked({ text }: { text: string }) {
  return markedParts(text).map((part, i) =>
    part.varied ? (
      // oxlint-disable-next-line react/no-array-index-key -- the parts of one string, in order; nothing reorders them
      <span key={i} className="bg-accent/15 text-accent">
        [{part.text}]
      </span>
    ) : (
      part.text
    ),
  );
}
