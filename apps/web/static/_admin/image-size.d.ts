export const HEAD_BYTES: number;
export function sizeOf(bytes: Uint8Array): { width: number; height: number } | null;
export function imageSize(file: Blob): Promise<{ width: number; height: number } | null>;
