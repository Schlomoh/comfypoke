// The rows a person, the scene and a clip are written in, and the Together list of who does what with whom.
// Their built-in presets are in presets/.
export const PERSON_ROWS = [
  { id: "who", label: "Who", hint: "age, build, skin" },
  { id: "look", label: "Look", hint: "hair, face" },
  { id: "wear", label: "Wearing", hint: "clothes" },
  { id: "doing", label: "Doing", hint: "pose, expression" },
] as const;
export const SCENE_ROWS = [
  { id: "others", label: "Others", hint: "anybody else there, in a few words" },
  { id: "where", label: "Where", hint: "setting" },
  { id: "shot", label: "Shot", hint: "framing, light" },
  { id: "style", label: "Style", hint: "medium, finish" },
  { id: "extra", label: "Extra", hint: "anything else, verbatim" },
] as const;
/** A clip's own rows, after the picture's. */
export const CLIP_ROWS = [
  { id: "motion", label: "Motion", hint: "what moves, the camera" },
  { id: "speech", label: "Speech", hint: "who: their words" },
  { id: "sound", label: "Sound", hint: "noises, the place" },
  { id: "music", label: "Music", hint: "a score behind it" },
] as const;
export const TOGETHER = { id: "together", label: "Together", hint: "what one does with another" } as const;

export type PersonRow = (typeof PERSON_ROWS)[number]["id"];
export type SceneRow = (typeof SCENE_ROWS)[number]["id"];
export type ClipRow = (typeof CLIP_ROWS)[number]["id"];
/** The rows that describe a picture. */
export type PictureRow = PersonRow | SceneRow;
export type RowId = PictureRow | ClipRow;
/** A row presets are offered in: one of a person's, the scene's or a clip's, or Together. */
export type PresetRow = RowId | typeof TOGETHER.id;
export const ROWS: readonly { id: PictureRow; label: string; hint: string }[] = [
  ...PERSON_ROWS,
  ...SCENE_ROWS,
];
export const PRESET_ROWS: readonly { id: PresetRow; label: string; hint: string }[] = [
  ...ROWS,
  ...CLIP_ROWS,
  TOGETHER,
];
