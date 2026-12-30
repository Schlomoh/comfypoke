// A video model as /api/models describes one, for the tests.
import type { VideoModel } from "@/domain/looks/catalog";

export const H3: VideoModel = {
  id: "h3",
  label: "MiniMax H3",
  unet: "h3.safetensors",
  models: [
    { file: "h3.safetensors", verified: true, turbo: false, frames: true, references: false },
    { file: "h3_ref2va.safetensors", verified: true, turbo: false, frames: false, references: true },
    { file: "remix_h3_turbo.safetensors", verified: false, turbo: true, frames: true, references: false },
    { file: "h3_hybrid_turbo.safetensors", verified: false, turbo: true, frames: true, references: true },
  ],
  references: { unet: "h3_ref2va.safetensors", max: 9 },
  loras: ["walk_h3.safetensors"],
  samplers: ["res_multistep", "euler"],
  schedulers: ["simple", "beta"],
  max_steps: 30,
  seconds: [5, 8, 10],
  extend: { lengths: { 5: 5.17, 8: 8, 10: 10.13 }, overlap: 0.92, longest: 30 },
  first_frame: "The first frame is <Picture 1>.",
  both_frames: { 5: "From <Picture 1> to <Picture 2>.", 8: "The same in 8 s.", 10: "The same in 10 s." },
  qualities: [
    { id: "fast", label: "Fast", steps: 8, turbo: true },
    { id: "best", label: "Best", steps: 20, turbo: false },
  ],
};
