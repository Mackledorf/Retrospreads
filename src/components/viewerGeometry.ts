import { CSS_PIXELS_PER_INCH, DEFAULT_IMAGE_DPI } from '../data/items.ts'
import type { ScanRegion } from '../data/items.ts'

type OpeningView = {
  source: { width: number; height: number }
  region: ScanRegion
  viewport: { width: number; height: number }
  pixelsPerInch: number | null
  screenPixelsPerInch?: number
  isItemViewer: boolean
}

type Point = { x: number; y: number }

export const RESET_VIEWER_ZOOM_EVENT = 'retrospreads:toggle-viewer-zoom'

export function toggleViewerZoom(): void {
  window.dispatchEvent(new Event(RESET_VIEWER_ZOOM_EVENT))
}

export function clampToSource(point: Point, source: { width: number; height: number }): Point {
  return {
    x: Math.max(0, Math.min(source.width, point.x)),
    y: Math.max(0, Math.min(source.height, point.y)),
  }
}

export function zoomCenter(center: Point, focalPoint: Point, zoomRatio: number, source: { width: number; height: number }): Point {
  return clampToSource({
    x: focalPoint.x + (center.x - focalPoint.x) / zoomRatio,
    y: focalPoint.y + (center.y - focalPoint.y) / zoomRatio,
  }, source)
}

export function gridLinePositions(origin: number, spacing: number, extent: number, density: number): number[] {
  const first = Math.ceil(-origin / spacing)
  const last = Math.floor((extent - origin) / spacing)
  const positions: number[] = []
  for (let index = first; index <= last; index++) {
    positions.push(Math.round((origin + index * spacing) * density) / density)
  }
  return positions
}

export function regionCorners(region: ScanRegion): Point[] {
  const radians = (region.angle ?? 0) * Math.PI / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const { x, y, width, height } = region
  return [
    { x, y },
    { x: x + width * cos, y: y + width * sin },
    { x: x + width * cos - height * sin, y: y + width * sin + height * cos },
    { x: x - height * sin, y: y + height * cos },
  ]
}

export function regionContains(region: ScanRegion, point: Point, tolerance = 0): boolean {
  const radians = (region.angle ?? 0) * Math.PI / 180
  const dx = point.x - region.x
  const dy = point.y - region.y
  const x = dx * Math.cos(radians) + dy * Math.sin(radians)
  const y = -dx * Math.sin(radians) + dy * Math.cos(radians)
  return x >= -tolerance && x <= region.width + tolerance &&
    y >= -tolerance && y <= region.height + tolerance
}

function enclosesRegion(outer: ScanRegion, inner: ScanRegion): boolean {
  if (outer.width * outer.height <= inner.width * inner.height) return false
  const tolerance = Math.max(outer.width, outer.height, 1) * 1e-10
  return regionCorners(inner).every((corner) => regionContains(outer, corner, tolerance))
}

export function regionsAtPoint<T extends { id: string; region: ScanRegion | null }>(
  regions: T[],
  point: Point,
): T[] {
  const matches = regions.filter((entry) => entry.region && regionContains(entry.region, point))
  const ordered: T[] = []
  const visited = new Set<T>()
  const add = (entry: T) => {
    if (visited.has(entry)) return
    visited.add(entry)
    if (entry.region) {
      for (const other of matches) {
        if (other.region && enclosesRegion(entry.region, other.region)) add(other)
      }
    }
    ordered.push(entry)
  }
  matches.forEach(add)
  return ordered
}

export function hoveredRegionId(
  regions: { id: string; region: ScanRegion | null }[],
  activeId: string | null,
  point: Point,
): string | null {
  const matches = regionsAtPoint(regions, point)
  const active = matches.find((entry) => entry.id === activeId)?.region
  return matches.find((entry) => entry.id !== activeId &&
    !(active && entry.region && enclosesRegion(entry.region, active)),
  )?.id ?? null
}

export function regionFromEdge(first: Point, second: Point, third: Point): ScanRegion | null {
  let dx = second.x - first.x
  let dy = second.y - first.y
  const length = Math.hypot(dx, dy)
  if (length < 1) return null
  const horizontal = Math.abs(dx) >= Math.abs(dy)
  if ((horizontal && dx < 0) || (!horizontal && dy < 0)) {
    ;[first, second] = [second, first]
    dx = -dx
    dy = -dy
  }
  const ux = horizontal ? dx / length : dy / length
  const uy = horizontal ? dy / length : -dx / length
  const vx = -uy
  const vy = ux
  const depth = horizontal
    ? (third.x - first.x) * vx + (third.y - first.y) * vy
    : (third.x - first.x) * ux + (third.y - first.y) * uy
  if (Math.abs(depth) < 1) return null
  return {
    x: first.x + Math.min(depth, 0) * (horizontal ? vx : ux),
    y: first.y + Math.min(depth, 0) * (horizontal ? vy : uy),
    width: horizontal ? length : Math.abs(depth),
    height: horizontal ? Math.abs(depth) : length,
    angle: Math.atan2(uy, ux) * 180 / Math.PI,
  }
}

export function getOpeningView({ source, region, viewport, pixelsPerInch, screenPixelsPerInch = CSS_PIXELS_PER_INCH, isItemViewer }: OpeningView) {
  const trueSize = screenPixelsPerInch / (pixelsPerInch ?? DEFAULT_IMAGE_DPI)
  let imageZoom: number
  if (pixelsPerInch !== null && isItemViewer) {
    const fit = Math.min(viewport.width / region.width, Math.max(1, viewport.height) / region.height)
    imageZoom = Math.min(fit, trueSize * 3)
  } else {
    imageZoom = Math.min(viewport.width / source.width, Math.max(1, viewport.height) / source.height, trueSize)
  }

  return {
    imageZoom,
    panAtMinimum: isItemViewer && region.width * imageZoom > viewport.width,
  }
}
