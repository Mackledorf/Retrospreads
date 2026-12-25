export const CSS_PIXELS_PER_INCH = 96
export const DEFAULT_IMAGE_DPI = 300

export type ScanRegion = { x: number; y: number; width: number; height: number; angle?: number }
export type ScanGeometry = { inputSize: number[]; sheet: number[]; crop: number[]; rotatedCrop?: number[] }
export type ScanSource = {
  id: string
  title: string
  brand?: string
  year?: string
  type?: string
  widthInches: number
  heightInches: number
  rotation?: number
  geometry?: ScanGeometry
  region: ScanRegion
}

export type ArchiveItem = {
  id: string
  slug?: string
  previousSlugs?: string[]
  topic: string
  date: string
  description: string
  type?: string
  brand: string
  imagePath: string
  thumbnailVariants?: { src: string; width: number }[]
  archiveSourcePath?: string
  tileSource?: string
  tileConfig?: DziTileConfig
  widthInches?: number
  heightInches?: number
  cropWidth?: number
  cropHeight?: number
  sourceRotation?: number
  sourceGeometry?: ScanGeometry
  contentRegion?: ScanRegion
  tileLevelCount?: number
  source?: ScanSource
  arenaChannelId?: number
}

export function shuffleExplorerItems(items: ArchiveItem[], random = Math.random): ArchiveItem[] {
  const shuffled = [...items]
  for (let index = shuffled.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(random() * (index + 1))
    ;[shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]]
  }
  return shuffled
}

export type DziTileConfig = {
  width: number
  height: number
  tileWidth: number
  tileHeight: number
  tileOverlap: number
  tilesUrl: string
  tileUrls?: Record<string, string>
  fileFormat: string
  minLevel: number
  maxLevel: number
}

export function getGalleryAspectRatio(item: ArchiveItem): number | null {
  for (const [width, height] of [
    [item.widthInches, item.heightInches],
    [item.cropWidth, item.cropHeight],
  ]) {
    if (typeof width === 'number' && Number.isFinite(width) && width > 0 &&
        typeof height === 'number' && Number.isFinite(height) && height > 0) {
      return height / width
    }
  }
  return null
}

export function distributeGalleryItems(
  items: ArchiveItem[],
  columns: number,
  columnWidth: number,
  gap: number,
  imageRatios: ReadonlyMap<string, number>,
): ArchiveItem[][] {
  const groups = Array.from({ length: columns }, () => [] as ArchiveItem[])
  const heights = Array<number>(columns).fill(0)
  for (const item of items) {
    const column = heights.indexOf(Math.min(...heights))
    const ratio = getGalleryAspectRatio(item) ?? imageRatios.get(item.imagePath) ?? 1
    groups[column].push(item)
    heights[column] += ratio * columnWidth + gap
  }
  return groups
}

export function getItemPath(item: ArchiveItem): string {
  return `/spreads/${encodeURIComponent(item.slug ?? item.id)}`
}

export function findItemByRoute(items: ArchiveItem[], route: string | undefined): ArchiveItem | undefined {
  if (route === undefined) return undefined
  return items.find((item) => item.slug === route) ??
    items.find((item) => item.id === route) ??
    items.find((item) => item.previousSlugs?.includes(route))
}

export function getItemYear(date: string): string {
  return date.match(/\b\d{4}s?\b/)?.[0] ?? '—'
}

export function isYear(value: string): boolean {
  return /^[0-9]{4}s?$/.test(value)
}

export function formatScanSize(width: number, height: number): string {
  const formatDimension = (inches: number) => (Math.round(inches * 10) / 10).toFixed(1)
  return `${formatDimension(width)} × ${formatDimension(height)} in`
}

export const EXPLORER_FIELDS = ['topic', 'brand', 'year', 'type', 'size'] as const
export type ExplorerField = typeof EXPLORER_FIELDS[number]
export type ExplorerFilter = { field: Exclude<ExplorerField, 'topic'>; value: string }
export type ExplorerSort = { field: ExplorerField; direction: 'ascending' | 'descending' }

export function getExplorerValue(item: ArchiveItem, field: ExplorerField): string {
  switch (field) {
    case 'topic': return item.topic
    case 'brand': return item.brand
    case 'year': return getItemYear(item.date)
    case 'type': return item.type ?? ''
    case 'size': return item.widthInches !== undefined && item.heightInches !== undefined
      ? formatScanSize(item.widthInches, item.heightInches)
      : '—'
  }
}

const SORT_PATTERN = /\(\s*(topic|brand|year|type|size)\s*:\s*(ascending|descending)\s*\)/gi

function maskQuotedText(query: string): string {
  let quoted = false
  let masked = ''
  for (let index = 0; index < query.length; index++) {
    const character = query[index]
    if (character === '"') {
      if (quoted && query[index + 1] === '"') {
        masked += '  '
        index++
        continue
      }
      quoted = !quoted
      masked += ' '
    } else {
      masked += quoted ? ' ' : character
    }
  }
  return masked
}

export function getExplorerSort(query: string): ExplorerSort | null {
  const matches = [...maskQuotedText(query).matchAll(SORT_PATTERN)]
  const last = matches.at(-1)
  if (!last) return null
  const field = EXPLORER_FIELDS.find((entry) => entry === last[1].toLowerCase())
  const direction = last[2].toLowerCase()
  return field && (direction === 'ascending' || direction === 'descending')
    ? { field, direction }
    : null
}

export function setExplorerSort(query: string, sort: ExplorerSort | null): string {
  let withoutSort = query
  const matches = [...maskQuotedText(query).matchAll(SORT_PATTERN)]
  for (const match of matches.reverse()) {
    if (match.index !== undefined) {
      withoutSort = withoutSort.slice(0, match.index) + withoutSort.slice(match.index + match[0].length)
    }
  }
  withoutSort = withoutSort.trim()
  return [withoutSort, sort && `(${sort.field}:${sort.direction})`].filter(Boolean).join(' ')
}

type SearchPhrase = { value: string; start: number; end: number; groups: string[] }

function getSearchPhrases(query: string): SearchPhrase[] {
  const phrases: SearchPhrase[] = []
  let start = 0
  let text = ''
  let quoted = false
  let groups: string[] = []

  function finish(end: number) {
    phrases.push({ value: text.trim(), start, end, groups })
    start = end + 1
    text = ''
    groups = []
  }

  for (let index = 0; index < query.length; index++) {
    const character = query[index]
    if (character === '"') {
      if (quoted && query[index + 1] === '"') {
        text += '"'
        index++
      } else {
        quoted = !quoted
      }
    } else if (!quoted && character === ',') {
      finish(index)
    } else if (!quoted && character === '(') {
      const close = query.indexOf(')', index + 1)
      const end = close === -1 ? query.length : close + 1
      groups.push(query.slice(index, end))
      text += ' '
      index = end - 1
    } else {
      text += character
    }
  }
  finish(query.length)
  return phrases
}

function sameSearchValue(left: string, right: string): boolean {
  return left.toLocaleLowerCase() === right.toLocaleLowerCase()
}

export function hasExplorerFilter(query: string, filter: ExplorerFilter): boolean {
  return getSearchPhrases(query).some((phrase) => sameSearchValue(phrase.value, filter.value))
}

function removeSearchValue(query: string, value: string): string {
  const phrases = getSearchPhrases(query)
  const match = phrases.reverse().find((phrase) => sameSearchValue(phrase.value, value))
  if (!match) return query
  const groups = match.groups.join(' ')
  if (groups) {
    let before = query.slice(0, match.start)
    let after = query.slice(match.end)
    if (before.endsWith(',')) before = before.slice(0, -1)
    else if (after.startsWith(',')) after = after.slice(1)
    return `${before.trimEnd()} ${groups} ${after.trimStart()}`.trim()
  }
  const previous = match.start > 0 ? match.start - 1 : match.start
  const end = match.start === 0 && match.end < query.length ? match.end + 1 : match.end
  return `${query.slice(0, previous)}${query.slice(end)}`.trim()
}

function formatSearchValue(value: string): string {
  return /[,"()]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function toggleExplorerFilter(
  query: string,
  current: ExplorerFilter[],
  next: ExplorerFilter,
): { query: string; filters: ExplorerFilter[] } {
  const previous = current.find((filter) => filter.field === next.field)
  const filters = current.filter((filter) => filter.field !== next.field)
  let remaining = query
  if (previous && !filters.some((filter) => sameSearchValue(filter.value, previous.value))) {
    remaining = removeSearchValue(remaining, previous.value)
  }
  if (previous && sameSearchValue(previous.value, next.value)) {
    return { query: remaining, filters }
  }
  filters.push(next)
  if (!hasExplorerFilter(remaining, next)) {
    const separator = getSearchPhrases(remaining).some((phrase) => phrase.value) ? ', ' : ' '
    remaining = remaining.trim() ? `${remaining.trim()}${separator}${formatSearchValue(next.value)}` : formatSearchValue(next.value)
  }
  return { query: remaining, filters }
}

export function filterAndSortExplorerItems(
  items: ArchiveItem[],
  query: string,
  filters: ExplorerFilter[],
  newestFirst: boolean,
): ArchiveItem[] {
  const phrases = getSearchPhrases(query).map((phrase) => phrase.value).filter(Boolean)
  const activeFilters = filters.filter((filter) => hasExplorerFilter(query, filter))
  const groups = new Map<ExplorerField, Set<string>>()
  const remaining = phrases.filter((phrase) => {
    const matches = activeFilters.filter((filter) => sameSearchValue(filter.value, phrase))
    for (const match of matches) {
      if (!groups.has(match.field)) groups.set(match.field, new Set())
      groups.get(match.field)?.add(phrase.toLocaleLowerCase())
    }
    return matches.length === 0
  })
  const knownValues = new Map<ExplorerField, Set<string>>(
    EXPLORER_FIELDS.map((field) => [field, new Set(items.map((item) => getExplorerValue(item, field).toLocaleLowerCase()))]),
  )
  const candidates = remaining.map((phrase) => {
    const value = phrase.toLocaleLowerCase()
    const matchingFields = EXPLORER_FIELDS.filter((field) => knownValues.get(field)?.has(value))
    if (isYear(value) && !matchingFields.includes('year')) matchingFields.push('year')
    const activeFields = matchingFields.filter((field) => groups.has(field))
    const field = activeFields.length === 1 ? activeFields[0] : matchingFields.length === 1 ? matchingFields[0] : null
    return { value, field }
  })
  for (const candidate of candidates) {
    if (candidate.field && (groups.has(candidate.field) ||
      candidates.filter((entry) => entry.field === candidate.field).length > 1)) {
      if (!groups.has(candidate.field)) groups.set(candidate.field, new Set())
      groups.get(candidate.field)?.add(candidate.value)
    }
  }
  const terms = candidates.filter((candidate) => !candidate.field || !groups.has(candidate.field))
    .map((candidate) => candidate.value)
  const results = items.filter((item) => {
    for (const [field, acceptedValues] of groups) {
      if (!acceptedValues.has(getExplorerValue(item, field).toLocaleLowerCase())) return false
    }
    const values = EXPLORER_FIELDS.map((field) => getExplorerValue(item, field).toLocaleLowerCase())
    return terms.every((term) => values.some((value) => value.includes(term)))
  })
  if (newestFirst) results.reverse()
  const sort = getExplorerSort(query)
  if (sort) {
    results.sort((a, b) => {
      const comparison = getExplorerValue(a, sort.field).localeCompare(
        getExplorerValue(b, sort.field), undefined, { numeric: true, sensitivity: 'base' },
      )
      return sort.direction === 'ascending' ? comparison : -comparison
    })
  }
  return results
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isDziTileConfig(value: unknown): value is DziTileConfig {
  if (!(
    isRecord(value) &&
    typeof value.width === 'number' &&
    typeof value.height === 'number' &&
    typeof value.tileWidth === 'number' &&
    typeof value.tileHeight === 'number' &&
    typeof value.tileOverlap === 'number' &&
    typeof value.tilesUrl === 'string' &&
    (value.tileUrls === undefined ||
      (isRecord(value.tileUrls) &&
        Object.values(value.tileUrls).every((url) => typeof url === 'string' && url.length > 0))) &&
    typeof value.fileFormat === 'string' &&
    typeof value.minLevel === 'number' &&
    typeof value.maxLevel === 'number'
  )) {
    return false
  }
  if (value.tileUrls === undefined) return true
  if (
    !isRecord(value.tileUrls) ||
    ![value.width, value.height, value.tileWidth, value.tileHeight].every(
      (dimension) => Number.isSafeInteger(dimension) && dimension > 0,
    ) ||
    value.minLevel !== 0 ||
    value.maxLevel !== 1
  ) return false

  const tileCount = Object.keys(value.tileUrls).length
  for (const level of [0, 1]) {
    const divisor = level === 0 ? 2 : 1
    const columns = Math.ceil(Math.ceil(value.width / divisor) / value.tileWidth)
    const rows = Math.ceil(Math.ceil(value.height / divisor) / value.tileHeight)
    if (columns * rows > tileCount) return false
    for (let x = 0; x < columns; x++) {
      for (let y = 0; y < rows; y++) {
        const url = value.tileUrls[`${level}/${x}_${y}`]
        if (typeof url !== 'string' || url.length === 0) return false
      }
    }
  }
  return true
}

function isScanGeometry(value: unknown): value is ScanGeometry {
  if (!isRecord(value)) return false
  const integers = (entry: unknown, length: number) =>
    Array.isArray(entry) && entry.length === length && entry.every((part) => Number.isSafeInteger(part) && part >= 0)
  return integers(value.inputSize, 2) && integers(value.sheet, 4) && integers(value.crop, 4) &&
    (value.rotatedCrop === undefined || integers(value.rotatedCrop, 4))
}

function isScanSource(value: unknown, tileConfig: unknown): value is ScanSource {
  return isRecord(value) && isScanRegion(value.region, tileConfig) &&
    typeof value.id === 'string' && /^[0-9a-f]{32}$/.test(value.id) &&
    typeof value.title === 'string' && value.title.trim().length > 0 &&
    (value.brand === undefined || typeof value.brand === 'string') &&
    (value.year === undefined || (typeof value.year === 'string' && (value.year === '' || isYear(value.year)))) &&
    (value.type === undefined || (typeof value.type === 'string' && !value.type.includes(','))) &&
    (value.rotation === undefined || (typeof value.rotation === 'number' && Number.isFinite(value.rotation))) &&
    (value.geometry === undefined || isScanGeometry(value.geometry)) &&
    typeof value.widthInches === 'number' && Number.isFinite(value.widthInches) && value.widthInches > 0 &&
    typeof value.heightInches === 'number' && Number.isFinite(value.heightInches) && value.heightInches > 0
}

function isScanRegion(value: unknown, tileConfig: unknown): value is ScanRegion {
  if (!isRecord(value) || !isDziTileConfig(tileConfig)) return false
  const { x, y, width, height, angle } = value
  if (typeof x !== 'number' || typeof y !== 'number' ||
    typeof width !== 'number' || typeof height !== 'number' ||
    ![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0 ||
    (angle !== undefined && (typeof angle !== 'number' || !Number.isFinite(angle)))) return false
  const radians = (typeof angle === 'number' ? angle : 0) * Math.PI / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const corners = [
    [x, y], [x + width * cos, y + width * sin],
    [x - height * sin, y + height * cos],
    [x + width * cos - height * sin, y + width * sin + height * cos],
  ]
  return corners.every(([cornerX, cornerY]) => cornerX >= -1e-7 && cornerY >= -1e-7 &&
      cornerX <= tileConfig.width + 1e-7 && cornerY <= tileConfig.height + 1e-7)
}

function isArchiveItem(value: unknown): value is ArchiveItem {
  if (!(
    isRecord(value) &&
    typeof value.id === 'string' &&
    (value.slug === undefined || (typeof value.slug === 'string' && value.slug.length > 0)) &&
    (value.previousSlugs === undefined ||
      (Array.isArray(value.previousSlugs) &&
        value.previousSlugs.every((slug: unknown) => typeof slug === 'string' && slug.length > 0))) &&
    typeof value.topic === 'string' &&
    typeof value.date === 'string' &&
    typeof value.description === 'string' &&
    (value.type === undefined || typeof value.type === 'string') &&
    typeof value.brand === 'string' &&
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
    (value.contentRegion === undefined || isScanRegion(value.contentRegion, value.tileConfig)) &&
    (value.source === undefined || isScanSource(value.source, value.tileConfig)) &&
    (value.widthInches === undefined || typeof value.widthInches === 'number') &&
    (value.heightInches === undefined || typeof value.heightInches === 'number') &&
    (value.cropWidth === undefined || typeof value.cropWidth === 'number') &&
    (value.cropHeight === undefined || typeof value.cropHeight === 'number') &&
    (value.sourceRotation === undefined || (typeof value.sourceRotation === 'number' && Number.isFinite(value.sourceRotation))) &&
    (value.sourceGeometry === undefined || isScanGeometry(value.sourceGeometry)) &&
    (value.tileLevelCount === undefined ||
      typeof value.tileLevelCount === 'number')
  )) return false
  if (value.source !== undefined) {
    if (!isScanSource(value.source, value.tileConfig) || !isDziTileConfig(value.tileConfig) ||
      typeof value.arenaChannelId !== 'number' || !Number.isSafeInteger(value.arenaChannelId) || value.arenaChannelId <= 0 ||
      typeof value.widthInches !== 'number' || !Number.isFinite(value.widthInches) ||
      typeof value.heightInches !== 'number' || !Number.isFinite(value.heightInches)) return false
    if (value.source.year ? getItemYear(value.date) !== value.source.year : value.date !== '') return false
    const expectedWidth = value.source.region.width * value.source.widthInches / value.tileConfig.width
    const expectedHeight = value.source.region.height * value.source.heightInches / value.tileConfig.height
    if (Math.abs(value.widthInches - expectedWidth) > 1e-8 || Math.abs(value.heightInches - expectedHeight) > 1e-8) return false
  }
  return true
}

export function isArchiveItemList(value: unknown): value is ArchiveItem[] {
  if (!Array.isArray(value) || !value.every(isArchiveItem)) return false
  const sources = new Map<string, ArchiveItem>()
  for (const item of value) {
    if (!item.source) continue
    const previous = sources.get(item.source.id)
    if (!previous) {
      sources.set(item.source.id, item)
      continue
    }
    const first = previous.tileConfig
    const next = item.tileConfig
    if (!first || !next || !previous.source || previous.arenaChannelId !== item.arenaChannelId ||
      previous.source.title !== item.source.title ||
      (previous.source.brand ?? '') !== (item.source.brand ?? '') ||
      (previous.source.year ?? '') !== (item.source.year ?? '') ||
      (previous.source.type ?? '') !== (item.source.type ?? '') ||
      previous.source.rotation !== item.source.rotation ||
      JSON.stringify(previous.source.geometry) !== JSON.stringify(item.source.geometry) ||
      previous.source.widthInches !== item.source.widthInches ||
      previous.source.heightInches !== item.source.heightInches ||
      first.width !== next.width || first.height !== next.height ||
      first.tileWidth !== next.tileWidth || first.tileHeight !== next.tileHeight ||
      first.tileOverlap !== next.tileOverlap || first.tilesUrl !== next.tilesUrl ||
      first.fileFormat !== next.fileFormat || first.minLevel !== next.minLevel || first.maxLevel !== next.maxLevel ||
      Object.keys(first.tileUrls ?? {}).length !== Object.keys(next.tileUrls ?? {}).length ||
      Object.entries(first.tileUrls ?? {}).some(([key, url]) => next.tileUrls?.[key] !== url)) return false
  }
  return true
}

export function parseArchiveItems(value: unknown): ArchiveItem[] {
  if (!Array.isArray(value)) throw new Error('Archive data is invalid.')
  const items: unknown[] = value.map((entry: unknown) => {
    if (!isRecord(entry)) return entry
    const item = { ...entry }
    if ('title' in item) {
      if ('topic' in item && item.topic !== item.title) {
        throw new Error('A scan has conflicting topic data.')
      }
      item.topic = item.title
      delete item.title
    }
    if ('tags' in item) {
      if (!Array.isArray(item.tags) || !item.tags.every((tag: unknown) => typeof tag === 'string')) {
        throw new Error('A scan has invalid old tags.')
      }
      if (item.tags.length > 1) {
        throw new Error('A scan has multiple old tags; choose one brand in the archive data before continuing.')
      }
      const brand: string = item.tags[0] ?? ''
      if ('brand' in item && item.brand !== brand) {
        throw new Error('A scan has conflicting brand data.')
      }
      item.brand = brand
      delete item.tags
    }
    return item
  })
  if (!isArchiveItemList(items)) throw new Error('Archive data is invalid.')
  return items
}
