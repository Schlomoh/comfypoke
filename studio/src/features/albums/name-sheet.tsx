// A name for a new folder, or a new one for a folder: typed, then Create or Rename.
import { useState } from "react";

import { Button } from "@/ui/button";
import { Input } from "@/ui/field";
import { Sheet } from "@/ui/modal";

export function NameForm({
  initial = "",
  action,
  onSave,
}: {
  initial?: string;
  action: string;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  const clean = name.trim().replace(/\s+/g, " ");
  return (
    <form
      className="flex gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (clean && clean !== initial) onSave(clean);
      }}
    >
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="folder name"
        aria-label="Folder name"
        enterKeyHint="done"
        className="min-w-0 flex-1"
      />
      <Button type="submit" disabled={!clean || clean === initial}>
        {action}
      </Button>
    </form>
  );
}

export function NameSheet({
  open,
  title,
  initial,
  action,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  initial?: string;
  action: string;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <NameForm
        initial={initial}
        action={action}
        onSave={(n) => {
          onSave(n);
          onClose();
        }}
      />
    </Sheet>
  );
}
