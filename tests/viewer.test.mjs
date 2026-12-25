import assert from 'node:assert/strict'
import test from 'node:test'
import { clampToSource, getOpeningView, gridLinePositions, hoveredRegionId, regionContains, regionCorners, regionFromEdge, regionsAtPoint, zoomCenter } from '../src/components/viewerGeometry.ts'
import { calibrateScreen, CARD_WIDTH_INCHES, parseCalibration } from '../src/data/screenCalibration.ts'

const source = { width: 5800, height: 4604 }
const viewport = { width: 867, height: 594 }

test('screen calibration converts a card measurement and rejects changed screens', () => {
  const screen = { density: 2, width: 1366, height: 768 }
  const calibration = calibrateScreen(128 * CARD_WIDTH_INCHES, screen)
  assert.equal(calibration.pixelsPerInch, 128)
  assert.deepEqual(parseCalibration(calibration, screen), calibration)
  assert.equal(parseCalibration(calibration, { ...screen, density: 1 }), null)
  assert.equal(parseCalibration({ ...calibration, pixelsPerInch: -1 }, screen), null)
  assert.throws(() => calibrateScreen(0, screen))
})

test('opening fit uses calibrated physical size for its 300% cap', () => {
  const region = { x: 0, y: 0, width: 657, height: 663 }
  assert.equal(getOpeningView({ source: region, region, viewport: { width: 1000, height: 1000 }, pixelsPerInch: 400, screenPixelsPerInch: 128, isItemViewer: true }).imageZoom, 3 * 128 / 400)
})

test('pan limits stay at the source edges and corners', () => {
  const size = { width: 100, height: 80 }
  assert.deepEqual(clampToSource({ x: 40, y: 30 }, size), { x: 40, y: 30 })
  assert.deepEqual(clampToSource({ x: -20, y: 100 }, size), { x: 0, y: 80 })
  assert.deepEqual(clampToSource({ x: 120, y: -10 }, size), { x: 100, y: 0 })
})

test('zoom keeps its focal point until the fixed source boundary is reached', () => {
  const size = { width: 100, height: 80 }
  assert.deepEqual(zoomCenter({ x: 50, y: 40 }, { x: 70, y: 20 }, 2, size), { x: 60, y: 30 })
  assert.deepEqual(zoomCenter({ x: 90, y: 10 }, { x: 140, y: -30 }, 2, size), { x: 100, y: 0 })
  assert.deepEqual(zoomCenter({ x: 100, y: 0 }, { x: 140, y: -30 }, 2, size), { x: 100, y: 0 })
  assert.deepEqual(zoomCenter({ x: 100, y: 0 }, { x: 140, y: -30 }, 0.5, size), { x: 60, y: 30 })
})

test('grid lines align individually without accumulated spacing drift', () => {
  const lines = gridLinePositions(0, 48.4, 1000, 1)
  assert.equal(lines[20], 968)
  assert.ok(lines.every((line, index) => Math.abs(line - index * 48.4) <= 0.5))

  const offsetLines = gridLinePositions(-7.3, 48.25, 300, 2)
  assert.ok(offsetLines.every((line, index) => Math.abs(line - (-7.3 + (index + 1) * 48.25)) <= 0.25))
})

test('opening zoom fits the available area, capped at 300%', () => {
  const region = { x: 485, y: 546, width: 1066, height: 1227 }
  const view = getOpeningView({ source, region, viewport, pixelsPerInch: 400, isItemViewer: true })
  assert.equal(view.imageZoom, Math.min(867 / 1066, 594 / 1227))
  assert.equal(view.panAtMinimum, false)

  const narrow = { ...region, width: 500, height: 500 }
  assert.equal(getOpeningView({ source, region: narrow, viewport, pixelsPerInch: 400, isItemViewer: true }).imageZoom, 3 * 96 / 400)
  const exact = { ...region, width: 867 / (2 * 96 / 400), height: 500 }
  assert.equal(getOpeningView({ source, region: exact, viewport, pixelsPerInch: 400, isItemViewer: true }).imageZoom, 2 * 96 / 400)
  const below = { ...exact, width: exact.width + 0.01 }
  assert.equal(getOpeningView({ source, region: below, viewport, pixelsPerInch: 400, isItemViewer: true }).imageZoom, 867 / below.width)
  const fitsAt100 = { ...region, width: 867 / (1.4 * 96 / 400), height: 500 }
  assert.equal(getOpeningView({ source, region: fitsAt100, viewport, pixelsPerInch: 400, isItemViewer: true }).imageZoom, 1.4 * 96 / 400)
  const fitsAt250 = { ...region, width: 867 / (2.6 * 96 / 400), height: 500 }
  assert.equal(getOpeningView({ source, region: fitsAt250, viewport, pixelsPerInch: 400, isItemViewer: true }).imageZoom, 2.6 * 96 / 400)
  const tall = { ...region, height: 4604 }
  assert.equal(getOpeningView({ source, region: tall, viewport, pixelsPerInch: 400, isItemViewer: true }).imageZoom, 594 / 4604)
})

test('wide spreads fit their width; upload previews retain their existing fit', () => {
  const region = { x: 0, y: 500, width: 5800, height: 800 }
  const input = { source, region, viewport, pixelsPerInch: 400 }
  assert.deepEqual(getOpeningView({ ...input, isItemViewer: true }), { imageZoom: 867 / 5800, panAtMinimum: false })
  assert.deepEqual(getOpeningView({ ...input, isItemViewer: false }), { imageZoom: 594 / 4604, panAtMinimum: false })
  assert.equal(getOpeningView({ ...input, pixelsPerInch: null, isItemViewer: true }).imageZoom, 594 / 4604)
})

test('angled regions preserve the edge dimensions and contain their interior', () => {
  const region = regionFromEdge({ x: 10, y: 10 }, { x: 20, y: 20 }, { x: 0, y: 20 })
  assert.ok(region)
  assert.ok(Math.abs(region.width - Math.sqrt(200)) < 1e-10)
  assert.ok(Math.abs(region.height - Math.sqrt(200)) < 1e-10)
  assert.equal(region.angle, 45)
  assert.equal(regionContains(region, { x: 10, y: 20 }), true)
  assert.equal(regionContains(region, { x: 21, y: 20 }), false)
  const corners = regionCorners(region)
  assert.ok(Math.abs(corners[2].x - 10) < 1e-10)
  assert.ok(Math.abs(corners[2].y - 30) < 1e-10)
})

test('vertical first edges and reversed endpoints produce the same region', () => {
  const a = { x: 20, y: 5 }
  const b = { x: 15, y: 25 }
  const third = { x: 35, y: 10 }
  assert.deepEqual(regionFromEdge(a, b, third), regionFromEdge(b, a, third))
  assert.equal(regionFromEdge(a, a, third), null)
  assert.equal(regionFromEdge(a, b, a), null)
})

test('hover highlights only unfocused areas, including the former selection when unfocused', () => {
  const regions = [
    { id: 'active', region: { x: 0, y: 0, width: 20, height: 20 } },
    { id: 'other', region: { x: 10, y: 0, width: 20, height: 20 } },
    { id: 'empty', region: null },
  ]
  assert.equal(hoveredRegionId(regions, 'active', { x: 15, y: 10 }), 'other')
  assert.equal(hoveredRegionId(regions, 'active', { x: 5, y: 10 }), null)
  assert.equal(hoveredRegionId(regions, null, { x: 5, y: 10 }), 'active')
  assert.equal(hoveredRegionId(regions, 'active', { x: 40, y: 10 }), null)
})

test('enclosed spreads take priority for hovering and cycling', () => {
  const regions = [
    { id: 'large', region: { x: 0, y: 0, width: 100, height: 100 } },
    { id: 'medium', region: { x: 10, y: 10, width: 70, height: 70 } },
    { id: 'small', region: { x: 30, y: 30, width: 10, height: 10, angle: 30 } },
  ]
  const point = { x: 31, y: 34 }
  assert.deepEqual(regionsAtPoint(regions, point).map((entry) => entry.id), ['small', 'medium', 'large'])
  assert.equal(hoveredRegionId(regions, 'large', point), 'small')
  assert.equal(hoveredRegionId(regions, null, point), 'small')
  assert.equal(hoveredRegionId(regions, 'small', point), null)
  assert.equal(hoveredRegionId(regions, 'medium', point), 'small')
})

test('partially overlapping or equal-sized spreads retain their existing order', () => {
  const regions = [
    { id: 'first', region: { x: 0, y: 0, width: 20, height: 20 } },
    { id: 'second', region: { x: 10, y: 0, width: 10, height: 30 } },
    { id: 'same', region: { x: 0, y: 0, width: 20, height: 20 } },
  ]
  const point = { x: 15, y: 10 }
  assert.deepEqual(regionsAtPoint(regions, point).map((entry) => entry.id), ['first', 'second', 'same'])
  assert.equal(hoveredRegionId(regions, 'first', point), 'second')
})
