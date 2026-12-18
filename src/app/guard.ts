// One exception must not stop the render loop or the event stream: report the first error and the 100th, swallow the rest.
export function guarded(
  name: string,
  fn: () => void,
  report: (name: string, e: unknown) => void = (n, e) => console.error(`[${n}]`, e),
): () => void {
  let failures = 0;
  return () => {
    try {
      fn();
    } catch (e) {
      failures++;
      if (failures === 1 || failures === 100) report(name, e);
    }
  };
}
