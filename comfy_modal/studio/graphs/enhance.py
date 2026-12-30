"""A finished clip made sharper, smoother or both. Its frames are doubled first and sharpened after: the other way round takes
half again as long and as much memory again. The sound is passed through."""
from ..graph import G
from .parts import _save
from .video import FPS

RIFE = "rife_v4.26.safetensors"
SHORT, LONG = 1080, 4096  # LONG: as far as StudioVideoSharpen goes
BOTH_UP_TO = 12  # seconds: doubled and at 1080p, all frames in memory at once, 10 s take 21 GB and 28 s would take 59
CRF = 18  # about 5 MB for 5 s of 1080p at 48 frames a second


def enhanced(width: int, height: int) -> tuple[int, int]:
    """The size a clip is sharpened to: 1080 on the short side, less for a very long one, or its own when that is more."""
    s = max(1.0, min(SHORT / min(width, height), LONG / max(width, height)))
    return tuple(round(v * s / 8) * 8 for v in (width, height))


def enhance(clip_b64: str, width: int, height: int, sharper: bool, smoother: bool) -> dict:
    """`width` and `height` are what it is sharpened to (enhanced)."""
    g = G()
    clip = g.add("StudioVideoBase64", data=clip_b64, stage="loading")
    frames = clip
    if smoother:
        rife = g.add("FrameInterpolationModelLoader", model_name=RIFE, stage="smoothing")
        frames = g.add("FrameInterpolate", interp_model=rife, images=frames, multiplier=2, stage="smoothing")
    if sharper:
        frames = g.add("StudioVideoSharpen", images=frames, width=width, height=height, stage="sharpening")
    _save(g, g.add("ImageFromBatch", image=frames, batch_index=0, length=1))
    g.add("StudioVideoOutput", images=frames, audio=clip.out(1), fps=float(FPS * (2 if smoother else 1)), crf=CRF, stage="saving", role="clip")
    return g.prompt()
