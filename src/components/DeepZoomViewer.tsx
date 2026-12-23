import { useEffect, useRef, useState } from 'react'
import OpenSeadragon from 'openseadragon'
import { CSS_PIXELS_PER_INCH, DEFAULT_IMAGE_DPI } from '../data/items'
import type { DziTileConfig, ScanRegion } from '../data/items'
import { clampToSource as clampSourcePoint, getOpeningView, gridLinePositions, hoveredRegionId as findHoveredRegionId, regionContains, regionCorners, regionFromEdge, RESET_VIEWER_ZOOM_EVENT, toggleViewerZoom, zoomCenter } from './viewerGeometry'
import { useScreenCalibration } from './screenCalibrationContext'

export type ViewerRegion = { id: string; title: string; region: ScanRegion | null }
export type RegionEditor = {
  regions: ViewerRegion[]
  activeId: string
  disabled: boolean
  onChange: (id: string, region: ScanRegion) => void
}
export type RegionNavigation = {
  regions: ViewerRegion[]
  activeId: string
  onSelect: (id: string) => void
}

type DeepZoomViewerProps = {
  imagePath: string
  tileSource?: string
  tileConfig?: DziTileConfig
  tileVersion?: number
  widthInches?: number
  heightInches?: number
  sourcePixelsPerInch?: number
  sourceRotation?: number
  contentRegion?: ScanRegion
  title: string
  onMetricsChange?: (zoomPercent: number | null, gridSquareSize: string) => void
  onZoomChange?: (motion: ViewerMotion) => void
  onMeasureChange?: (active: boolean, measurement: ViewerMeasurement) => void
  overlayReadings?: { zoomText: string; gridText: string }
  regionEditor?: RegionEditor
  regionNavigation?: RegionNavigation
  rotationOffset?: number
}

export type ViewerMeasurement = { width: number; height: number } | 'unavailable' | null

export type ViewerMotion = {
  zoomed: boolean
  topInset: number
  bottomInset: number
  footerHeight: number
}

type SafariGestureEvent = Event & {
  scale: number
  clientX: number
  clientY: number
}

type ViewerPerformanceWindow = Window & {
  __retrospreadsViewerPerformance?: () => Record<string, number>
}

const TILE_DETAIL_ZOOM = 1.5
// Pinch and trackpad zoom speed, as a share of the original rate.
const ZOOM_SPEED = 0.8
function DeepZoomViewer({
  imagePath,
  tileSource,
  tileConfig,
  tileVersion,
  widthInches,
  heightInches,
  sourcePixelsPerInch,
  sourceRotation,
  contentRegion,
  title,
  onMetricsChange,
  onZoomChange,
  onMeasureChange,
  overlayReadings,
  regionEditor,
  regionNavigation,
  rotationOffset = 0,
}: DeepZoomViewerProps) {
  const { pixelsPerInch: calibratedPixelsPerInch, openCalibration } = useScreenCalibration()
  const screenPixelsPerInch = calibratedPixelsPerInch ?? CSS_PIXELS_PER_INCH
  const containerRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<OpenSeadragon.Viewer | null>(null)
  const editorRef = useRef(regionEditor)
  const navigationRef = useRef(regionNavigation)
  const refreshRegionsRef = useRef<(() => void) | null>(null)
  const refreshRotationRef = useRef<(() => void) | null>(null)
  const refreshSourceRotationRef = useRef<(() => void) | null>(null)
  const refreshMobileRotationRef = useRef<((rotation: number) => void) | null>(null)
  const mobileRotationRef = useRef(rotationOffset)
  mobileRotationRef.current = rotationOffset
  const sourceRotationRef = useRef(sourceRotation)
  sourceRotationRef.current = sourceRotation
  editorRef.current = regionEditor
  navigationRef.current = regionNavigation
  const [error, setError] = useState<string | null>(null)
  const showOverlayReadings = overlayReadings !== undefined

  useEffect(() => {
    refreshRegionsRef.current?.()
    refreshRotationRef.current?.()
  }, [regionEditor, regionNavigation])

  useEffect(() => {
    refreshSourceRotationRef.current?.()
  }, [sourceRotation])

  useEffect(() => {
    refreshMobileRotationRef.current?.(rotationOffset)
  }, [rotationOffset])

  useEffect(() => {
    const element = containerRef.current
    if (!element) {
      return
    }

    const performanceWindow = window as ViewerPerformanceWindow
    const capturePerformance =
      import.meta.env.DEV &&
      new URLSearchParams(window.location.search).has('viewer-perf')
    const performanceStats = capturePerformance ? {
      elapsedMs: 0,
      viewportChanges: 0,
      scheduledFrames: 0,
      executedFrames: 0,
      gridUpdates: 0,
      regionUpdates: 0,
      readingSamples: 0,
      dimUpdates: 0,
      longestFrameMs: 0,
      totalFrameDelayMs: 0,
      longestFrameWorkMs: 0,
      longestDimMs: 0,
    } : null
    const performanceStartedAt = performance.now()
    const performanceDrawer =
      import.meta.env.DEV
        ? new URLSearchParams(window.location.search).get('viewer-renderer')
        : null
    const safari =
      /^((?!chrome|chromium|crios|fxios|edgios|opios|android|edg).)*safari/i.test(
        navigator.userAgent,
      )
    const preferWebGL =
      performanceDrawer === 'webgl' ||
      (performanceDrawer !== 'canvas' && safari)
    if (performanceStats) {
      performanceWindow.__retrospreadsViewerPerformance = () => ({
        ...performanceStats,
        webGLPreferred: preferWebGL ? 1 : 0,
        elapsedMs: performance.now() - performanceStartedAt,
      })
    }

    setError(null)
    const tilePixelsPerInch =
      tileConfig && widthInches && Number.isFinite(widthInches) && widthInches > 0
        ? tileConfig.width / widthInches
        : tileConfig && heightInches && Number.isFinite(heightInches) && heightInches > 0
          ? tileConfig.height / heightInches
          : null
    const hasTwoTileLevels =
      tileConfig !== undefined && tileConfig.maxLevel - tileConfig.minLevel === 1
    const header = onZoomChange
      ? element.closest('.site-frame')?.querySelector<HTMLElement>('.site-header')
      : null
    const footer = onZoomChange
      ? element.closest('.viewer-page')?.querySelector<HTMLElement>('.viewer-details')
      : null
    const getHeaderHeight = () => header?.getBoundingClientRect().height ?? 0
    let cachedFooterHeight = footer?.getBoundingClientRect().height ?? 0
    const canvasBounds = element.getBoundingClientRect()
    let topInset = getHeaderHeight()
    let bottomInset = footer
      ? Math.max(0, footer.getBoundingClientRect().height - (window.innerHeight - canvasBounds.bottom))
      : 0
    const dziSource = tileConfig ? new OpenSeadragon.DziTileSource(tileConfig) : null
    if (dziSource && tileConfig?.tileUrls) {
      const tileUrls = tileConfig.tileUrls
      dziSource.getTileUrl = (level, x, y) => tileUrls[`${level}/${x}_${y}`]
    } else if (dziSource && tileVersion !== undefined) {
      const getTileUrl = dziSource.getTileUrl.bind(dziSource)
      dziSource.getTileUrl = (level, x, y) => `${getTileUrl(level, x, y)}?version=${tileVersion}`
    }
    const viewer = OpenSeadragon({
      element,
      tileSources:
        dziSource !== null
          ? [dziSource]
          : tileSource ??
            [new OpenSeadragon.ImageTileSource({ url: imagePath })],
      drawer: preferWebGL ? ['webgl', 'canvas'] : 'canvas',
      crossOriginPolicy: 'Anonymous',
      showNavigationControl: false,
      homeFillsViewer: false,
      visibilityRatio: 0,
      constrainDuringPan: false,
      minZoomImageRatio: 0,
      maxZoomPixelRatio: 4,
      preserveImageSizeOnResize: onZoomChange !== undefined,
      viewportMargins: { top: topInset, bottom: bottomInset },
      minPixelRatio:
        hasTwoTileLevels && tilePixelsPerInch
          ? (TILE_DETAIL_ZOOM * screenPixelsPerInch * OpenSeadragon.pixelDensityRatio) /
            tilePixelsPerInch
          : undefined,
      gestureSettingsMouse: {
        dragToPan: true,
        scrollToZoom: false,
        clickToZoom: false,
        dblClickToZoom: false,
      },
      gestureSettingsTouch: {
        dragToPan: true,
        pinchToZoom: true,
        dblClickToZoom: false,
        flickEnabled: false,
      },
    })

    viewerRef.current = viewer
    let gestureScale: number | null = null
    let panBlockedUntil = 0
    let panAtMinimum = false
    let reportedZoom: number | null = null
    let reportedSubdivision: number | null = null
    let barsReady = false
    let mobileRotation = mobileRotationRef.current
    let originalRotation = 0
    let lastMotion = ''
    let resizeHomeFrame: number | null = null
    let panTimer: ReturnType<typeof setTimeout> | null = null
    let navigationTimer: ReturnType<typeof setTimeout> | null = null
    let readingFrame: number | null = null
    let samplingFailed = false
    let measuring = false
    let lastGridPath = ''
    let selectionStart: OpenSeadragon.Point | null = null
    let selection: { start: OpenSeadragon.Point; end: OpenSeadragon.Point } | null = null
    let selectionDragged = false
    let regionStart: OpenSeadragon.Point | null = null
    let regionEdge: [OpenSeadragon.Point, OpenSeadragon.Point] | null = null
    let drawingEdge: OpenSeadragon.Point | null = null
    let regionDraft: ScanRegion | null = null
    let regionDragged = false
    let hoveredRegionId: string | null = null
    let hoverPosition: { x: number; y: number } | null = null
    let navigationFocused = true
    let navigationTransition = false
    let interactionActive = false
    let interactionTimer: ReturnType<typeof setTimeout> | null = null
    let scheduledFrame: number | null = null
    let pendingNavigation: {
      id: string
      position: OpenSeadragon.Point
      center: OpenSeadragon.Point
      zoom: number
      rotation: number
    } | null = null
    const activeRegionId = () => pendingNavigation?.id ?? navigationRef.current?.activeId
    let activeEditorId = editorRef.current?.activeId
    const selectionBox = document.createElement('div')
    selectionBox.className = 'viewer-measurement-box'
    selectionBox.setAttribute('aria-hidden', 'true')
    const regionLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    regionLayer.classList.add('viewer-regions')
    const regionPolygons = new Map<string, SVGPolygonElement>()
    element.appendChild(regionLayer)
    const gridLayers = ['background', 'overlay'].map((layer) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      svg.classList.add('viewer-grid', `viewer-grid--${layer}`)
      svg.setAttribute('aria-hidden', 'true')
      svg.appendChild(path)
      element.appendChild(svg)
      return svg
    })
    const frame = element.closest<HTMLElement>('.site-frame')
    const viewerContainer = element.closest<HTMLElement>('.deep-zoom-viewer')
    const readingArea = footer ?? (showOverlayReadings ? element.closest<HTMLElement>('.viewer-stage') : null)
    const readings = readingArea
      ? Array.from(readingArea.querySelectorAll<HTMLElement>('.viewer-zoom, .viewer-grid-size'))
      : []
    let visibleReadings: HTMLElement[] = []
    const refreshVisibleReadings = () => {
      visibleReadings = readings.filter((reading) => reading.getClientRects().length > 0)
    }
    refreshVisibleReadings()
    const transitioning = new Set<EventTarget>()

    const updateReadingColors = () => {
      readingFrame = null
      if (interactionActive || navigationTransition || visibleReadings.length === 0) {
        return
      }
      const canvas = viewer.canvas.querySelector('canvas')
      const context = canvas?.getContext('2d')
      if (!canvas || !context || !readingArea || samplingFailed) return
      if (performanceStats) performanceStats.readingSamples += 1

      const canvasBounds = canvas.getBoundingClientRect()
      const sampleBottom = footer?.getBoundingClientRect().top ?? canvasBounds.bottom
      const sampleColor = (bounds: DOMRect) => {
        const left = Math.max(bounds.left, canvasBounds.left)
        const right = Math.min(bounds.right, canvasBounds.right)
        const top = Math.max(bounds.top, canvasBounds.top)
        const bottom = Math.min(bounds.bottom, canvasBounds.bottom, sampleBottom)
        if (right <= left || bottom <= top) return null

        const scaleX = canvas.width / canvasBounds.width
        const scaleY = canvas.height / canvasBounds.height
        const x = Math.max(0, Math.floor((left - canvasBounds.left) * scaleX))
        const y = Math.max(0, Math.floor((top - canvasBounds.top) * scaleY))
        const width = Math.min(canvas.width - x, Math.ceil((right - canvasBounds.left) * scaleX) - x)
        const height = Math.min(canvas.height - y, Math.ceil((bottom - canvasBounds.top) * scaleY) - y)
        const pixels = context.getImageData(x, y, width, height).data
        let luminosity = 0
        let opacity = 0
        for (let i = 0; i < pixels.length; i += 4) {
          const alpha = pixels[i + 3] / 255
          luminosity += (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) * alpha
          opacity += alpha
        }
        return opacity === 0 ? null : luminosity / opacity <= 255 / 2
          ? 'var(--color-white)'
          : 'var(--color-black)'
      }

      try {
        for (const reading of visibleReadings) {
          const bounds = reading.getBoundingClientRect()
          const left = Math.max(bounds.left, canvasBounds.left)
          const right = Math.min(bounds.right, canvasBounds.right)
          const top = Math.max(bounds.top, canvasBounds.top)
          const bottom = Math.min(bounds.bottom, canvasBounds.bottom, sampleBottom)
          if (
            right <= left || bottom <= top ||
            !document.elementsFromPoint((left + right) / 2, (top + bottom) / 2).includes(viewer.canvas)
          ) {
            reading.style.removeProperty('color')
            continue
          }

          const color = sampleColor(bounds)
          if (color) reading.style.color = color
          else reading.style.removeProperty('color')
        }
        if (selectionBox.isConnected) {
          const color = sampleColor(selectionBox.getBoundingClientRect())
          if (color) selectionBox.style.borderColor = color
          else selectionBox.style.removeProperty('border-color')
        }
      } catch (error) {
        console.error('Could not sample the scan for viewer overlay colors.', error)
        samplingFailed = true
        readings.forEach((entry) => entry.style.removeProperty('color'))
        selectionBox.style.removeProperty('border-color')
      }
      if (transitioning.size > 0) scheduleReadingColors()
    }

    const scheduleReadingColors = () => {
      if (
        readingFrame === null &&
        visibleReadings.length > 0 &&
        !samplingFailed &&
        !interactionActive &&
        !navigationTransition
      ) {
        readingFrame = requestAnimationFrame(updateReadingColors)
      }
    }

    const handleTransition = (event: TransitionEvent) => {
      const target = event.target
      if (
        !(target instanceof HTMLElement) ||
        (target !== footer && target !== viewerContainer && !readings.includes(target))
      ) return
      if (event.type === 'transitionrun') {
        transitioning.add(target)
      } else {
        transitioning.delete(target)
      }
      scheduleReadingColors()
    }
    frame?.addEventListener('transitionrun', handleTransition)
    frame?.addEventListener('transitionend', handleTransition)
    frame?.addEventListener('transitioncancel', handleTransition)
    if (showOverlayReadings) window.addEventListener('scroll', scheduleReadingColors, true)
    viewer.addHandler('update-viewport', scheduleReadingColors)
    if (!preferWebGL) {
      viewer.addHandler('tile-drawn', scheduleReadingColors)
    }

    const viewerStyles = getComputedStyle(element)
    const regionDimOpacity = Number.parseFloat(
      viewerStyles.getPropertyValue('--viewer-region-dim-opacity'),
    )
    const regionDimColor = viewerStyles.getPropertyValue('--color-black').trim()

    viewer.addHandler('update-viewport', () => {
      const workStartedAt = performanceStats ? performance.now() : 0
      const image = viewer.world.getItemAt(0)
      const navigation = navigationRef.current
      const region = navigation?.regions.find((entry) => entry.id === activeRegionId())?.region
      const canvas = viewer.canvas.querySelector('canvas')
      const context = canvas?.getContext('2d')
      if (!navigationFocused || !image || !region || !canvas || !context || !canvas.clientWidth || !canvas.clientHeight) return

      const corners = regionCorners(region).map((point) => viewer.viewport.pixelFromPoint(
        image.imageToViewportCoordinates(point.x, point.y, true), true,
      ))
      context.save()
      context.setTransform(canvas.width / canvas.clientWidth, 0, 0, canvas.height / canvas.clientHeight, 0, 0)
      context.globalCompositeOperation = 'source-atop'
      context.globalAlpha = regionDimOpacity
      context.fillStyle = regionDimColor
      context.beginPath()
      context.rect(0, 0, canvas.clientWidth, canvas.clientHeight)
      context.moveTo(corners[0].x, corners[0].y)
      corners.slice(1).forEach((corner) => context.lineTo(corner.x, corner.y))
      context.closePath()
      context.fill('evenodd')
      context.restore()
      if (performanceStats) {
        performanceStats.dimUpdates += 1
        performanceStats.longestDimMs = Math.max(
          performanceStats.longestDimMs,
          performance.now() - workStartedAt,
        )
      }
    })

    const beginViewerInteraction = () => {
      interactionActive = true
      if (interactionTimer !== null) clearTimeout(interactionTimer)
      interactionTimer = setTimeout(() => {
        interactionActive = false
        interactionTimer = null
        scheduleFrameWork()
        scheduleReadingColors()
      }, 160)
    }

    const showPanGrid = () => {
      beginViewerInteraction()
      element.classList.add('viewer-canvas--panning')
      if (panTimer !== null) clearTimeout(panTimer)
      panTimer = setTimeout(() => {
        element.classList.remove('viewer-canvas--panning')
        panTimer = null
      }, 160)
    }

    const stopMeasuring = () => {
      if (!measuring) return
      measuring = false
      selectionStart = null
      selection = null
      selectionBox.remove()
      element.classList.remove('viewer-canvas--measuring')
      onMeasureChange?.(false, null)
    }

    const updateSelection = () => {
      const image = viewer.world.getItemAt(0)
      if (!image || !selection) return
      const start = viewer.viewport.pixelFromPoint(
        image.imageToViewportCoordinates(selection.start, true),
        true,
      )
      const end = viewer.viewport.pixelFromPoint(
        image.imageToViewportCoordinates(selection.end, true),
        true,
      )
      selectionBox.style.left = `${Math.min(start.x, end.x)}px`
      selectionBox.style.top = `${Math.min(start.y, end.y)}px`
      selectionBox.style.width = `${Math.abs(end.x - start.x)}px`
      selectionBox.style.height = `${Math.abs(end.y - start.y)}px`
      scheduleReadingColors()
    }

    const updateRegions = () => {
      const image = viewer.world.getItemAt(0)
      const editor = editorRef.current
      const navigation = navigationRef.current
      if (editor?.activeId !== activeEditorId) {
        activeEditorId = editor?.activeId
        drawingEdge = null
        regionEdge = null
        regionDraft = null
        regionStart = null
      }
      if (!image || (!editor && !navigation)) {
        if (regionLayer.childElementCount > 0) regionLayer.replaceChildren()
        regionPolygons.clear()
        if (performanceStats) performanceStats.regionUpdates += 1
        return
      }
      const pixel = (x: number, y: number) => viewer.viewport.pixelFromPoint(
        image.imageToViewportCoordinates(x, y, true), true,
      )
      const polygon = (region: ScanRegion) => regionCorners(region).map((point) => pixel(point.x, point.y))
      const current = editor ?? navigation
      if (!current) return
      if (navigation && hoverPosition && !measuring) {
        const bounds = viewer.canvas.getBoundingClientRect()
        const point = image.viewportToImageCoordinates(viewer.viewport.pointFromPixel(
          new OpenSeadragon.Point(hoverPosition.x - bounds.left, hoverPosition.y - bounds.top), true,
        ), true)
        hoveredRegionId = findHoveredRegionId(
          navigation.regions, navigationFocused ? activeRegionId() ?? navigation.activeId : null, point,
        )
      }
      regionLayer.classList.toggle('viewer-regions--navigation', !!navigation && !editor)
      regionLayer.classList.toggle('viewer-regions--unfocused', !!navigation && !navigationFocused)
      const regions = current.regions
      const existing = new Map(regionPolygons)
      for (const entry of regions) {
        const region = editor && entry.id === editor.activeId && regionDraft ? regionDraft : entry.region
        let rect = existing.get(entry.id)
        if (!region) {
          rect?.remove()
          regionPolygons.delete(entry.id)
          continue
        }
        if (!rect) {
          rect = document.createElementNS('http://www.w3.org/2000/svg', 'polygon')
          rect.dataset.regionId = entry.id
          regionPolygons.set(entry.id, rect)
          regionLayer.appendChild(rect)
        }
        existing.delete(entry.id)
        rect.setAttribute('points', polygon(region).map((point) => `${point.x},${point.y}`).join(' '))
        const activeId = editor?.activeId ?? activeRegionId()
        rect.setAttribute('class', `viewer-regions__box${entry.id === activeId ? ' viewer-regions__box--active' : ''}${navigation && !measuring && entry.id === hoveredRegionId ? ' viewer-regions__box--hovered' : ''}`)
        if (navigation) {
          if (!rect.hasAttribute('tabindex')) {
            rect.setAttribute('tabindex', '0')
            rect.setAttribute('role', 'link')
            rect.setAttribute('aria-label', entry.title)
            rect.onkeydown = (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                if (navigationTimer !== null) clearTimeout(navigationTimer)
                navigationTimer = null
                pendingNavigation = null
                navigationFocused = true
                syncNavigationRotation(false, entry.id === navigationRef.current?.activeId)
                updateRegions()
                viewer.forceRedraw()
                if (entry.id !== navigationRef.current?.activeId) navigationRef.current?.onSelect(entry.id)
              }
            }
          }
        }
      }
      existing.forEach((rect, id) => {
        rect.remove()
        regionPolygons.delete(id)
      })
      let edge = regionLayer.querySelector<SVGLineElement>('.viewer-regions__edge')
      if (editor && regionEdge) {
        if (!edge) {
          edge = document.createElementNS('http://www.w3.org/2000/svg', 'line')
          edge.classList.add('viewer-regions__edge')
          regionLayer.appendChild(edge)
        }
        const start = pixel(regionEdge[0].x, regionEdge[0].y)
        const end = pixel(regionEdge[1].x, regionEdge[1].y)
        edge.setAttribute('x1', String(start.x))
        edge.setAttribute('y1', String(start.y))
        edge.setAttribute('x2', String(end.x))
        edge.setAttribute('y2', String(end.y))
      } else {
        edge?.remove()
      }
      let anchor = regionLayer.querySelector<SVGCircleElement>('.viewer-regions__anchor')
      if (editor && drawingEdge) {
        if (!anchor) {
          anchor = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
          anchor.classList.add('viewer-regions__anchor')
          anchor.setAttribute('r', '3')
          regionLayer.appendChild(anchor)
        }
        const point = pixel(drawingEdge.x, drawingEdge.y)
        anchor.setAttribute('cx', String(point.x))
        anchor.setAttribute('cy', String(point.y))
      } else {
        anchor?.remove()
      }
      if (performanceStats) performanceStats.regionUpdates += 1
      scheduleReadingColors()
    }
    refreshRegionsRef.current = () => {
      updateRegions()
      viewer.forceRedraw()
    }

    const scheduleFrameWork = () => {
      if (scheduledFrame !== null) return
      if (performanceStats) performanceStats.scheduledFrames += 1
      const scheduledAt = performance.now()
      scheduledFrame = requestAnimationFrame(() => {
        scheduledFrame = null
        const now = performance.now()
        if (performanceStats) {
          performanceStats.longestFrameMs = Math.max(
            performanceStats.longestFrameMs,
            now - scheduledAt,
          )
          performanceStats.totalFrameDelayMs += now - scheduledAt
        }
        const workStartedAt = performance.now()
        updateBars()
        updateGrid()
        updateSelection()
        updateRegions()
        if (performanceStats) {
          performanceStats.executedFrames += 1
          performanceStats.longestFrameWorkMs = Math.max(
            performanceStats.longestFrameWorkMs,
            performance.now() - workStartedAt,
          )
        }
      })
    }

    const updateBars = () => {
      const image = viewer.world.getItemAt(0)
      if (!onZoomChange || !barsReady || !image || resizeHomeFrame !== null) return
      const zoom = viewer.viewport.getZoom(true)
      const minimumZoom = viewer.viewport.getMinZoom()
      // Switching spreads keeps the bars in place; the animation must not read as a user zoom.
      const switching = navigationTransition || pendingNavigation !== null
      const zoomed = !switching && zoom > getOpeningZoom(image) * (1 + Number.EPSILON * 8)
      if (zoom <= minimumZoom * (1 + Number.EPSILON * 8)) stopMeasuring()
      const motion: ViewerMotion = {
        zoomed,
        topInset,
        bottomInset,
        footerHeight: cachedFooterHeight,
      }
      const key = JSON.stringify(motion)
      if (key !== lastMotion) {
        lastMotion = key
        onZoomChange(motion)
      }
    }

    const zoomAt = (factor: number, clientX: number, clientY: number) => {
      const currentZoom = viewer.viewport.getZoom(true)
      const maximumZoom = viewer.viewport.getMaxZoom()
      const targetZoom = Math.max(
        viewer.viewport.getMinZoom(),
        Math.min(currentZoom * factor, maximumZoom),
      )
      if (factor > 1 && targetZoom === maximumZoom) {
        panBlockedUntil = performance.now() + 250
      } else if (factor < 1) {
        panBlockedUntil = 0
      }
      if (targetZoom === currentZoom) {
        return
      }
      beginViewerInteraction()

      const image = viewer.world.getItemAt(0)
      if (!image) return
      const bounds = viewer.canvas.getBoundingClientRect()
      const position = new OpenSeadragon.Point(
        clientX - bounds.left,
        clientY - bounds.top,
      )
      const referencePoint = viewer.viewport.pointFromPixel(position, true)
      const center = image.viewportToImageCoordinates(screenCenter(), true)
      const focalPoint = image.viewportToImageCoordinates(referencePoint, true)
      const size = image.getContentSize()
      const target = zoomCenter(center, focalPoint, targetZoom / currentZoom, {
        width: size.x,
        height: size.y,
      })
      viewer.viewport.zoomTo(targetZoom, undefined, true)
      if (targetZoom > viewer.viewport.getMinZoom()) {
        panScreenCenterTo(image.imageToViewportCoordinates(target.x, target.y, true))
      }
    }

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()

      if (viewer.world.getItemCount() === 0 || gestureScale !== null) {
        return
      }

      const deltaMode = event.deltaMode
      const deltaX = event.deltaX
      const deltaY = event.deltaY
      if (event.ctrlKey) {
        zoomAt(Math.exp(-deltaY * 0.01 * ZOOM_SPEED), event.clientX, event.clientY)
        return
      }

      const atMinimum = viewer.viewport.getZoom() <= viewer.viewport.getMinZoom()
      if (performance.now() < panBlockedUntil || (atMinimum && !panAtMinimum)) {
        return
      }

      const horizontalScale =
        deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? viewer.canvas.clientWidth
            : 1
      const verticalScale =
        deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? viewer.canvas.clientHeight
            : 1
      const delta = new OpenSeadragon.Point(
        deltaX * horizontalScale,
        atMinimum ? 0 : deltaY * verticalScale,
      )
      if (delta.x !== 0 || delta.y !== 0) showPanGrid()
      panWithinSource(viewer.viewport.deltaPointsFromPixels(delta, true))
    }

    const handleGestureStart = (event: Event) => {
      event.preventDefault()
      gestureScale = 1
    }

    const handleGestureChange = (event: Event) => {
      event.preventDefault()
      const gesture = event as SafariGestureEvent
      if (gestureScale === null || viewer.world.getItemCount() === 0) {
        return
      }

      zoomAt(Math.pow(gesture.scale / gestureScale, ZOOM_SPEED), gesture.clientX, gesture.clientY)
      gestureScale = gesture.scale
    }

    const handleGestureEnd = (event: Event) => {
      event.preventDefault()
      if (viewer.viewport.getZoom(true) >= viewer.viewport.getMaxZoom()) {
        panBlockedUntil = performance.now() + 250
      }
      gestureScale = null
    }

    viewer.canvas.addEventListener('wheel', handleWheel, { passive: false })
    const usesTouchPointers =
      window.matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0
    if (!usesTouchPointers && 'ongesturestart' in window) {
      viewer.canvas.addEventListener('gesturestart', handleGestureStart, { passive: false })
      viewer.canvas.addEventListener('gesturechange', handleGestureChange, { passive: false })
      viewer.canvas.addEventListener('gestureend', handleGestureEnd, { passive: false })
    }
    const handleZoomReset = () => {
      if (calibratedPixelsPerInch === null) return
      const image = viewer.world.getItemAt(0)
      if (!image) return
      const pixelsPerInch = getPixelsPerInch(image)
      if (pixelsPerInch === null) return
      panBlockedUntil = 0
      const trueSizeZoom = image.imageToViewportZoom(screenPixelsPerInch / pixelsPerInch)
      const atTrueSize = Math.abs(viewer.viewport.getZoom(true) - trueSizeZoom) < 1e-8
      const targetZoom = atTrueSize ? getOpeningZoom(image) : trueSizeZoom
      viewer.viewport.zoomTo(targetZoom, undefined, true)
      if (atTrueSize) {
        viewer.viewport.panTo(openingCenter(image), true)
      } else {
        clampToSource()
      }
    }
    window.addEventListener(RESET_VIEWER_ZOOM_EVENT, handleZoomReset)

    let centeringAtMinimum = false
    let positioningSelection = false
    const openingRegion = (image: OpenSeadragon.TiledImage) => {
      const navigation = onZoomChange ? navigationRef.current : undefined
      const region = navigation?.regions.find((entry) => entry.id === activeRegionId())?.region
      const size = image.getContentSize()
      return region ?? contentRegion ?? { x: 0, y: 0, width: size.x, height: size.y }
    }

    const openingCenter = (image: OpenSeadragon.TiledImage) => {
      const region = openingRegion(image)
      const corners = regionCorners(region)
      return image.imageToViewportCoordinates((corners[0].x + corners[2].x) / 2, (corners[0].y + corners[2].y) / 2)
    }

    const sourceCenter = (image: OpenSeadragon.TiledImage) => {
      const size = image.getContentSize()
      return image.imageToViewportCoordinates(size.x / 2, size.y / 2)
    }

    const screenCenter = () => {
      const size = viewer.viewport.getContainerSize()
      return viewer.viewport.pointFromPixel(new OpenSeadragon.Point(size.x / 2, size.y / 2), true)
    }
    const panScreenCenterTo = (point: OpenSeadragon.Point) => {
      viewer.viewport.panBy(point.minus(screenCenter()), true)
    }
    const boundedCenter = (image: OpenSeadragon.TiledImage, point: OpenSeadragon.Point) => {
      const size = image.getContentSize()
      const sourcePoint = image.viewportToImageCoordinates(point, true)
      const bounded = clampSourcePoint(sourcePoint, { width: size.x, height: size.y })
      return image.imageToViewportCoordinates(bounded.x, bounded.y, true)
    }
    const panWithinSource = (delta: OpenSeadragon.Point) => {
      const image = viewer.world.getItemAt(0)
      if (!image) return
      panScreenCenterTo(boundedCenter(image, screenCenter().plus(delta)))
    }
    let clampingPan = false
    const clampToSource = () => {
      const image = viewer.world.getItemAt(0)
      if (!image || clampingPan || navigationTransition) return
      const center = screenCenter()
      const bounded = boundedCenter(image, center)
      if (center.distanceTo(bounded) < 1e-10) return
      clampingPan = true
      panScreenCenterTo(bounded)
      clampingPan = false
    }

    viewer.addHandler('zoom', (event) => {
      const minimumZoom = viewer.viewport.getMinZoom()
      if (
        !centeringAtMinimum &&
        !positioningSelection &&
        viewer.world.getItemCount() > 0 &&
        event.zoom <= minimumZoom
      ) {
        centeringAtMinimum = true
        viewer.viewport.zoomTo(minimumZoom, undefined, event.immediately)
        viewer.viewport.panTo(
          sourceCenter(viewer.world.getItemAt(0)),
          event.immediately,
        )
        centeringAtMinimum = false
      }
    })
    viewer.addHandler('canvas-drag', (event) => {
      const editor = editorRef.current
      if (editor && !editor.disabled && regionStart && regionEdge && event.pointerType !== 'touch') {
        event.preventDefaultAction = true
        regionDragged = true
        const image = viewer.world.getItemAt(0)
        if (!image) return
        const point = image.viewportToImageCoordinates(viewer.viewport.pointFromPixel(event.position, true), true)
        const draft = regionFromEdge(regionEdge[0], regionEdge[1], point)
        const size = image.getContentSize()
        regionDraft = draft && regionCorners(draft).every((corner) =>
          corner.x >= 0 && corner.y >= 0 && corner.x <= size.x && corner.y <= size.y) ? draft : null
        updateRegions()
        return
      }
      if (measuring) selectionDragged = true
      if (measuring && event.pointerType !== 'touch') {
        event.preventDefaultAction = true
        const image = viewer.world.getItemAt(0)
        if (!image || !selectionStart) return
        const size = image.getContentSize()
        const point = image.viewportToImageCoordinates(
          viewer.viewport.pointFromPixel(event.position, true),
          true,
        )
        const end = new OpenSeadragon.Point(
          Math.max(0, Math.min(size.x, point.x)),
          Math.max(0, Math.min(size.y, point.y)),
        )
        selection = { start: selectionStart, end }
        if (!selectionBox.isConnected) element.appendChild(selectionBox)
        updateSelection()
        const pixelsPerInch = getPixelsPerInch(image)
        onMeasureChange?.(true, pixelsPerInch === null ? 'unavailable' : {
          width: Math.abs((end.x - selectionStart.x) * Math.cos(viewer.viewport.getRotation(true) * Math.PI / 180) -
            (end.y - selectionStart.y) * Math.sin(viewer.viewport.getRotation(true) * Math.PI / 180)) / pixelsPerInch,
          height: Math.abs((end.x - selectionStart.x) * Math.sin(viewer.viewport.getRotation(true) * Math.PI / 180) +
            (end.y - selectionStart.y) * Math.cos(viewer.viewport.getRotation(true) * Math.PI / 180)) / pixelsPerInch,
        })
      } else if (viewer.viewport.getZoom() <= viewer.viewport.getMinZoom() && !panAtMinimum) {
        event.preventDefaultAction = true
      } else {
        event.preventDefaultAction = true
        showPanGrid()
        const atMinimum = viewer.viewport.getZoom() <= viewer.viewport.getMinZoom()
        panWithinSource(
          viewer.viewport.deltaPointsFromPixels(
            atMinimum ? new OpenSeadragon.Point(-event.delta.x, 0) : event.delta.negate(),
            true,
          ),
        )
      }
    })
    viewer.addHandler('canvas-press', (event) => {
      const editor = editorRef.current
      if (editor && !editor.disabled && event.pointerType !== 'touch') {
        regionDragged = false
        const image = viewer.world.getItemAt(0)
        if (!image || !regionEdge) return
        const start = viewer.viewport.pixelFromPoint(image.imageToViewportCoordinates(regionEdge[0], true), true)
        const end = viewer.viewport.pixelFromPoint(image.imageToViewportCoordinates(regionEdge[1], true), true)
        const dx = end.x - start.x
        const dy = end.y - start.y
        const lengthSquared = dx * dx + dy * dy
        const position = event.position
        const fraction = Math.max(0, Math.min(1, ((position.x - start.x) * dx + (position.y - start.y) * dy) / lengthSquared))
        if (Math.hypot(position.x - start.x - fraction * dx, position.y - start.y - fraction * dy) > 12) return
        const point = image.viewportToImageCoordinates(viewer.viewport.pointFromPixel(event.position, true), true)
        regionStart = point
        regionDraft = null
        regionDragged = false
        return
      }
      if (measuring) selectionDragged = false
      if (!measuring || event.pointerType === 'touch') return
      const image = viewer.world.getItemAt(0)
      if (!image) return
      const point = image.viewportToImageCoordinates(
        viewer.viewport.pointFromPixel(event.position, true),
        true,
      )
      const size = image.getContentSize()
      selectionStart = point.x >= 0 && point.x <= size.x && point.y >= 0 && point.y <= size.y
        ? point
        : null
    })
    viewer.addHandler('canvas-release', () => {
      if (regionStart && regionDraft && regionDragged) {
        const editor = editorRef.current
        if (editor && !editor.disabled) {
          editor.onChange(editor.activeId, regionDraft)
          regionEdge = null
          drawingEdge = null
          setError(null)
        }
      } else if (regionStart && regionDragged) {
        setError('Select an area at least one pixel wide and high, with all corners inside the source.')
      }
      regionStart = null
      regionDraft = null
      updateRegions()
      selectionStart = null
    })
    viewer.addHandler('canvas-click', (event) => {
      const editor = editorRef.current
      if (editor && !editor.disabled && event.quick && !regionDragged) {
        const image = viewer.world.getItemAt(0)
        if (!image) return
        const point = image.viewportToImageCoordinates(viewer.viewport.pointFromPixel(event.position, true), true)
        const size = image.getContentSize()
        if (point.x < 0 || point.y < 0 || point.x > size.x || point.y > size.y) return
        if (!drawingEdge || regionEdge) {
          drawingEdge = point
          regionEdge = null
        } else if (Math.hypot(point.x - drawingEdge.x, point.y - drawingEdge.y) >= 1) {
          regionEdge = [drawingEdge, point]
          setError(null)
        } else {
          setError('Choose two different points for the first edge.')
        }
        updateRegions()
        return
      }
      const navigation = navigationRef.current
      if (navigation && !measuring && event.quick) {
        const image = viewer.world.getItemAt(0)
        if (!image) return
        const point = image.viewportToImageCoordinates(viewer.viewport.pointFromPixel(event.position, true), true)
        const matches = navigation.regions.filter(({ region }) => region && regionContains(region, point))
        if (matches.length === 0) {
          if (navigationFocused) {
            navigationFocused = false
            updateRegions()
            viewer.forceRedraw()
          }
          return
        }
        if (pendingNavigation && navigationTimer !== null &&
          event.position.distanceTo(pendingNavigation.position) <= 20) return
        navigationFocused = true
        viewer.forceRedraw()
        const activeId = activeRegionId()
        const currentIndex = matches.findIndex((entry) => entry.id === activeId)
        const nextId = matches.length > 1 ? matches[(currentIndex + 1) % matches.length].id : matches[0].id
        if (navigationTimer !== null) clearTimeout(navigationTimer)
        pendingNavigation = {
          id: nextId,
          position: event.position,
          center: pendingNavigation?.center ?? viewer.viewport.getCenter(true),
          zoom: pendingNavigation?.zoom ?? viewer.viewport.getZoom(true),
          rotation: pendingNavigation?.rotation ?? viewer.viewport.getRotation(true),
        }
        syncNavigationRotation(false, true)
        updateRegions()
        viewer.forceRedraw()
        // Start moving immediately while allowing a double-click to enter Measure Mode.
        navigationTimer = setTimeout(() => {
          navigationTimer = null
          if (pendingNavigation && pendingNavigation.id !== navigationRef.current?.activeId) {
            navigationRef.current?.onSelect(pendingNavigation.id)
          } else {
            pendingNavigation = null
          }
        }, 300)
        return
      }
      if (!measuring || !selection || selectionDragged) return
      selection = null
      selectionBox.remove()
      onMeasureChange?.(true, null)
    })
    viewer.addHandler('canvas-double-click', (event) => {
      if (!onMeasureChange) return
      if (navigationTimer !== null && pendingNavigation) {
        clearTimeout(navigationTimer)
        navigationTimer = null
        const original = pendingNavigation
        pendingNavigation = null
        activeNavigationId = navigationRef.current?.activeId
        navigationTransition = false
        viewer.viewport.setRotation(original.rotation, true)
        viewer.viewport.zoomTo(original.zoom, undefined, true)
        viewer.viewport.panTo(original.center, true)
        updateRegions()
        viewer.forceRedraw()
      }
      const image = viewer.world.getItemAt(0)
      if (!image) return
      const point = image.viewportToImageCoordinates(
        viewer.viewport.pointFromPixel(event.position, true),
        true,
      )
      const size = image.getContentSize()
      if (point.x < 0 || point.x > size.x || point.y < 0 || point.y > size.y) return
      event.preventDefaultAction = true
      if (measuring) {
        stopMeasuring()
      } else if (
        viewer.viewport.getZoom(true) > viewer.viewport.getMinZoom() * (1 + Number.EPSILON * 8)
      ) {
        measuring = true
        hoveredRegionId = null
        updateRegions()
        element.classList.add('viewer-canvas--measuring')
        onMeasureChange(true, null)
      }
    })
    viewer.addHandler('canvas-pinch', (event) => {
      if (measuring) selectionDragged = true
      if (event.lastDistance <= 0) {
        return
      }
      const factor = event.distance / event.lastDistance
      const currentZoom = viewer.viewport.getZoom(true)
      const reachingMaximum =
        factor > 1 && currentZoom * factor >= viewer.viewport.getMaxZoom()
      event.preventDefaultPanAction = true
      event.preventDefaultZoomAction = true
      if (
        !reachingMaximum &&
        currentZoom > viewer.viewport.getMinZoom() &&
        performance.now() >= panBlockedUntil
      ) {
        if (!event.lastCenter.equals(event.center)) showPanGrid()
        panWithinSource(
          viewer.viewport.deltaPointsFromPixels(
            event.lastCenter.minus(event.center),
            true,
          ),
        )
      }
      const bounds = viewer.canvas.getBoundingClientRect()
      zoomAt(factor, bounds.left + event.center.x, bounds.top + event.center.y)
    })
    viewer.addHandler('open-failed', () => {
      setError('The scan could not be opened.')
    })
    const getPixelsPerInch = (image: OpenSeadragon.TiledImage) => {
      const size = image.getContentSize()
      return sourcePixelsPerInch && Number.isFinite(sourcePixelsPerInch) && sourcePixelsPerInch > 0
        ? sourcePixelsPerInch
        : widthInches && Number.isFinite(widthInches) && widthInches > 0
        ? size.x / widthInches
        : heightInches && Number.isFinite(heightInches) && heightInches > 0
          ? size.y / heightInches
          : null
    }

    const getOpeningZoom = (image: OpenSeadragon.TiledImage) => {
      const pixelsPerInch = getPixelsPerInch(image)
      const size = image.getContentSize()
      const container = viewer.viewport.getContainerSize()
      const region = openingRegion(image)
      const quarterTurn = mobileRotation !== 0
      const opening = getOpeningView({
        source: quarterTurn ? { width: size.y, height: size.x } : { width: size.x, height: size.y },
        region: quarterTurn ? { ...region, width: region.height, height: region.width } : region,
        viewport: { width: container.x, height: container.y - topInset - bottomInset },
        pixelsPerInch,
        screenPixelsPerInch,
        isItemViewer: !!onZoomChange || contentRegion !== undefined,
      })
      return image.imageToViewportZoom(opening.imageZoom)
    }

    const getMinimumZoom = (image: OpenSeadragon.TiledImage, rotation: number) => {
      const size = image.getContentSize()
      const container = viewer.viewport.getContainerSize()
      const angle = rotation * Math.PI / 180
      const previewRegion = sourceRotationRef.current !== undefined ? contentRegion : undefined
      const corners = previewRegion ? regionCorners(previewRegion) : [
        { x: 0, y: 0 }, { x: size.x, y: 0 }, { x: size.x, y: size.y }, { x: 0, y: size.y },
      ]
      const rotated = corners.map((point) => ({
        x: point.x * Math.cos(angle) - point.y * Math.sin(angle),
        y: point.x * Math.sin(angle) + point.y * Math.cos(angle),
      }))
      const width = Math.max(...rotated.map((point) => point.x)) - Math.min(...rotated.map((point) => point.x))
      const height = Math.max(...rotated.map((point) => point.y)) - Math.min(...rotated.map((point) => point.y))
      const fit = Math.min(container.x / width, Math.max(1, container.y - topInset - bottomInset) / height)
      const pixelsPerInch = getPixelsPerInch(image)
      const trueSize = pixelsPerInch === null
        ? Infinity
        : image.imageToViewportZoom(screenPixelsPerInch / pixelsPerInch)
      return Math.min(getOpeningZoom(image), image.imageToViewportZoom(fit), trueSize)
    }

    refreshMobileRotationRef.current = (nextRotation) => {
      const image = viewer.world.getItemAt(0)
      if (!image || !barsReady) return
      const zoom = viewer.viewport.getZoom(true)
      const atMinimum = zoom <= viewer.viewport.getMinZoom() * (1 + Number.EPSILON * 8)
      const atOpening = Math.abs(zoom - getOpeningZoom(image)) <= getOpeningZoom(image) * 1e-8
      if (mobileRotation === 0) originalRotation = viewer.viewport.getRotation(true)
      mobileRotation = nextRotation
      const target = originalRotation + mobileRotation
      const openingZoom = getOpeningZoom(image)
      const minimumZoom = getMinimumZoom(image, target)
      Object.assign(viewer.viewport, { minZoomLevel: minimumZoom, defaultZoomLevel: openingZoom })
      viewer.viewport.setRotation(target, true)
      if (atOpening) {
        viewer.viewport.zoomTo(openingZoom, undefined, true)
        viewer.viewport.panTo(openingCenter(image), true)
      } else if (atMinimum) {
        viewer.viewport.zoomTo(minimumZoom, undefined, true)
        viewer.viewport.panTo(sourceCenter(image), true)
      }
      viewer.viewport.applyConstraints(true)
      updateBars()
      updateGrid()
      updateRegions()
    }

    let activeNavigationId: string | undefined
    const syncNavigationRotation = (immediately = false, force = false) => {
      const image = viewer.world.getItemAt(0)
      const navigation = navigationRef.current
      if (!force && pendingNavigation && navigationTimer === null && pendingNavigation.id === navigation?.activeId) pendingNavigation = null
      const activeId = activeRegionId()
      if (!image || !navigation || (!immediately && !force && activeNavigationId === activeId)) return
      const region = navigation.regions.find((entry) => entry.id === activeId)?.region
      const baseRotation = -(region?.angle ?? 0)
      originalRotation = baseRotation
      const target = baseRotation + mobileRotation
      const current = viewer.viewport.getRotation(true)
      const shortest = current + ((target - current + 540) % 360) - 180
      activeNavigationId = activeId
      const wasUnfocused = !navigationFocused
      navigationFocused = true
      if (wasUnfocused) updateRegions()
      const instant = immediately || window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const openingZoom = getOpeningZoom(image)
      const center = openingCenter(image)
      const currentCenter = viewer.viewport.getCenter(true)
      const moving = Math.abs(shortest - current) > 1e-8 ||
        Math.abs(openingZoom - viewer.viewport.getZoom(true)) > 1e-8 ||
        Math.hypot(center.x - currentCenter.x, center.y - currentCenter.y) > 1e-8
      Object.assign(viewer.viewport, {
        minZoomLevel: getMinimumZoom(image, target),
        defaultZoomLevel: openingZoom,
      })
      if (!immediately) {
        navigationTransition = !instant && moving
        viewer.viewport.zoomTo(openingZoom, undefined, instant)
        viewer.viewport.panTo(center, instant)
      }
      positioningSelection = false
      if (!immediately && !navigationTransition) viewer.viewport.applyConstraints(true)
    }
    refreshRotationRef.current = () => syncNavigationRotation()

    const updateGrid = () => {
      const image = viewer.world.getItemAt(0)
      if (!image) {
        return
      }
      const pixelsPerInch = getPixelsPerInch(image)
      if (pixelsPerInch === null) {
        return
      }

      if (hasTwoTileLevels) {
        // OpenSeadragon measures its tile threshold in device pixels.
        Object.assign(image, {
          minPixelRatio:
            (TILE_DETAIL_ZOOM * screenPixelsPerInch * OpenSeadragon.pixelDensityRatio) /
            pixelsPerInch,
        })
      }

      const sourceSize = image.getContentSize()
      const originCoordinates = sourcePixelsPerInch
        ? image.imageToViewportCoordinates(sourceSize.x / 2, sourceSize.y / 2)
        : image.imageToViewportCoordinates(0, 0)
      const origin = viewer.viewport.pixelFromPoint(originCoordinates, true)
      const nextInch = viewer.viewport.pixelFromPoint(
        sourcePixelsPerInch
          ? originCoordinates.plus(new OpenSeadragon.Point(pixelsPerInch / sourceSize.x, 0))
          : image.imageToViewportCoordinates(pixelsPerInch, 0),
        true,
      )
      const inchSize = Math.hypot(nextInch.x - origin.x, nextInch.y - origin.y)
      const trueSizeZoom = image.imageToViewportZoom(screenPixelsPerInch / pixelsPerInch)
      const physicalZoom =
        viewer.viewport.getZoom(true) / trueSizeZoom + Number.EPSILON * 8
      const subdivision =
        physicalZoom >= 1.5 ? 4 : physicalZoom >= 1 ? 2 : 1
      const zoomPercent = Math.floor(physicalZoom * 100 + 1e-8)
      if (zoomPercent !== reportedZoom || subdivision !== reportedSubdivision) {
        reportedZoom = zoomPercent
        reportedSubdivision = subdivision
        const gridSquareSize =
          subdivision === 4 ? '0.25 in' : subdivision === 2 ? '0.5 in' : '1.0 in'
        onMetricsChange?.(calibratedPixelsPerInch === null ? null : zoomPercent, gridSquareSize)
      }
      const density = window.devicePixelRatio || 1
      const spacing = Math.max(1 / density, inchSize / subdivision)
      const width = element.clientWidth
      const height = element.clientHeight
      const vertical = gridLinePositions(origin.x, spacing, width, density).map((x) => `M${x} 0V${height}`)
      const horizontal = gridLinePositions(origin.y, spacing, height, density).map((y) => `M0 ${y}H${width}`)
      const path = [...vertical, ...horizontal].join('')
      if (path !== lastGridPath) {
        lastGridPath = path
        gridLayers.forEach((layer) => layer.firstElementChild?.setAttribute('d', path))
      }
      if (performanceStats) performanceStats.gridUpdates += 1
    }

    refreshSourceRotationRef.current = () => {
      const image = viewer.world.getItemAt(0)
      const rotation = sourceRotationRef.current
      if (!image || rotation === undefined) return
      const atMinimum = viewer.viewport.getZoom(true) <= viewer.viewport.getMinZoom() * (1 + Number.EPSILON * 8)
      image.setRotation(rotation, true)
      const minimumZoom = getMinimumZoom(image, rotation)
      Object.assign(viewer.viewport, { minZoomLevel: minimumZoom })
      if (atMinimum) {
        viewer.viewport.zoomTo(minimumZoom, undefined, true)
        viewer.viewport.panTo(contentRegion ? openingCenter(image) : sourceCenter(image), true)
      }
      viewer.viewport.applyConstraints(true)
      updateGrid()
      scheduleReadingColors()
    }

    viewer.addHandler('open', () => {
      const tiledImage = viewer.world.getItemAt(0)
      const pixelsPerInch = getPixelsPerInch(tiledImage) ?? DEFAULT_IMAGE_DPI
      syncNavigationRotation(true)
      if (sourceRotationRef.current !== undefined) tiledImage.setRotation(sourceRotationRef.current, true)
      const minimumZoom = getMinimumZoom(tiledImage, sourceRotationRef.current ?? viewer.viewport.getRotation(true))
      const openingZoom = sourceRotationRef.current !== undefined && !contentRegion
        ? minimumZoom
        : getOpeningZoom(tiledImage)
      const maximumZoom = tiledImage.imageToViewportZoom(3 * screenPixelsPerInch / pixelsPerInch)
      panAtMinimum = false

      Object.assign(viewer.viewport, {
        defaultZoomLevel: openingZoom,
        minZoomLevel: minimumZoom,
        maxZoomLevel: maximumZoom,
      })
      viewer.viewport.zoomTo(openingZoom, undefined, true)
      viewer.viewport.panTo(
        onZoomChange || contentRegion ? openingCenter(tiledImage) : viewer.world.getHomeBounds().getCenter(),
        true,
      )
      barsReady = true
      originalRotation = viewer.viewport.getRotation(true)
      cachedFooterHeight = footer?.getBoundingClientRect().height ?? 0
      refreshVisibleReadings()
      updateBars()
      setError(null)
      viewer.viewport.applyConstraints(true)
      updateGrid()
      updateRegions()
      scheduleReadingColors()
    })
    viewer.addHandler('viewport-change', () => {
      clampToSource()
      if (performanceStats) performanceStats.viewportChanges += 1
      scheduleFrameWork()
    })
    viewer.addHandler('animation-finish', () => {
      // The final spring value can arrive without a viewport-change event.
      navigationTransition = false
      scheduleFrameWork()
      scheduleReadingColors()
    })
    viewer.addHandler('resize', () => {
      if ((!onZoomChange && sourcePixelsPerInch === undefined) || !barsReady) return
      const wasAtMinimum =
        resizeHomeFrame !== null ||
        viewer.viewport.getZoom(true) <= viewer.viewport.getMinZoom() * (1 + Number.EPSILON * 8)
      const image = viewer.world.getItemAt(0)
      const pixelsPerInch = getPixelsPerInch(image) ?? DEFAULT_IMAGE_DPI
      const openingZoom = getOpeningZoom(image)
      const minimumZoom = getMinimumZoom(image, sourceRotationRef.current ?? viewer.viewport.getRotation(true))
      Object.assign(viewer.viewport, {
        defaultZoomLevel: openingZoom,
        minZoomLevel: minimumZoom,
        maxZoomLevel: image.imageToViewportZoom(3 * screenPixelsPerInch / pixelsPerInch),
      })
      if (resizeHomeFrame !== null) cancelAnimationFrame(resizeHomeFrame)
      if (wasAtMinimum) {
        resizeHomeFrame = requestAnimationFrame(() => {
          resizeHomeFrame = null
          viewer.viewport.zoomTo(minimumZoom, undefined, true)
          viewer.viewport.panTo(contentRegion ? openingCenter(image) : sourceCenter(image), true)
          viewer.viewport.applyConstraints(true)
          updateBars()
          updateGrid()
        })
      } else {
        resizeHomeFrame = null
        viewer.viewport.applyConstraints(true)
      }
    })
    const handleResize = () => {
      if (barsReady && header && footer) {
        const bounds = element.getBoundingClientRect()
        topInset = getHeaderHeight()
        cachedFooterHeight = footer.getBoundingClientRect().height
        bottomInset = Math.max(
          0,
          cachedFooterHeight - (window.innerHeight - bounds.bottom),
        )
        viewer.viewport.setMargins({ top: topInset, bottom: bottomInset })
        scheduleFrameWork()
      }
      refreshVisibleReadings()
      updateGrid()
      scheduleReadingColors()
    }
    window.addEventListener('resize', handleResize)
    const footerResizeObserver = footer ? new ResizeObserver(handleResize) : null
    if (footer) footerResizeObserver?.observe(footer)
    const handleRegionHover = (event: PointerEvent) => {
      const navigation = navigationRef.current
      const image = viewer.world.getItemAt(0)
      if (!navigation || !image || measuring || event.pointerType === 'touch') return
      hoverPosition = { x: event.clientX, y: event.clientY }
      const bounds = viewer.canvas.getBoundingClientRect()
      const point = image.viewportToImageCoordinates(
        viewer.viewport.pointFromPixel(new OpenSeadragon.Point(event.clientX - bounds.left, event.clientY - bounds.top), true),
        true,
      )
      const hovered = findHoveredRegionId(
        navigation.regions, navigationFocused ? activeRegionId() ?? navigation.activeId : null, point,
      )
      if (hovered !== hoveredRegionId) {
        hoveredRegionId = hovered
        updateRegions()
      }
    }
    const clearRegionHover = () => {
      hoverPosition = null
      if (hoveredRegionId !== null) {
        hoveredRegionId = null
        updateRegions()
      }
    }
    viewer.canvas.addEventListener('pointermove', handleRegionHover)
    viewer.canvas.addEventListener('pointerleave', clearRegionHover)
    const handleOutsideClick = (event: MouseEvent) => {
      if (!navigationRef.current || !navigationFocused || measuring || !(event.target instanceof Node) || element.contains(event.target)) return
      navigationFocused = false
      updateRegions()
      viewer.forceRedraw()
    }
    document.addEventListener('click', handleOutsideClick)
    const handleRegionKey = (event: KeyboardEvent) => {
      const editor = editorRef.current
      const image = viewer.world.getItemAt(0)
      if (!editor || editor.disabled || !image) return
      if (event.key === 'Escape') {
        drawingEdge = null
        regionEdge = null
        regionDraft = null
        setError(null)
        updateRegions()
        return
      }
      const current = editor.regions.find((entry) => entry.id === editor.activeId)?.region
      const size = image.getContentSize()
      if (!current && event.key === 'Enter') {
        event.preventDefault()
        editor.onChange(editor.activeId, { x: Math.floor(size.x / 2), y: Math.floor(size.y / 2), width: 1, height: 1 })
        return
      }
      if (!current || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
      event.preventDefault()
      const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
      const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
      const step = event.altKey ? 100 : 10
      const region = event.ctrlKey
        ? { ...current, angle: (current.angle ?? 0) + (dx || dy) }
        : event.shiftKey
        ? { ...current, width: Math.max(1, Math.min(size.x - current.x, current.width + dx * step)), height: Math.max(1, Math.min(size.y - current.y, current.height + dy * step)) }
        : { ...current, x: Math.max(0, Math.min(size.x - current.width, current.x + dx * step)), y: Math.max(0, Math.min(size.y - current.height, current.y + dy * step)) }
      if (regionCorners(region).every((corner) =>
        corner.x >= -1e-7 && corner.y >= -1e-7 && corner.x <= size.x + 1e-7 && corner.y <= size.y + 1e-7)) {
        editor.onChange(editor.activeId, region)
      }
    }
    element.addEventListener('keydown', handleRegionKey)

    return () => {
      if (panTimer !== null) clearTimeout(panTimer)
      if (interactionTimer !== null) clearTimeout(interactionTimer)
      if (navigationTimer !== null) clearTimeout(navigationTimer)
      if (resizeHomeFrame !== null) cancelAnimationFrame(resizeHomeFrame)
      if (readingFrame !== null) cancelAnimationFrame(readingFrame)
      if (scheduledFrame !== null) cancelAnimationFrame(scheduledFrame)
      frame?.removeEventListener('transitionrun', handleTransition)
      frame?.removeEventListener('transitionend', handleTransition)
      frame?.removeEventListener('transitioncancel', handleTransition)
      if (showOverlayReadings) window.removeEventListener('scroll', scheduleReadingColors, true)
      readings.forEach((reading) => reading.style.removeProperty('color'))
      window.removeEventListener('resize', handleResize)
      footerResizeObserver?.disconnect()
      element.removeEventListener('keydown', handleRegionKey)
      viewer.canvas.removeEventListener('wheel', handleWheel)
      if (!usesTouchPointers && 'ongesturestart' in window) {
        viewer.canvas.removeEventListener('gesturestart', handleGestureStart)
        viewer.canvas.removeEventListener('gesturechange', handleGestureChange)
        viewer.canvas.removeEventListener('gestureend', handleGestureEnd)
      }
      window.removeEventListener(RESET_VIEWER_ZOOM_EVENT, handleZoomReset)
      viewer.canvas.removeEventListener('pointermove', handleRegionHover)
      viewer.canvas.removeEventListener('pointerleave', clearRegionHover)
      document.removeEventListener('click', handleOutsideClick)
      element.classList.remove('viewer-canvas--panning')
      element.classList.remove('viewer-canvas--measuring')
      selectionBox.remove()
      regionLayer.remove()
      gridLayers.forEach((layer) => layer.remove())
      refreshRegionsRef.current = null
      refreshRotationRef.current = null
      refreshSourceRotationRef.current = null
      refreshMobileRotationRef.current = null
      viewer.destroy()
      viewerRef.current = null
      if (performanceWindow.__retrospreadsViewerPerformance) {
        delete performanceWindow.__retrospreadsViewerPerformance
      }
    }
  }, [imagePath, tileSource, tileConfig, tileVersion, widthInches, heightInches, sourcePixelsPerInch, contentRegion, calibratedPixelsPerInch, screenPixelsPerInch, onMetricsChange, onZoomChange, onMeasureChange, showOverlayReadings])

  return (
    <div className="deep-zoom-viewer">
      <div className="viewer-stage">
        <div
          aria-label={regionEditor ? `${title} scan. Click two points, then drag the line to select an area. Press Enter to create a box, arrow keys to move it, Shift with arrow keys to resize, Control with arrow keys to rotate, or Escape to cancel.` : `${title} scan`}
          className={`viewer-canvas${sourceRotation !== undefined ? ' viewer-canvas--source' : ''}`}
          ref={containerRef}
          role={regionEditor || regionNavigation ? 'group' : 'img'}
          tabIndex={regionEditor ? 0 : undefined}
        />
        {overlayReadings && (
          <div className="viewer-overlay-readings">
            <span
              aria-label={calibratedPixelsPerInch === null
                ? 'True-size zoom unavailable until screen is measured'
                : `Zoom: ${overlayReadings.zoomText === '—' ? 'unavailable' : overlayReadings.zoomText}. Toggle 100% and fit`}
              className="viewer-zoom"
              onClick={calibratedPixelsPerInch === null ? openCalibration : toggleViewerZoom}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  if (calibratedPixelsPerInch === null) openCalibration()
                  else toggleViewerZoom()
                }
              }}
              role="button"
              tabIndex={0}
            >
              {overlayReadings.zoomText}
            </span>
            <span className="viewer-grid-size" aria-label={`Grid square size: ${overlayReadings.gridText === '—' ? 'unavailable' : overlayReadings.gridText}`}>
              {overlayReadings.gridText}
            </span>
          </div>
        )}
      </div>
      {error && (
        <p className="viewer-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export default DeepZoomViewer
