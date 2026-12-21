import { CSS_PIXELS_PER_INCH, DEFAULT_IMAGE_DPI } from '../data/items.ts'
import type { ScanRegion } from '../data/items.ts'

type OpeningView = {
  source: { width: number; height: number }
  region: ScanRegion
  viewport: { width: number; height: number }
  pixelsPerInch: number | null
  isItemViewer: boolean
}

type Point = { x: number; y: number }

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

export function regionContains(region: ScanRegion, point: Point): boolean {
  const radians = (region.angle ?? 0) * Math.PI / 180
  const dx = point.x - region.x
  const dy = point.y - region.y
  const x = dx * Math.cos(radians) + dy * Math.sin(radians)
  const y = -dx * Math.sin(radians) + dy * Math.cos(radians)
  return x >= 0 && x <= region.width && y >= 0 && y <= region.height
}

export function hoveredRegionId(
  regions: { id: string; region: ScanRegion | null }[],
  activeId: string | null,
  point: Point,
): string | null {
  return regions.find((entry) =>
    entry.id !== activeId && entry.region && regionContains(entry.region, point),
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

export function getOpeningView({ source, region, viewport, pixelsPerInch, isItemViewer }: OpeningView) {
  const trueSize = CSS_PIXELS_PER_INCH / (pixelsPerInch ?? DEFAULT_IMAGE_DPI)
  let imageZoom: number
  if (pixelsPerInch !== null && isItemViewer) {
    const fit = Math.min(viewport.width / region.width, Math.max(1, viewport.height) / region.height)
    imageZoom = fit < trueSize
      ? fit
      : trueSize * Math.min(3, Math.floor(fit / trueSize * 2 + 1e-10) / 2)
  } else {
    imageZoom = Math.min(viewport.width / source.width, Math.max(1, viewport.height) / source.height, trueSize)
  }

  return {
    imageZoom,
    panAtMinimum: isItemViewer && region.width * imageZoom > viewport.width,
  }
}
