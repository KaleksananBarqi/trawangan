/**
 * DrawingSnapshot - Deep module kloning struktural objek gambar teknikal,
 * clipboard, dan undo snapshot tanpa overhead JSON.parse(JSON.stringify(...)).
 *
 * Mendelegasikan traversal rekursif ke `safeClone` agar tetap aman terhadap
 * Proxy Svelte 5 ($state) serta referensi siklik dari objek internal Vela.
 */

import { safeClone } from '../utils/safeClone';

export interface DuplicateDrawingOptions {
  newId: string;
  pixelOffset: number;
  clonedAnchors?: unknown[];
  clonedPoints?: unknown[];
}

/**
 * Mengkloning nilai data biasa (primitif, array, plain object) secara rekursif
 * tanpa serialisasi string perantara.
 */
export function clonePlainData<T>(value: T): T {
  return safeClone(value);
}

/**
 * Mengkloning snapshot penuh objek drawing untuk clipboard atau riwayat undo.
 */
export function cloneDrawingSnapshot<T extends Record<string, unknown>>(source: T): T {
  return clonePlainData(source);
}

/**
 * Membuat salinan objek drawing untuk aksi duplikasi / paste dengan ID baru,
 * offset koordinat piksel, dan reset `metadata.planId` tanpa memutasi sumber.
 */
export function cloneDrawingForDuplicate<T extends Record<string, unknown>>(
  source: T,
  options: DuplicateDrawingOptions
): T {
  const { newId, pixelOffset, clonedAnchors, clonedPoints } = options;

  const sourceMetadata = source.metadata as Record<string, unknown> | undefined;
  const clonedMetadata =
    sourceMetadata && typeof sourceMetadata === 'object'
      ? { ...clonePlainData(sourceMetadata), planId: undefined }
      : undefined;

  const clonedItem: Record<string, unknown> = {
    ...source,
    id: newId,
    anchors: clonedAnchors ?? clonePlainData(source.anchors),
    ...(clonedPoints !== undefined ? { points: clonedPoints } : {}),
    style: source.style ? clonePlainData(source.style) : undefined,
    text: source.text ? clonePlainData(source.text) : undefined,
    metadata: clonedMetadata,
  };

  if (typeof source.x1 === 'number') clonedItem.x1 = source.x1 + pixelOffset;
  if (typeof source.y1 === 'number') clonedItem.y1 = source.y1 + pixelOffset;
  if (typeof source.x2 === 'number') clonedItem.x2 = source.x2 + pixelOffset;
  if (typeof source.y2 === 'number') clonedItem.y2 = source.y2 + pixelOffset;
  if (typeof source.x === 'number') clonedItem.x = source.x + pixelOffset;
  if (typeof source.y === 'number') clonedItem.y = source.y + pixelOffset;

  return clonedItem as T;
}
