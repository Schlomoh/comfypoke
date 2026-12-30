// A picture with a frame over it, to choose a part of it: one finger moves the frame, two size it, as do its corners and the
// wheel. Its own layer (frame/face-crop.tsx) holds it, with none of the viewer's swipes, which would take the same fingers.
import { useEffect, useRef, useState, type PointerEvent } from "react";

import { moved, resized, type Frame } from "@/domain/library/frame";
import { cn } from "@/ui/cn";

type Point = { x: number; y: number };
type Size = { width: number; height: number };
const CORNERS = [
  { x: 0, y: 0, cursor: "cursor-nwse-resize" },
  { x: 1, y: 0, cursor: "cursor-nesw-resize" },
  { x: 0, y: 1, cursor: "cursor-nesw-resize" },
  { x: 1, y: 1, cursor: "cursor-nwse-resize" },
] as const;
const EDGE = 28; // clear of the screen's edges, where iOS takes a swipe for Back

const between = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** `size`: the room the frame moves in, which is the picture, or with `place` larger than it: where the picture is in there. */
type Props = {
  src: string;
  size: Size;
  place?: Size & Point;
  frame: Frame;
  other?: Frame; // drawn only, to see the two together
  onFrame: (f: Frame) => void;
};

export function FrameView({ src, size, place, frame, other, onFrame }: Props) {
  const picture = place ?? { ...size, x: 0, y: 0 };
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const fingers = useRef(new Map<number, Point>());
  // where the fingers and the frame were when their number last changed; `corner`: the one held
  const from = useRef<{ frame: Frame; at: Point[]; corner: Point | null } | null>(null);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setRoom({ w: e.contentRect.width, h: e.contentRect.height }));
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const scale = Math.max(0, Math.min((room.w - 2 * EDGE) / size.width, (room.h - 2 * EDGE) / size.height));

  const restart = (corner: Point | null) => {
    const at = [...fingers.current.values()];
    from.current = at.length ? { frame, at, corner } : null;
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (fingers.current.size === 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const corner = CORNERS.find(
      (_, i) => e.target instanceof HTMLElement && e.target.dataset.corner === `${i}`,
    );
    restart(fingers.current.size === 1 && corner ? corner : null);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!fingers.current.has(e.pointerId) || !from.current || !scale) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const { frame: was, at, corner } = from.current;
    const now = [...fingers.current.values()];
    if (now.length === 2) {
      const [dx, dy] = (["x", "y"] as const).map(
        (k) => (now[0][k] + now[1][k] - at[0][k] - at[1][k]) / 2 / scale,
      );
      const by = between(now[0], now[1]) / Math.max(1, between(at[0], at[1]));
      return onFrame(moved(resized(was, by, { x: 0.5, y: 0.5 }, size), dx, dy, size));
    }
    const [dx, dy] = [(now[0].x - at[0].x) / scale, (now[0].y - at[0].y) / scale];
    if (!corner) return onFrame(moved(was, dx, dy, size));
    // how far the corner went away from the one across from it, by the longer way
    const grow = Math.max((corner.x ? dx : -dx) / was.w, (corner.y ? dy : -dy) / was.h);
    const shrink = Math.min((corner.x ? dx : -dx) / was.w, (corner.y ? dy : -dy) / was.h);
    onFrame(resized(was, 1 + (grow > 0 ? grow : shrink), { x: 1 - corner.x, y: 1 - corner.y }, size));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (fingers.current.delete(e.pointerId)) restart(null);
  };

  const px = (v: number) => `${v * scale}px`;
  return (
    <div
      ref={box}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onWheel={(e) => onFrame(resized(frame, Math.exp(e.deltaY / 500), { x: 0.5, y: 0.5 }, size))}
      className="grid min-h-0 flex-1 cursor-move touch-none place-items-center overflow-hidden select-none"
    >
      {/* one box places both layers: Safari does not center an absolute child of a grid */}
      <div className="relative" style={{ width: px(size.width), height: px(size.height) }}>
        <div className="absolute inset-0 overflow-hidden bg-raised">
          <img
            src={src}
            alt=""
            draggable={false}
            className="pointer-events-none absolute max-w-none"
            style={{
              left: px(picture.x),
              top: px(picture.y),
              width: px(picture.width),
              height: px(picture.height),
            }}
          />
          <div
            className="absolute border border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.6)]"
            style={{ left: px(frame.x), top: px(frame.y), width: px(frame.w), height: px(frame.h) }}
          />
          {other && (
            <div
              className="absolute border border-dashed border-accent"
              style={{ left: px(other.x), top: px(other.y), width: px(other.w), height: px(other.h) }}
            />
          )}
        </div>
        {/* over the picture's edge, so a corner there can still be held */}
        <div className="pointer-events-none absolute inset-0">
          {CORNERS.map((c, i) => (
            <span
              key={`${c.x}${c.y}`}
              data-corner={i}
              className={cn("pointer-events-auto absolute -m-5.5 grid size-11 place-items-center", c.cursor)}
              style={{ left: px(frame.x + c.x * frame.w), top: px(frame.y + c.y * frame.h) }}
            >
              <span className="pointer-events-none size-3 border border-black/50 bg-white" />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
