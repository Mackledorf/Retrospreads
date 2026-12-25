import assert from 'node:assert/strict'
import test from 'node:test'
import {
  distributeGalleryItems,
  filterAndSortExplorerItems,
  formatScanSize,
  getGalleryAspectRatio,
  getExplorerSort,
  getItemYear,
  hasExplorerFilter,
  parseArchiveItems,
  setExplorerSort,
  shuffleExplorerItems,
  toggleExplorerFilter,
} from '../src/data/items.ts'
import { GALLERY_COLUMN_COUNTS, readExplorerSettings } from '../src/data/explorerSettings.ts'

const items = [
  { id: '1', topic: 'Alpha', brand: 'Brand, Inc.', date: '1967', type: 'Ad', description: '', imagePath: '' },
  { id: '2', topic: 'Beta', brand: 'Other', date: '1968', type: 'Ad', description: '', imagePath: '' },
  { id: '3', topic: 'Gamma', brand: 'Brand, Inc.', date: '1970', type: 'Poster', description: '', imagePath: '' },
]
const ids = (result) => result.map((item) => item.id)

test('scan sizes round to tenths without changing stored dimensions', () => {
  assert.equal(formatScanSize(1.24, 1.26), '1.2 × 1.3 in')
  assert.equal(formatScanSize(4.25, 0.05), '4.3 × 0.1 in')
  assert.equal(formatScanSize(2, 10), '2.0 × 10.0 in')
  const scan = { ...items[0], widthInches: 4.25, heightInches: 6.75 }
  const filter = { field: 'size', value: '4.3 × 6.8 in' }
  assert.deepEqual(ids(filterAndSortExplorerItems([scan], filter.value, [filter], true)), ['1'])
  assert.equal(scan.widthInches, 4.25)
  assert.equal(scan.heightInches, 6.75)
})

test('gallery assigns each image to the shortest column including gaps', () => {
  const scans = [
    { ...items[0], widthInches: 1, heightInches: 2 },
    { ...items[1], widthInches: 1, heightInches: 0.5 },
    { ...items[2], widthInches: 1, heightInches: 0.5 },
    { ...items[0], id: '4', widthInches: 1, heightInches: 1 },
  ]
  const distribute = (values) => distributeGalleryItems(values, 2, 100, 10, new Map()).map(ids)
  assert.deepEqual(distribute(scans.slice(0, 3)), [['1'], ['2', '3']])
  assert.deepEqual(distribute(scans), [['1'], ['2', '3', '4']])
  assert.deepEqual(
    distributeGalleryItems(scans.slice(0, 3), 4, 100, 10, new Map()).map(ids),
    [['1'], ['2'], ['3'], []],
  )
  const gapScans = [
    { ...items[0], widthInches: 1, heightInches: 2.1 },
    { ...items[1], widthInches: 1, heightInches: 1 },
    { ...items[2], widthInches: 1, heightInches: 1 },
    { ...items[0], id: '4', widthInches: 1, heightInches: 1 },
  ]
  assert.deepEqual(distribute(gapScans), [['1', '4'], ['2', '3']])
})

test('gallery uses available image dimensions and corrects unknown proportions on load', () => {
  const unknown = { ...items[0], imagePath: '/unknown.png' }
  const cropped = { ...items[1], cropWidth: 100, cropHeight: 200 }
  assert.equal(getGalleryAspectRatio(cropped), 2)
  assert.equal(getGalleryAspectRatio({ ...cropped, widthInches: 0, heightInches: 5 }), 2)
  assert.equal(getGalleryAspectRatio(unknown), null)
  const scans = [unknown, cropped, { ...items[2], widthInches: 1, heightInches: 1 }]
  assert.deepEqual(distributeGalleryItems(scans, 2, 100, 10, new Map()).map(ids), [['1', '3'], ['2']])
  assert.deepEqual(distributeGalleryItems(scans, 2, 100, 10, new Map([['/unknown.png', 3]])).map(ids), [['1'], ['2', '3']])
})

test('saved gallery sizes select the corresponding doubled column counts', () => {
  const previousWindow = globalThis.window
  try {
    for (const [saved, expected] of [[1, 2], [2, 4], [3, 6], [4, 8]]) {
      globalThis.window = {
        localStorage: { getItem: () => JSON.stringify({ view: 'gallery', columns: saved, rowSize: 'medium' }) },
      }
      const { settings, error } = readExplorerSettings()
      assert.equal(error, null)
      assert.equal(GALLERY_COLUMN_COUNTS[settings.columns], expected)
    }
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
})

test('sort commands select a column and cycle back to the newest uploads', () => {
  assert.deepEqual(getExplorerSort('(YEAR:ascending)'), { field: 'year', direction: 'ascending' })
  assert.deepEqual(ids(filterAndSortExplorerItems(items, '(year:ascending)', [], true)), ['1', '2', '3'])
  assert.deepEqual(ids(filterAndSortExplorerItems(items, '(year:descending)', [], true)), ['3', '2', '1'])
  assert.deepEqual(ids(filterAndSortExplorerItems(items, '', [], true)), ['3', '2', '1'])
  assert.equal(setExplorerSort('Brand (year:ascending)', { field: 'type', direction: 'descending' }), 'Brand (type:descending)')
  assert.equal(setExplorerSort('Brand (year:descending)', null), 'Brand')
})

test('mobile shuffle preserves scans and supports filtering and explicit sorting', () => {
  const shuffled = shuffleExplorerItems(items, () => 0)
  assert.deepEqual(ids(shuffled), ['2', '3', '1'])
  assert.deepEqual(ids(items), ['1', '2', '3'])
  assert.deepEqual(ids(filterAndSortExplorerItems(shuffled, '"Brand, Inc."', [], false)), ['3', '1'])
  assert.deepEqual(ids(filterAndSortExplorerItems(shuffled, '(year:ascending)', [], false)), ['1', '2', '3'])
  assert.deepEqual(shuffleExplorerItems([], () => 0), [])
})

test('shared source data preserves spread sizes and rejects inconsistent regions', () => {
  const tileConfig = {
    width: 400, height: 400, tileWidth: 400, tileHeight: 400, tileOverlap: 0,
    tilesUrl: '', tileUrls: { '0/0_0': '/low.webp', '1/0_0': '/high.webp' },
    fileFormat: 'webp', minLevel: 0, maxLevel: 1,
  }
  const source = {
    id: 'a'.repeat(32), title: 'Source', year: '1967', widthInches: 1, heightInches: 1,
    region: { x: 50, y: 50, width: 200, height: 200 },
  }
  const spread = { ...items[0], tileConfig, source, arenaChannelId: 123, widthInches: 0.5, heightInches: 0.5 }
  const sibling = { ...spread, id: 'other', source: { ...source, region: { x: 0, y: 0, width: 200, height: 200 } } }
  assert.equal(parseArchiveItems([spread, sibling]).length, 2)
  const withDetails = { ...spread, source: { ...source, brand: 'Publisher', year: '1967', type: 'Magazine' } }
  const withMatchingDetails = { ...sibling, source: { ...sibling.source, brand: 'Publisher', year: '1967', type: 'Magazine' } }
  assert.equal(parseArchiveItems([withDetails, withMatchingDetails]).length, 2)
  assert.throws(() => parseArchiveItems([withDetails, sibling]))
  assert.throws(() => parseArchiveItems([{ ...spread, source: { ...source, year: '19' } }]))
  assert.throws(() => parseArchiveItems([{ ...spread, date: '1968' }]))
  assert.throws(() => parseArchiveItems([{ ...spread, source: { ...source, year: '' } }]))
  assert.equal(parseArchiveItems([{ ...spread, date: '1967-02-01' }]).length, 1)
  assert.equal(parseArchiveItems([{ ...spread, date: '', source: { ...source, year: '' } }]).length, 1)
  assert.equal(parseArchiveItems([{ ...spread, date: '1950s', source: { ...source, year: '1950s' } }]).length, 1)
  assert.throws(() => parseArchiveItems([{ ...spread, date: '1950', source: { ...source, year: '1950s' } }]))
  const angled = { ...source, region: { x: 200, y: 100, width: 200, height: 200, angle: 45 } }
  assert.equal(parseArchiveItems([{ ...spread, source: angled }]).length, 1)
  assert.throws(() => parseArchiveItems([{ ...spread, source: { ...source, region: { ...source.region, angle: 45 } } }]))
  assert.throws(() => parseArchiveItems([{ ...spread, source: { ...source, region: { ...source.region, angle: Infinity } } }]))
  assert.throws(() => parseArchiveItems([{ ...spread, source: { ...source, region: { x: 300, y: 0, width: 200, height: 200 } } }]))
  assert.throws(() => parseArchiveItems([spread, { ...sibling, arenaChannelId: 456 }]))
})

test('decade years display and filter without losing their suffix', () => {
  const decades = [{ ...items[0], date: '1950s' }, items[1]]
  assert.equal(getItemYear('1950s'), '1950s')
  assert.equal(getItemYear('1968-02-01'), '1968')
  assert.deepEqual(ids(filterAndSortExplorerItems(decades, '1950s', [], true)), ['1'])
  assert.deepEqual(ids(filterAndSortExplorerItems(decades, '1968, 1950s', [], true)), ['2', '1'])
  assert.deepEqual(ids(filterAndSortExplorerItems([items[1]], '1968, 1950s', [], true)), ['2'])
})

test('sorting covers scans beyond the first display batch', () => {
  const many = Array.from({ length: 20 }, (_, index) => ({
    ...items[0], id: String(index), topic: `Scan ${20 - index}`,
  }))
  const result = filterAndSortExplorerItems(many, '(topic:ascending)', [], true)
  assert.deepEqual(result.slice(0, 3).map((item) => item.topic), ['Scan 1', 'Scan 2', 'Scan 3'])
})

test('clicked values filter their column and typed alternatives add values from that column', () => {
  const filter = { field: 'year', value: '1967' }
  assert.deepEqual(ids(filterAndSortExplorerItems(items, '1967', [filter], true)), ['1'])
  assert.deepEqual(ids(filterAndSortExplorerItems(items, '1967, 1968', [filter], true)), ['2', '1'])
  assert.deepEqual(ids(filterAndSortExplorerItems(items, '1967, 1968, Other', [filter], true)), ['2'])
  assert.deepEqual(ids(filterAndSortExplorerItems(items, '1967, Poster', [filter], true)), [])
})

test('comma-separated phrases are matched as phrases, with alternatives from the same column', () => {
  const scans = [
    { ...items[0], brand: 'National Geographic', date: '1967' },
    { ...items[1], brand: 'National Geographic', date: '1968' },
    { ...items[2], brand: 'National', type: 'Geographic', date: '1967' },
  ]
  assert.deepEqual(ids(filterAndSortExplorerItems(scans, 'National geographic', [], true)), ['2', '1'])
  assert.deepEqual(ids(filterAndSortExplorerItems(scans, 'National geographic, 1967', [], true)), ['1'])
  assert.deepEqual(ids(filterAndSortExplorerItems(scans, 'National geographic 1967', [], true)), [])
  assert.deepEqual(ids(filterAndSortExplorerItems(scans, 'National, geographic, 1967', [], true)), ['3', '1'])
  assert.deepEqual(ids(filterAndSortExplorerItems(scans, 'National geographic, 1967, 1968', [], true)), ['2', '1'])
  assert.deepEqual(ids(filterAndSortExplorerItems([scans[0]], 'National geographic, 1967, 1968', [], true)), ['1'])
  assert.deepEqual(ids(filterAndSortExplorerItems(items, '"Brand, Inc." (year:ascending)', [], true)), ['1', '3'])
})

test('filters from different columns combine and can be removed independently', () => {
  const year = { field: 'year', value: '1967' }
  const brand = { field: 'brand', value: 'Brand, Inc.' }
  const first = toggleExplorerFilter('(year:ascending)', [], year)
  const second = toggleExplorerFilter(first.query, first.filters, brand)
  assert.equal(second.query, '(year:ascending) 1967, "Brand, Inc."')
  assert.deepEqual(second.filters, [year, brand])
  assert.deepEqual(ids(filterAndSortExplorerItems(items, second.query, second.filters, true)), ['1'])
  const removed = toggleExplorerFilter(second.query, second.filters, year)
  assert.equal(removed.query, '(year:ascending) "Brand, Inc."')
  assert.deepEqual(removed.filters, [brand])
  assert.deepEqual(ids(filterAndSortExplorerItems(items, removed.query, removed.filters, true)), ['1', '3'])
  assert.equal(hasExplorerFilter('Brand, Inc.XX', brand), false)
  assert.equal(toggleExplorerFilter('1967', [], year).query, '1967')
  assert.deepEqual(toggleExplorerFilter('1967, "Brand, Inc."', [year, brand], brand), {
    query: '1967', filters: [year],
  })
  const sharedBrand = { field: 'brand', value: '1967' }
  const shared = toggleExplorerFilter('1967', [year], sharedBrand)
  assert.deepEqual(shared, { query: '1967', filters: [year, sharedBrand] })
  assert.deepEqual(toggleExplorerFilter(shared.query, shared.filters, year), {
    query: '1967', filters: [sharedBrand],
  })
})

test('filter values containing punctuation or parentheses remain selectable', () => {
  const filter = { field: 'brand', value: 'Studio (West)' }
  const item = { ...items[0], brand: filter.value }
  const selected = toggleExplorerFilter('(year:ascending)', [], filter)
  assert.equal(selected.query, '(year:ascending) "Studio (West)"')
  assert.equal(hasExplorerFilter(selected.query, filter), true)
  assert.deepEqual(ids(filterAndSortExplorerItems([item], selected.query, [filter], true)), ['1'])
  assert.deepEqual(toggleExplorerFilter(selected.query, [filter], filter), { query: '(year:ascending)', filters: [] })
  assert.equal(getExplorerSort('"Studio (year:ascending)"'), null)
  assert.equal(toggleExplorerFilter('', [], { field: 'brand', value: 'A "Great", Brand' }).query, '"A ""Great"", Brand"')
  assert.equal(setExplorerSort('"Studio (year:ascending)"', { field: 'type', direction: 'descending' }), '"Studio (year:ascending)" (type:descending)')
})
