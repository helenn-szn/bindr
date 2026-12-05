"use client";
import { useEffect, useState } from "react";
import { myRooms } from "@/lib/local";

/** Live Rooms keep the task with the buyer (only its hash is on Tachi). The buyer's own browser can show it. */
export function TaskTitle({ roomId, fallback }: { roomId: string; fallback?: string }) {
  const [task, setTask] = useState<string | null>(null);
  useEffect(() => {
    const hit = myRooms().find((r) => r.roomId === roomId);
    if (hit?.task) setTask(hit.task);
  }, [roomId]);
  if (task) return <>{task.length > 70 ? task.slice(0, 68) + "…" : task}</>;
  if (fallback) return <>{fallback}</>;
  return (
    <span className="muted" title="Only the task's hash is on Tachi; the buyer keeps the task itself.">
      Private task · hash on Tachi
    </span>
  );
}
