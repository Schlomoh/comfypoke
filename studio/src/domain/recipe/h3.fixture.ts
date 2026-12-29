// A video model as /api/models describes one, for the tests.
import type { VideoModel } from "@/domain/looks/catalog";

export const H3: VideoModel = {
  id: "h3",
  label: "MiniMax H3",
  unet: "h3.safetensors",
  models: [
    { file: "h3.safetensors", verified: true, turbo: false },
    { file: "remix_h3_turbo.safetensors", verified: false, turbo: true },
  ],
  loras: ["walk_h3.safetensors"],
  samplers: ["res_multistep", "euler"],
  schedulers: ["simple", "beta"],
  max_steps: 30,
  seconds: [5, 8, 10],
  first_frame: "The first frame is <Picture 1>.",
  qualities: [
    { id: "fast", label: "Fast", steps: 8, turbo: true },
    { id: "best", label: "Best", steps: 20, turbo: false },
  ],
};
