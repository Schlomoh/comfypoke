"""The studio's graphs as API prompts: renders (one per model family), upscales, repaints, dressing, and the
looks ahead of an edit (what SAM finds, the fitted body). A family fixes the text encoder, the VAE and the
sampling; the diffusion model file inside it is the user's choice, so any file on the volume can be tried
with any family, and a mismatch fails in ComfyUI's loader.

Krea 2 is workflows 04 and 05 in tools/build_workflows.py, Z-Image is workflow 01. LoRAs chain between the
model loader and the rest. Every graph ends in SaveImageWebsocket: the PNG goes back over the worker's socket
instead of onto the io volume, so a studio render leaves no file behind. The negative prompt is used only when
CFG is above 1; at 1 a distilled model ignores it anyway. Node ids come from graph.G; what the studio watches
is marked with a stage or a role there, never by a number.

The modules: models (families and files), parts (what every graph is built from), renders (a render, upscale,
repaint, mask and face score), reframe (a frame of a picture, also past its edges), people (dressing and the People graphs), write (an idea sorted, its text sent the same way
through StudioTextOutput), enhance (a finished clip sharper or smoother) and video (a clip, or a part made
to go with finished ones, whose MP4 leaves the same way through StudioVideoOutput).
"""
from .enhance import BOTH_UP_TO, enhance, enhanced
from .models import FAMILIES, LOADERS, MODEL_EXTENSIONS, UPSCALE_MEGAPIXELS, VERIFIED, catalog_files, describe, guess, shipped
from .parts import FACE_PASS, FACE_PEOPLE, FINISH, HEADSWAP_FAMILIES, HEADSWAP_LORA, PICTURES_FAMILIES, PICTURES_LORA, Pictures
from .people import DRESS_HOLD, areas, body, faces, people
from .reframe import AREA, CHANGE, FILL, framed, reframe, small
from .renders import face, graph, inpaint, mask, upscale
from .video import FAMILY as VIDEO_FAMILY
from .video import EDGE, FIRST_FRAME, FPS, H3, LENGTHS, LONGEST, MAX_REFERENCES, MAX_STEPS, QUALITY, REF, REF_TURBO, SAMPLERS, SCHEDULERS, Run, Stop, animate, both_frames, canvas, drawn_at, part
from .write import write

__all__ = ["AREA", "BOTH_UP_TO", "CHANGE", "DRESS_HOLD", "EDGE", "FACE_PASS", "FACE_PEOPLE", "FAMILIES", "FILL", "FINISH", "FIRST_FRAME", "FPS", "H3", "HEADSWAP_FAMILIES", "HEADSWAP_LORA", "LENGTHS", "LONGEST",
           "LOADERS", "MAX_REFERENCES", "MAX_STEPS", "MODEL_EXTENSIONS", "PICTURES_FAMILIES", "PICTURES_LORA", "Pictures", "QUALITY", "REF", "REF_TURBO", "Run", "SAMPLERS", "SCHEDULERS", "Stop", "UPSCALE_MEGAPIXELS", "VERIFIED", "VIDEO_FAMILY", "animate", "areas", "body", "both_frames", "canvas", "catalog_files", "describe", "drawn_at", "enhance", "enhanced", "face", "faces", "framed",
           "graph", "guess", "inpaint", "mask", "part", "people", "reframe", "shipped", "small", "upscale", "write"]
