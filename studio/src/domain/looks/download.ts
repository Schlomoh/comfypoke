// A model on Civitai or Hugging Face, as the studio's server found it behind a link, and its way onto the volume.
import type { Catalog } from "@/domain/looks/catalog";

export type Kind = "lora" | "checkpoint";
/** `family`: the studio's for what it was made for; null: none it runs, or nothing says. */
export type SourceFile = { name: string; size: number; url: string; kind: Kind; family: string | null };
export type Found = {
  title: string;
  base: string; // what it was made for, in the site's words; "" when it does not say
  files: SourceFile[];
  triggers: string[];
};
export type Download = {
  id: string;
  name: string;
  kind: Kind;
  state: "running" | "done" | "failed";
  done: number;
  total: number;
  rate: number; // bytes a second
  error: string | null;
};

export const SITES = [
  { id: "civitai", label: "Civitai", where: "civitai.com/user/account, API Keys" },
  { id: "huggingface", label: "Hugging Face", where: "huggingface.co/settings/tokens, type Read" },
] as const;
export type Site = (typeof SITES)[number]["id"];
/** Whose link it is, by its host as the server tells them apart (api/sources.py): only that site's token goes with it. */
export function siteOf(link: string): Site | null {
  const said = link.trim();
  if (/^[\w.-]+\/[\w.-]+$/.test(said) && !/^(www\.)?(civitai\.\w+|huggingface\.co|hf\.co)\//.test(said))
    return "huggingface"; // owner/repo
  const url = said.includes("://") ? said : `https://${said}`;
  const host = URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : "";
  if (/^civitai\.(com|red|green)$/.test(host)) return "civitai";
  return host === "huggingface.co" || host === "hf.co" ? "huggingface" : null;
}

export const size = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;

const LARGEST = 27e9; // what has been run here: Krea 2 with its encoder, H3's own at 21 GB

/** What speaks against a file, a sentence each; nothing when it should run. */
export function doubts({ base }: Found, file: SourceFile, kind: Kind, { families }: Catalog) {
  const { family } = file;
  const out: string[] = [];
  if (!family && !base) out.push("Nothing there says which model it was made for.");
  else if (!family) {
    const runs = [...families.map((f) => f.label), "MiniMax H3"].join(", ");
    out.push(`Made for ${base}, which the studio does not run: it runs ${runs}.`);
  }
  if (kind === "checkpoint" && file.size > LARGEST) out.push(`At ${size(file.size)} it may not fit the GPU.`);
  return out;
}

/** The family to note for a LoRA: what the person says of H3 counts over what its site or name says. */
export const familyOf = ({ family }: SourceFile, h3: boolean) => {
  if (h3) return "h3";
  return family === "h3" ? null : family;
};

/** All of it is there, and it is being put on the volume: too late to cancel. */
export const saving = ({ state, done, total }: Download) =>
  state === "running" && total > 0 && done === total;

/** How far it is, 0 to 1. */
export const share = ({ state, done, total }: Download) =>
  state === "done" ? 1 : done / (total || Infinity);

/** "1.2 of 4.0 GB · 210 MB/s · 13 s left" */
export function progressSaid(d: Download) {
  const { done, total, rate } = d;
  if (!done || !rate) return "starting…";
  if (saving(d)) return "saving…";
  const left = total ? Math.ceil((total - done) / rate) : 0;
  const time = left >= 90 ? `${Math.ceil(left / 60)} min` : `${left} s`;
  const at = `${size(rate)}/s`;
  return total ? `${size(done)} of ${size(total)} · ${at} · ${time} left` : `${size(done)} · ${at}`;
}
