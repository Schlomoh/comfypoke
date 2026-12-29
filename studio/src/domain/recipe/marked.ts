// The prompt with the phrases that vary shown with all their versions: marked on the way through compose, told apart after.
import type { Phrase } from "@/domain/recipe/recipe";

const OPEN = "\u0001";
const CLOSE = "\u0002";

export const marked = (texts: string[]) => `${OPEN}${texts.join(" / ")}${CLOSE}`;

/** A picked phrase without what marks it, to look at how it begins. */
export const unmarkedText = (text: string) => (text.startsWith(OPEN) ? text.slice(1) : text);

/** A phrase as compose picks it, with every version when there are some. */
export const marking = (p: Phrase) => (p.versions.length ? marked([p.t, ...p.versions]) : p.t);

export const markedParts = (text: string) =>
  text
    .split(new RegExp(`(${OPEN}[^${CLOSE}]*${CLOSE})`))
    .filter(Boolean)
    .map((part) =>
      part.startsWith(OPEN) ? { text: part.slice(1, -1), varied: true } : { text: part, varied: false },
    );
