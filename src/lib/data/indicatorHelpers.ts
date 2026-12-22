// Helper deteksi ringan indikator Pine & Volume agar startup path tidak menyeret 113 KB indicatorPresets.ts

/**
 * Memeriksa apakah deklarasi indicator()/strategy() pada kode Pine Script menargetkan overlay=true,
 * tanpa terkecoh oleh komentar atau parameter `force_overlay=true`.
 */
export function isPineOverlayDeclaration(source?: string | null): boolean {
  if (!source || typeof source !== 'string') return false;
  const stripped = source
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  return /(?:^|[^a-zA-Z0-9_])overlay\s*=\s*true\b/.test(stripped);
}

/**
 * Memeriksa apakah judul indikator merepresentasikan indikator Volume resmi
 */
export function isVolumeIndicator(title?: string): boolean {
  if (!title) return false;
  const t = title.trim().toLowerCase();
  return t === 'volume' || t === 'volume (with 20 sma)' || t === 'vol';
}
