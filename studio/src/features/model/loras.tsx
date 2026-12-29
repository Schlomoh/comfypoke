// The LoRA stack, in the order it runs: drag a row by its handle to change it. Each row says whose it is (the
// look's, or a saved character's in the cast) and a tap on that gives it to another (lora-row.tsx). A LoRA made for
// another model family stays listed, greyed and skipped when sent.
import { useState } from "react";

import { useLoraNotes } from "@/data/db/lora-notes";
import { useSaved } from "@/data/db/saved";
import { useCatalog } from "@/data/queries";
import { shortName } from "@/domain/format";
import { loraFamilies } from "@/domain/looks/catalog";
import { fits, moved, unmarked } from "@/domain/looks/loras";
import type { StackLora } from "@/domain/recipe/recipe";
import { LoraRow, type Owner } from "@/features/model/lora-row";
import { useGiveLora, useStack } from "@/state/stacks";
import { Select } from "@/ui/field";
import { useReorder } from "@/ui/reorder";
import { Section } from "@/ui/section";
import { Note } from "@/ui/text";

const keyOf = (l: StackLora) => `${l.from ?? ""}:${l.name}`;

export function Loras() {
  const stack = useStack();
  const { loras, change, people, asks } = stack;
  const { catalog } = useCatalog();
  const family = stack.family?.id;
  const notes = useLoraNotes();
  const saved = useSaved();
  const give = useGiveLora(stack);
  const [open, setOpen] = useState<string | null>(null);
  const nameOf = (id: string) => saved.find((s) => s.id === id)?.name ?? "a character";
  const owners: Owner[] = [
    { id: undefined, name: "Look" },
    // saved characters in the cast: one deleted meanwhile can't take a LoRA
    ...saved.filter((s) => people.some((p) => p.savedId === s.id)).map((s) => ({ id: s.id, name: s.name })),
  ];
  const unused = catalog.loras.filter((n) => !loras.some((l) => l.name === n && !l.from));
  const put = (i: number, patch: Partial<StackLora>) =>
    change((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const waits = (l: StackLora) => asks && unmarked(l, notes);
  const off = (l: StackLora) => waits(l) || !fits(l.name, notes, family);
  const move = (from: number, to: number) => change((ls) => moved(ls, from, to));
  const { list, handle, row } = useReorder(move);

  return (
    <Section
      title={`LoRAs · ${loras.filter((l) => l.on && !off(l)).length} active`}
      tip="They run in this order, top first, and their trigger words lead the prompt in the same order: drag a row by its handle to change it. A saved character's LoRAs come and go with that person in the cast, and their trigger words go into that person's description instead. A LoRA marked for another model family stays here, greyed, and is skipped."
    >
      <div ref={list} className="flex flex-col border-t border-line">
        {loras.map((l, i) => (
          <LoraRow
            key={keyOf(l)}
            lora={l}
            index={i}
            last={i === loras.length - 1}
            owner={l.from ? nameOf(l.from) : "Look"}
            owners={family ? owners : []}
            onGive={(o) => give(l, o.id)}
            note={notes.find((n) => n.name === l.name)}
            off={off(l)}
            waits={waits(l)}
            expanded={open === keyOf(l)}
            families={loraFamilies(catalog)}
            handle={handle}
            dragged={row(i)}
            onToggle={() => setOpen(open === keyOf(l) ? null : keyOf(l))}
            put={(patch) => put(i, patch)}
            move={(to) => move(i, to)}
            remove={() => change((ls) => ls.filter((_, j) => j !== i))}
          />
        ))}
      </div>
      {catalog.loras.length === 0 && (
        <Note>
          No LoRAs on the volume yet. Upload one with{" "}
          <code className="font-mono text-muted">tools/sync.sh lora file.safetensors{asks && " --h3"}</code>.
        </Note>
      )}
      {unused.length > 0 && (
        <Select
          value=""
          onChange={(e) => {
            const name = e.target.value;
            const added = { name, strength: 1, on: true };
            change((ls) => [...ls, added]);
            if (waits(added)) setOpen(keyOf(added)); // its row asks what it was made for
          }}
          className="text-muted"
        >
          <option value="">+ Add LoRA</option>
          {unused.map((n) => (
            <option key={n} value={n}>
              {shortName(n)}
            </option>
          ))}
        </Select>
      )}
    </Section>
  );
}
