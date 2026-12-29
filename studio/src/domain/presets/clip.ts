// What moves in a clip, how the camera follows, and what is heard. A phrase is a sentence of its own, with who or
// what it is about: from an image nobody else says it.
import type { Group } from "@/domain/presets/gender";

export const MOTION: readonly Group[] = [
  {
    name: "Person",
    items: [
      "the person turns slowly to look at the camera",
      "the person looks away, then back at the camera",
      "the person breaks into a smile",
      "the person laughs",
      "the person brushes hair out of the face",
      "the person blinks and breathes calmly",
      "the person walks toward the camera",
      "the person walks past the camera",
      "the person dances slowly",
      "the person takes a sip from a cup",
    ],
  },
  {
    name: "Camera",
    items: [
      "the camera holds still",
      "the camera pushes in slowly",
      "the camera pulls back slowly",
      "the camera circles to the left",
      "the camera follows from behind",
      "handheld camera with a slight sway",
    ],
  },
  {
    name: "Around",
    items: [
      "wind moves the hair and the clothes",
      "rain falls",
      "snow drifts down",
      "leaves blow past",
      "people and cars pass in the background",
      "the light shifts as clouds pass",
    ],
  },
  { name: "Pace", items: ["slow motion", "one continuous shot", "small, natural movements only"] },
];

export const SOUND: readonly Group[] = [
  {
    name: "Place",
    items: [
      "quiet room tone",
      "city traffic in the distance",
      "rain on the pavement",
      "wind in the trees",
      "waves on a beach",
      "the murmur of a cafe",
    ],
  },
  { name: "Person", items: ["footsteps", "soft breathing", "a quiet laugh", "the rustle of clothes"] },
  { name: "Music", items: ["no music", "soft piano far away", "a slow beat from another room"] },
];

/** Who speaks and how, then a colon and the words (domain/recipe/script.ts). */
export const SPEECH: readonly Group[] = [
  {
    name: "Lines",
    items: ["the person, softly: I missed this.", "the person, laughing: You should have seen it!"],
  },
];

/** Instruments, tempo and how loud: H3's guide says to leave moods out. */
export const MUSIC: readonly Group[] = [
  {
    name: "Score",
    items: [
      "sparse piano notes at a slow tempo",
      "sustained low strings that slowly grow louder",
      "a soft acoustic guitar pattern at a moderate tempo",
      "a steady electronic beat with a deep bass",
      "upbeat drums and brass at a fast tempo",
    ],
  },
];
