// The LoRA trigger words and families: tools rather than work, shared by every workspace and kept in the clear.
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";

import { db, type LoraNote } from "@/data/db/schema";
import { useCatalog } from "@/data/queries";
import { withNamed } from "@/domain/looks/loras";

const NO_NOTES: LoraNote[] = [];

/** What is noted of each LoRA, and for one with no family noted, what its file name says. */
export function useLoraNotes() {
  const notes = useLiveQuery(() => db.loraNotes.toArray(), []) ?? NO_NOTES;
  const { video } = useCatalog().catalog;
  return useMemo(() => withNamed(notes, video), [notes, video]);
}
/** Each field of a LoRA's note on its own, keeping the others. */
const putNote = (name: string, patch: Partial<LoraNote>) =>
  db.transaction("rw", db.loraNotes, async () => {
    const old = await db.loraNotes.get(name);
    await db.loraNotes.put({ trigger: "", ...old, ...patch, name });
  });
export const setTrigger = (name: string, trigger: string) => putNote(name, { trigger });
/** The family a LoRA was trained for; "" for not said. */
export const setLoraFamily = (name: string, family: string) => putNote(name, { family: family || undefined });
/** What a download brings with it, where nothing was noted by hand. */
export const noteDownloaded = (name: string, trigger: string, family: string | null) =>
  db.transaction("rw", db.loraNotes, async () => {
    const old = await db.loraNotes.get(name);
    await db.loraNotes.put({
      name,
      trigger: old?.trigger || trigger,
      family: old?.family ?? family ?? undefined,
    });
  });
