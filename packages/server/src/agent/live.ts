/** Tells a live listener a tool is starting; listeners must never break a turn. */
export function notifyStart(listener: ((tool: string) => void) | undefined, tool: string): void {
  try {
    listener?.(tool);
  } catch {
    /* ignore */
  }
}
