"use client";

import { useEffect, useState } from "react";

/** A date shown in the viewer's own time zone (the server only knows UTC). */
export function LocalTime({ iso, withDay = true }: { iso: string; withDay?: boolean }) {
  const [text, setText] = useState(() => new Date(iso).toUTCString().slice(0, withDay ? 22 : 0) + " UTC");
  useEffect(() => {
    setText(
      new Date(iso).toLocaleString(undefined, withDay
        ? { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }
        : { hour: "2-digit", minute: "2-digit" }),
    );
  }, [iso, withDay]);
  return <time dateTime={iso}>{text}</time>;
}
