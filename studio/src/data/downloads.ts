// The models on their way to the volume: looked up, started and followed. They run on Modal, so closing the app stops none.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { api } from "@/data/api";
import { noteDownloaded } from "@/data/db/lora-notes";
import { useSpace } from "@/data/db/space";
import { loadToken } from "@/data/db/tokens";
import { siteOf, type Download, type Found, type Kind, type SourceFile } from "@/domain/looks/download";

const KEY = ["downloads"];
const NONE: Download[] = [];

/** Every download, asked for again every 2 s while one runs. */
export function useDownloads() {
  const q = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.downloads()).downloads,
    refetchInterval: ({ state }) => (state.data?.some((d) => d.state === "running") ? 2000 : false),
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  return q.data ?? NONE;
}

/** Lists the models anew as each download finishes. Mounted once, where the lists are. */
export function useArrivals(downloads: Download[]) {
  const client = useQueryClient();
  const done = downloads
    .filter((d) => d.state === "done")
    .map((d) => d.id)
    .join();
  const before = useRef(done);
  useEffect(() => {
    if (done === before.current) return;
    before.current = done;
    void client.invalidateQueries({ queryKey: ["catalog"] });
  }, [client, done]);
}

export function useFind() {
  const space = useSpace();
  return useMutation({
    mutationFn: async (link: string): Promise<Found> =>
      api.findModel({ link, token: await loadToken(space, siteOf(link)) }),
  });
}

export type Wanted = { file: SourceFile; kind: Kind; h3: boolean; family: string | null; trigger: string };

/** Starts a download, and notes what is known of a LoRA under the name it will have. */
export function useDownload() {
  const space = useSpace();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ file: { url, name }, kind, h3, family, trigger }: Wanted) => {
      const started = await api.download({ url, name, kind, h3, token: await loadToken(space, siteOf(url)) });
      if (kind === "lora") await noteDownloaded(started.name, trigger.trim(), h3 ? "h3" : family);
      return started;
    },
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  });
}

/** Cancels one that runs, or takes one that ended off the list. */
export function useForget() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.forgetDownload(id),
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  });
}
