"""A text written by Krea 2's own text encoder, Qwen3-VL 4B, which is a whole language model: Sort it out asks it which
field each part of an idea belongs to. What it is told and how its answer is read is the app's (domain/recipe/sort.ts)."""
from ..graph import G
from .models import FAMILIES

MAX_TOKENS = 700  # a filled answer of five people is about 400


def write(system: str, text: str) -> dict:
    # a whole chat of our own: TextGenerate's built-in template asks this model to describe an image
    said = [t.replace("<|", "< |") for t in (system, text)]  # no turn of the chat can be opened from inside one
    chat = "<|im_start|>system\n{}<|im_end|>\n<|im_start|>user\n{}<|im_end|>\n<|im_start|>assistant\n".format(*said)
    g = G()
    name, kind = FAMILIES["krea2"]["clip"]
    clip = g.add("CLIPLoader", clip_name=name, type=kind, device="default", stage="writing")
    sampling = {"temperature": 0.2, "top_k": 40, "top_p": 0.9, "min_p": 0.05, "repetition_penalty": 1.05, "seed": 7}
    out = g.add("TextGenerate", {"sampling_mode": "on", **{f"sampling_mode.{k}": v for k, v in sampling.items()}}, clip=clip, prompt=chat,
                max_length=MAX_TOKENS, thinking=False, use_default_template=False, mtp="off", stage="writing")
    g.add("StudioTextOutput", text=out, stage="writing", role="output")
    return g.prompt()
