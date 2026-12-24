"use client";

/** Rearranging a list by holding a row and dragging it, or with the arrow keys. */
import { useEffect, useRef, useState } from "react";

/** How long a finger rests on a row before it lifts. */
const HOLD_MS = 250;
/** How far it may move meanwhile. */
const SLOP = 6;

/** The value after a row went one place up or down the screen, and how far that is in pixels. */
export type Step<T> = { value: T; far: number } | null;

export function useDragOrder<T, L extends HTMLElement>({
  value,
  onChange,
  step,
  onLift,
}: {
  value: T;
  onChange: (value: T) => void;
  /** Null when the row cannot go further. */
  step: (value: T, id: string, way: "up" | "down") => Step<T>;
  onLift?: () => void;
}) {
  const list = useRef<L>(null);
  const [lifted, setLifted] = useState<{ id: string; dy: number } | null>(null);
  // The drag outlives renders, so it reads what was drawn last.
  const latest = useRef({ value, onChange, step });
  useEffect(() => {
    latest.current = { value, onChange, step };
  });
  const drag = useRef<{ live: boolean; stop: () => void } | null>(null);
  const dragged = useRef(false);

  const press = (id: string, e: React.PointerEvent, movable = true) => {
    drag.current?.stop();
    dragged.current = false;
    if (e.button !== 0 || !movable) return;
    let y = e.clientY;
    const { pointerId } = e;
    const mouse = e.pointerType === "mouse";
    const lift = () => {
      now.live = true;
      dragged.current = true;
      onLift?.();
      setLifted({ id, dy: 0 });
    };
    const move = (m: PointerEvent) => {
      if (m.pointerId !== pointerId) return;
      if (!now.live) {
        if (Math.abs(m.clientY - y) < SLOP) return;
        // A finger that moves at once is scrolling.
        if (!mouse) return now.stop();
        lift();
      }
      const { current } = latest;
      const up = m.clientY < y;
      const next = current.step(current.value, id, up ? "up" : "down");
      if (next && Math.abs(m.clientY - y) > next.far / 2) {
        current.value = next.value;
        current.onChange(next.value);
        y += up ? -next.far : next.far;
      }
      setLifted({ id, dy: m.clientY - y });
    };
    const end = (m: PointerEvent) => m.pointerId === pointerId && now.stop();
    const timer = setTimeout(lift, HOLD_MS);
    const now = {
      live: false,
      stop: () => {
        clearTimeout(timer);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
        drag.current = null;
        setLifted(null);
      },
    };
    drag.current = now;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  useEffect(() => {
    const el = list.current;
    // React listens passively, and a lifted row must keep the page from scrolling.
    const still = (e: TouchEvent) => {
      if (drag.current?.live) e.preventDefault();
    };
    el?.addEventListener("touchmove", still, { passive: false });
    return () => {
      el?.removeEventListener("touchmove", still);
      drag.current?.stop();
    };
  }, []);

  /** What was moved without dragging, which loses its focus as it changes place. */
  const focus = useRef<string[]>([]);
  useEffect(() => {
    // The button of a row at the end is off, so there is a second choice.
    const found = focus.current.map((selector) => list.current?.querySelector<HTMLElement>(selector));
    found.find((el) => el && !el.matches(":disabled"))?.focus();
    focus.current = [];
  }, [value]);
  /** Move a row one place. `refocus` selects what has the focus afterwards, the first that can. */
  const nudge = (id: string, way: "up" | "down", refocus: string[]) => {
    const next = step(value, id, way);
    if (!next) return;
    focus.current = refocus;
    onChange(next.value);
  };
  const keys = (id: string, e: React.KeyboardEvent) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    nudge(id, e.key === "ArrowUp" ? "up" : "down", [`[data-part="${id}"]`]);
  };

  return {
    list,
    /** The row being dragged, and how far it is from its place. */
    lifted,
    press,
    keys,
    nudge,
    /** Keep a held finger from opening a menu. */
    menu: (e: React.MouseEvent) => {
      if (drag.current) e.preventDefault();
    },
    /** Whether the click that just came ended a drag. Asking clears it. */
    wasDragged: () => {
      const was = dragged.current;
      dragged.current = false;
      return was;
    },
  };
}
