export const CSS_PIXELS_PER_INCH = 96
export const DEFAULT_IMAGE_DPI = 300

export type ArchiveItem = {
  id: string
  title: string
  date: string
  description: string
  type?: string
  tags: string[]
  imagePath: string
  thumbnailVariants?: { src: string; width: number }[]
  archiveSourcePath?: string
  tileSource?: string
  tileConfig?: DziTileConfig
  widthInches?: number
  heightInches?: number
  cropWidth?: number
  cropHeight?: number
  tileLevelCount?: number
}

export type DziTileConfig = {
  width: number
  height: number
  tileWidth: number
  tileHeight: number
  tileOverlap: number
  tilesUrl: string
  fileFormat: string
  minLevel: number
  maxLevel: number
}

export function getItemYear(date: string): string {
  return date.match(/\b\d{4}\b/)?.[0] ?? '—'
}

export function formatScanSize(width: number, height: number): string {
  const formatDimension = (inches: number) => (Math.round(inches * 20) / 20).toFixed(2)
  return `${formatDimension(width)} × ${formatDimension(height)} in`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isDziTileConfig(value: unknown): value is DziTileConfig {
  return (
    isRecord(value) &&
    typeof value.width === 'number' &&
    typeof value.height === 'number' &&
    typeof value.tileWidth === 'number' &&
    typeof value.tileHeight === 'number' &&
    typeof value.tileOverlap === 'number' &&
    typeof value.tilesUrl === 'string' &&
    typeof value.fileFormat === 'string' &&
    typeof value.minLevel === 'number' &&
    typeof value.maxLevel === 'number'
  )
}

function isArchiveItem(value: unknown): value is ArchiveItem {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.date === 'string' &&
    typeof value.description === 'string' &&
    (value.type === undefined || typeof value.type === 'string') &&
    Array.isArray(value.tags) &&
    value.tags.every((tag) => typeof tag === 'string') &&
    typeof value.imagePath === 'string' &&
    (value.thumbnailVariants === undefined ||
      (Array.isArray(value.thumbnailVariants) &&
        value.thumbnailVariants.every((variant: unknown) =>
          isRecord(variant) &&
          typeof variant.src === 'string' &&
          typeof variant.width === 'number' &&
          Number.isInteger(variant.width) &&
          variant.width > 0,
        ))) &&
    (value.archiveSourcePath === undefined ||
      typeof value.archiveSourcePath === 'string') &&
    (value.tileSource === undefined || typeof value.tileSource === 'string') &&
    (value.tileConfig === undefined || isDziTileConfig(value.tileConfig)) &&
    (value.widthInches === undefined || typeof value.widthInches === 'number') &&
    (value.heightInches === undefined || typeof value.heightInches === 'number') &&
    (value.cropWidth === undefined || typeof value.cropWidth === 'number') &&
    (value.cropHeight === undefined || typeof value.cropHeight === 'number') &&
    (value.tileLevelCount === undefined ||
      typeof value.tileLevelCount === 'number')
  )
}

export function isArchiveItemList(value: unknown): value is ArchiveItem[] {
  return Array.isArray(value) && value.every(isArchiveItem)
}
