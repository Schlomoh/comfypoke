// A render as the file it leaves the device as: the PNG with its settings written in, or a clip's MP4 as it was made.
import { loadImage, loadVideo } from "@/data/db/renders";
import type { Space } from "@/data/db/space";
import { withMetadata } from "@/domain/library/png";
import type { Render } from "@/domain/library/render";

export const exported = async (space: Space, r: Render): Promise<Blob> =>
  r.video ? loadVideo(space, r.id) : withMetadata(await loadImage(space, r.id), r);
