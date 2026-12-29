"""Which face in a picture belongs to which person of its prompt, for the face pass of a picture with several people.

A person with a face photo takes the face that looks most like it, best matches first, each face once; a match below
MIN_MATCH is no match. The people left over take the faces left over by where they stand, left to right, but only
when there are as many of each: otherwise a face would be redrawn as someone it is not, and it is left as rendered.

No ComfyUI imports, so tests/test_face_assign.py can run it without a GPU.
"""
from collections.abc import Sequence

MIN_MATCH = 0.3  # above buffalo_l's 0.22, where two people part on photo benchmarks
RANK = {"left": 0, "center": 1, "right": 2}


def assign(faces: Sequence[tuple[float, Sequence[float]]], people: Sequence[tuple[str, Sequence[float] | None]]) -> list[int | None]:
    """`faces`: (x of the face's center, its normalized embedding). `people`: (where they stand, "" for anywhere; their
    face photo's normalized embedding, or None). Returns, per person, the index of their face, or None."""
    out: list[int | None] = [None] * len(people)
    taken: set[int] = set()
    pairs = sorted(((sum(a * b for a, b in zip(ref, emb)), p, f) for p, (_, ref) in enumerate(people) if ref is not None
                    for f, (_, emb) in enumerate(faces)), reverse=True)
    for sim, p, f in pairs:
        if sim >= MIN_MATCH and out[p] is None and f not in taken:
            out[p] = f
            taken.add(f)
    rest = sorted((p for p in range(len(people)) if out[p] is None), key=lambda p: (RANK.get(people[p][0], 1), p))
    left = sorted((f for f in range(len(faces)) if f not in taken), key=lambda f: faces[f][0])
    if len(rest) == len(left):
        for p, f in zip(rest, left):
            out[p] = f
    return out


AMONG = 0.5  # of the tallest face near them: a smaller one is somebody in the background
FAR = 0.2  # of the tallest face in the picture: a smaller one is nobody the picture is about


def beside(faces: Sequence[tuple[float, float]], side: str, width: float) -> int | None:
    """The face of the one person a picture is about, among others the request does not name one by one. It is looked for
    where they stand first, so that somebody larger elsewhere does not hide them: of the faces there that are near the
    largest there in size, the one furthest to their `side`, or nearest the middle. With no face there, of all of them.
    `faces`: (x of its center, its height)."""
    if not faces:
        return None
    lo, hi = {"left": (0.0, 0.5), "right": (0.5, 1.0)}.get(side, (1 / 3, 2 / 3))
    seen = [i for i, (_, h) in enumerate(faces) if h >= FAR * max(h for _, h in faces)]
    there = [i for i in seen if lo * width <= faces[i][0] <= hi * width] or seen
    near = [i for i in there if faces[i][1] >= AMONG * max(faces[k][1] for k in there)]
    if side in ("left", "right"):
        return (min if side == "left" else max)(near, key=lambda i: faces[i][0])
    return min(near, key=lambda i: abs(faces[i][0] - width / 2))


# The finder's label image (StudioFaceLabels): every face's box filled with one gray level, LEVEL apart. Level 1 to
# PEOPLE is person 1 to PEOPLE of the request; faces nobody took come after, left to right, up to TOP (a crowd's
# further faces are left out). The phone reads it back (studio/src/domain/people.ts), so one sealed image carries the
# boxes and who they were taken for.
LEVEL = 25
TOP = 255 // LEVEL
PEOPLE = 4  # REFS in __init__.py, graphs.FACE_PEOPLE


def levels(pick: Sequence[int | None], faces: int) -> list[int]:
    """Each face's level, from `assign`'s pick, for faces numbered left to right; 0 for one left out."""
    out = [0] * faces
    for p, f in enumerate(pick):
        if f is not None:
            out[f] = p + 1
    extra = PEOPLE + 1
    for f in range(faces):
        if not out[f] and extra <= TOP:
            out[f], extra = extra, extra + 1
    return out
