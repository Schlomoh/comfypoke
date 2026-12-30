"""Every studio graph, built with typical inputs: what tests/test_graphs.py checks against ComfyUI's node
definitions, and what tools/object_info_snapshot.py reads the node classes from."""
import base64
import struct
import zlib

from comfy_modal.studio import graphs


def _png(w: int = 8, h: int = 8) -> str:
    raw = b"".join(b"\x00" + b"\x80" * (w * 3) for _ in range(h))
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))  # noqa: E731
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
    return base64.b64encode(png).decode()


# What a file on a volume ends in: models, and the images and videos a loader may list. Neither tests/object_info.json
# (tools/object_info_snapshot.py) nor a test may hold one, since the repo is public and the volume's files are the
# owner's own.
FILES = (".safetensors", ".sft", ".gguf", ".pt", ".pth", ".bin", ".ckpt", ".onnx", ".pkl", ".pickle", ".npz", ".engine",
         ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".webm", ".mov", ".wav", ".mp3", ".flac")

IMG = _png()
LORAS = [("some_lora.safetensors", 0.8)]


def _pass(family: str, unet: str, **more) -> dict:
    return {"family": family, "unet": unet, "text": "a red coat", "negative": "blurry", "steps": 8, "cfg": 1.0, "loras": LORAS, **more}


def samples() -> dict[str, dict]:
    krea = _pass("krea2", "krea2_turbo_bf16.safetensors")
    raw = _pass("krea2", "krea2_raw_bf16.safetensors", cfg=3.5)  # a real negative prompt
    zimage = {"unet": "z_image_turbo_bf16.safetensors", "steps": 8, "cfg": 1.0, "loras": LORAS}
    return {
        "render krea2": graphs.graph("krea2", "krea2_turbo_bf16.safetensors", "a cat", "", 512, 768, 1, 8, 1.0, LORAS),
        "render krea2 cfg": graphs.graph("krea2", "krea2_raw_bf16.safetensors", "a cat", "blurry", 512, 768, 1, 30, 3.5, []),
        "render zimage": graphs.graph("zimage", "z_image_turbo_bf16.safetensors", "a cat", "", 512, 768, 1, 8, 1.0, LORAS),
        "render gguf": graphs.graph("krea2", "krea2_turbo_Q8_0.gguf", "a cat", "", 512, 768, 1, 8, 1.0, []),
        "render finish face": graphs.graph("zimage", "z_image_turbo_bf16.safetensors", "a cat", "", 512, 768, 1, 8, 1.0, [], IMG,
                                           {**krea, "denoise": 0.35}),
        "render face pass": graphs.graph("zimage", "z_image_turbo_bf16.safetensors", "a cat", "", 512, 768, 1, 8, 1.0, LORAS,
                                         face_pass=0.35),
        "render finish face pass": graphs.graph("zimage", "z_image_turbo_bf16.safetensors", "a cat", "", 512, 768, 1, 8, 1.0, [],
                                                finish={**raw, "denoise": 0.35}, face_pass=0.35),
        "render face pass two people": graphs.graph("zimage", "z_image_turbo_bf16.safetensors", "two women", "", 512, 768, 1, 8, 1.0,
                                                    LORAS, face_pass=0.35, face_people=[
                                                        {"text": "Mia.", "side": "left", "loras": LORAS, "face": IMG},
                                                        {"text": "Jen.", "side": "", "loras": [], "face": None}]),
        "render face": graphs.graph("krea2", "krea2_turbo_bf16.safetensors", "a cat", "", 512, 768, 1, 8, 1.0, LORAS, face=IMG),
        "render pictures": graphs.graph("krea2", "krea2_turbo_bf16.safetensors", "a cat", "", 512, 768, 1, 8, 1.0, LORAS, pictures=graphs.Pictures(IMG, IMG)),
        "render person": graphs.graph("krea2", "krea2_turbo_bf16.safetensors", "a cat", "", 512, 768, 1, 8, 1.0, [], IMG, pictures=graphs.Pictures(person=IMG)),
        "render place cfg finish face pass": graphs.graph("krea2", "krea2_raw_bf16.safetensors", "a cat", "blurry", 512, 768, 1, 30, 3.5, [],
                                                          finish={**krea, "denoise": 0.35}, face_pass=0.35, pictures=graphs.Pictures(place=IMG)),
        "render face of two": graphs.graph("krea2", "krea2_turbo_bf16.safetensors", "two women", "", 512, 768, 1, 8, 1.0, [], face=IMG,
                                           face_at={"slot": 1, "people": '["left", "right"]'}),
        "render face among others": graphs.graph("krea2", "krea2_turbo_bf16.safetensors", "a woman and her friends", "", 512, 768, 1, 8, 1.0, [],
                                                 face=IMG, face_at={"side": "left"}),
        "render face pass among others": graphs.graph("zimage", "z_image_turbo_bf16.safetensors", "a woman and her friends", "", 512, 768, 1,
                                                      8, 1.0, [], face_pass=0.35, face_at={"side": "right"}),
        "upscale": graphs.upscale(IMG, 4, 1),
        "upscale retouch": graphs.upscale(IMG, 4, 1, {**raw, "denoise": 0.3}),
        "reframe closer": graphs.reframe(IMG, (512, 640), 1),
        "reframe wider": graphs.reframe(IMG, (1536, 1024), 1, IMG, "a street"),
        "reframe wider small changed": graphs.reframe(IMG, (600, 400), 1, IMG, "a street", {**raw, "denoise": 0.5}),
        "inpaint": graphs.inpaint(IMG, IMG, "a red coat", 1, zimage, None),
        "inpaint finish face": graphs.inpaint(IMG, IMG, "a red coat", 1, zimage, {**krea, "denoise": 0.35}, IMG),
        "faces": graphs.faces(IMG, [{"side": "left", "face": IMG}, {"side": "right", "face": None}]),
        "people dress and faces": graphs.people(IMG, [
            {"box": "1,1,4,4", "text": "Mia.", "loras": LORAS, "outfit": "a red dress", "mask": IMG, "body": IMG, "redraw": True},
            {"box": "5,1,7,4", "text": "Jen.", "loras": [], "outfit": "a coat", "mask": IMG, "body": None, "redraw": True},
            {"box": "2,5,3,7", "text": "Ann.", "loras": [], "outfit": None, "mask": None, "body": None, "redraw": False}],
            1, {"hold": "tight", "dresser": zimage, "finish": {**krea, "denoise": 0.35}}, {**krea, "denoise": 0.35}),
        "people no face over their mask": graphs.people(IMG, [{"box": None, "text": "", "loras": [], "outfit": "a coat",
                                                              "mask": IMG, "body": None, "redraw": False}], 1,
                                                      {"hold": "off", "dresser": zimage, "finish": None}, None),
        "areas": graphs.areas(IMG, [{"box": "1,1,4,4", "part": "shirt, pants"}, {"box": None, "part": "shoes"}]),
        "people faces only": graphs.people(IMG, [{"box": "1,1,4,4", "text": "Mia.", "loras": [], "outfit": None, "mask": None,
                                                  "redraw": True}], 1, None, {**zimage, "family": "zimage", "negative": "", "denoise": 0.3}),
        "mask": graphs.mask(IMG, "shirt"),
        "mask taps": graphs.mask(IMG, points={"positive": [{"x": 10, "y": 20}], "negative": [{"x": 3, "y": 4}]}),
        "mask text and taps": graphs.mask(IMG, "shoe", {"positive": [{"x": 10, "y": 20}]}),
        "body": graphs.body(IMG, "1,1,4,4"),
        "body no face": graphs.body(IMG),
        "enhance": graphs.enhance(IMG, 1080, 1352, True, False),
        "enhance smoother": graphs.enhance(IMG, 768, 960, False, True),
        "enhance both": graphs.enhance(IMG, 1080, 1352, True, True),
        "write": graphs.write("Sort it.", "a woman on a bus"),
        "face": graphs.face(IMG, IMG),
        "animate image": graphs.animate("she waves", 1024, 768, 5, 1, LORAS, IMG),
        "animate first and last": graphs.animate("she waves", 1024, 768, 5, 1, LORAS, IMG, last_b64=IMG),
        "part after": graphs.part("she walks off", 1024, 768, 5, 1, LORAS, before=graphs.Stop(IMG, True)),
        "part after to an image": graphs.part("she sits", 1024, 768, 5, 1, [], before=graphs.Stop(IMG, True), after=graphs.Stop(IMG, False)),
        "part before from an image": graphs.part("she sits", 1024, 768, 5, 1, [], before=graphs.Stop(IMG, False), after=graphs.Stop(IMG, True)),
        "part after reminded": graphs.part("she sits", 1024, 768, 5, 1, [], graphs.Run(graphs.REF), graphs.Stop(IMG, True), graphs.Stop(IMG, False), IMG),
        "part between": graphs.part("she sits", 1024, 768, 5, 1, [], before=graphs.Stop(IMG, True), after=graphs.Stop(IMG, True)),
        "animate references": graphs.animate("<Subject 1> waves", 1024, 768, 5, 1, LORAS, run=graphs.Run(graphs.REF), references=[IMG, IMG]),
        "animate words best": graphs.animate("a cat jumps", 768, 1024, 10, 1, [], run=graphs.Run("mine_h3.gguf", 20, False, "euler", "beta")),
    }
