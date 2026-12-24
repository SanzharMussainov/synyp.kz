export const KNOWN_SYSTEM_FILES: Map<string, string>;
export function scanBytes(
  chunk: Buffer,
  path: string,
  needles: Buffer[],
  findings: Set<string>,
): void;
export function scanLayer(
  decoded: AsyncIterable<Buffer> | Iterable<Buffer>,
  options: {
    needles: Buffer[];
    findings: Set<string>;
    known: Set<string>;
    knownFiles?: Map<string, string>;
  },
): Promise<number>;
