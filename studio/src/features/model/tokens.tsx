// The model sites' tokens, folded under the downloads: typed once, never shown again.
import { useState } from "react";

import { useSpace } from "@/data/db/space";
import { saveToken, useTokenSites } from "@/data/db/tokens";
import { errorText } from "@/domain/format";
import { SITES, type Site } from "@/domain/looks/download";
import { Button } from "@/ui/button";
import { Disclosure } from "@/ui/disclosure";
import { Input, Labeled } from "@/ui/field";
import { notify } from "@/ui/notify";
import { Note } from "@/ui/text";

type FieldProps = { site: Site; label: string; where: string; kept: boolean };

function TokenField({ site, label, where, kept }: FieldProps) {
  const space = useSpace();
  const [typed, setTyped] = useState("");
  const save = (token: string) =>
    saveToken(space, site, token).then(
      () => setTyped(""),
      (e: unknown) => notify(`Could not keep the token: ${errorText(e)}`, { bad: true }),
    );
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (typed.trim()) void save(typed.trim());
      }}
    >
      <Labeled label={label} className="min-w-0 flex-1">
        <Input
          type="password"
          autoComplete="off"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={kept ? "kept; type to replace" : where}
        />
      </Labeled>
      {kept && !typed ? (
        <Button variant="quiet" onClick={() => void save("")}>
          Forget
        </Button>
      ) : (
        <Button type="submit" disabled={!typed.trim()}>
          Keep
        </Button>
      )}
    </form>
  );
}

export function Tokens() {
  const [open, setOpen] = useState(false);
  const kept = useTokenSites();
  const named = SITES.filter((s) => kept?.includes(s.id)).map((s) => s.label);
  return (
    <Disclosure
      summary={`Tokens · ${named.length ? named.join(", ") : "none kept"}`}
      open={open}
      onToggle={setOpen}
    >
      {SITES.map((s) => (
        <TokenField key={s.id} site={s.id} label={s.label} where={s.where} kept={!!kept?.includes(s.id)} />
      ))}
      <Note>
        Civitai gives no file without one; Hugging Face asks only for gated models. Kept encrypted in this
        workspace, sent to your studio with a download, used there once and not stored.
      </Note>
    </Disclosure>
  );
}
