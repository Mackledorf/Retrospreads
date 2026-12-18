import { useEffect, useRef, useState } from 'react'
import OpenSeadragon from 'openseadragon'
import { CSS_PIXELS_PER_INCH, DEFAULT_IMAGE_DPI } from '../data/items'
import type { DziTileConfig } from '../data/items'

type DeepZoomViewerProps = {
  imagePath: string
  tileSource?: string
  tileConfig?: DziTileConfig
  widthInches?: number
  heightInches?: number
  title: string
  onMetricsChange?: (zoomPercent: number, gridSquareSize: string) => void
  onZoomChange?: (motion: ViewerMotion) => void
  onMeasureChange?: (active: boolean, measurement: ViewerMeasurement) => void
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

const TILE_DETAIL_ZOOM = 1.5

function DeepZoomViewer({
  imagePath,
  tileSource,
  tileConfig,
  widthInches,
  heightInches,
  title,
  onMetricsChange,
  onZoomChange,
  onMeasureChange,
}: DeepZoomViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<OpenSeadragon.Viewer | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const element = containerRef.current
    if (!element) {
      return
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
    const canvasBounds = element.getBoundingClientRect()
    let topInset = getHeaderHeight()
    let bottomInset = footer
      ? Math.max(0, footer.getBoundingClientRect().height - (window.innerHeight - canvasBounds.bottom))
      : 0
    const viewer = OpenSeadragon({
      element,
      tileSources:
        tileConfig !== undefined
          ? [new OpenSeadragon.DziTileSource(tileConfig)]
          : tileSource ??
            [new OpenSeadragon.ImageTileSource({ url: imagePath })],
      drawer: 'canvas',
      showNavigationControl: false,
      homeFillsViewer: false,
      visibilityRatio: 1,
      constrainDuringPan: true,
      minZoomImageRatio: 0,
      maxZoomPixelRatio: 4,
      preserveImageSizeOnResize: onZoomChange !== undefined,
      viewportMargins: { top: topInset, bottom: bottomInset },
      minPixelRatio:
        hasTwoTileLevels && tilePixelsPerInch
          ? (TILE_DETAIL_ZOOM * CSS_PIXELS_PER_INCH * OpenSeadragon.pixelDensityRatio) /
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
      },
    })

    viewerRef.current = viewer
    let gestureScale: number | null = null
    let panBlockedUntil = 0
    let gridBoundaryReady = false
    let reportedZoom: number | null = null
    let reportedSubdivision: number | null = null
    let barsReady = false
    let lastMotion = ''
    let resizeHomeFrame: number | null = null
    let panTimer: ReturnType<typeof setTimeout> | null = null
    let readingFrame: number | null = null
    let samplingFailed = false
    let measuring = false
    let selectionStart: OpenSeadragon.Point | null = null
    let selection: { start: OpenSeadragon.Point; end: OpenSeadragon.Point } | null = null
    let selectionDragged = false
    const selectionBox = document.createElement('div')
    selectionBox.className = 'viewer-measurement-box'
    selectionBox.setAttribute('aria-hidden', 'true')
    const frame = element.closest<HTMLElement>('.site-frame')
    const viewerContainer = element.closest<HTMLElement>('.deep-zoom-viewer')
    const readings = footer
      ? Array.from(footer.querySelectorAll<HTMLElement>('.viewer-zoom, .viewer-grid-size'))
      : []
    const transitioning = new Set<EventTarget>()

    const updateReadingColors = () => {
      readingFrame = null
      const canvas = viewer.canvas.querySelector('canvas')
      const context = canvas?.getContext('2d')
      if (!canvas || !context || !footer || samplingFailed) return

      const canvasBounds = canvas.getBoundingClientRect()
      const footerBounds = footer.getBoundingClientRect()
      const sampleColor = (bounds: DOMRect) => {
        const left = Math.max(bounds.left, canvasBounds.left)
        const right = Math.min(bounds.right, canvasBounds.right)
        const top = Math.max(bounds.top, canvasBounds.top)
        const bottom = Math.min(bounds.bottom, canvasBounds.bottom, footerBounds.top)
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
        for (const reading of readings) {
          const bounds = reading.getBoundingClientRect()
          const left = Math.max(bounds.left, canvasBounds.left)
          const right = Math.min(bounds.right, canvasBounds.right)
          const top = Math.max(bounds.top, canvasBounds.top)
          const bottom = Math.min(bounds.bottom, canvasBounds.bottom, footerBounds.top)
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
      if (readingFrame === null && readings.length > 0 && !samplingFailed) {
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
    viewer.addHandler('update-viewport', scheduleReadingColors)
    viewer.addHandler('tile-drawn', scheduleReadingColors)

    const showPanGrid = () => {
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

    const updateBars = () => {
      const image = viewer.world.getItemAt(0)
      if (!onZoomChange || !barsReady || !image || resizeHomeFrame !== null) return
      const zoom = viewer.viewport.getZoom(true)
      const minimumZoom = viewer.viewport.getMinZoom()
      const zoomed = zoom > minimumZoom * (1 + Number.EPSILON * 8)
      if (!zoomed) stopMeasuring()
      const footerHeight = footer?.getBoundingClientRect().height ?? 0
      const motion: ViewerMotion = {
        zoomed,
        topInset,
        bottomInset,
        footerHeight,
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
        viewer.viewport.applyConstraints(true)
        return
      }

      const bounds = viewer.canvas.getBoundingClientRect()
      const position = new OpenSeadragon.Point(
        clientX - bounds.left,
        clientY - bounds.top,
      )
      const referencePoint = viewer.viewport.pointFromPixel(position, true)
      viewer.viewport.zoomTo(targetZoom, referencePoint, true)
      viewer.viewport.applyConstraints(true)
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
        zoomAt(Math.exp(-deltaY * 0.01), event.clientX, event.clientY)
        return
      }

      if (
        performance.now() < panBlockedUntil ||
        viewer.viewport.getZoom() <= viewer.viewport.getMinZoom()
      ) {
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
        deltaY * verticalScale,
      )
      if (delta.x !== 0 || delta.y !== 0) showPanGrid()
      viewer.viewport.panBy(
        viewer.viewport.deltaPointsFromPixels(delta, true),
        true,
      )
      viewer.viewport.applyConstraints(true)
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

      zoomAt(gesture.scale / gestureScale, gesture.clientX, gesture.clientY)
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
    viewer.canvas.addEventListener('gesturestart', handleGestureStart)
    viewer.canvas.addEventListener('gesturechange', handleGestureChange)
    viewer.canvas.addEventListener('gestureend', handleGestureEnd)

    let centeringAtMinimum = false
    viewer.addHandler('zoom', (event) => {
      const minimumZoom = viewer.viewport.getMinZoom()
      if (
        !centeringAtMinimum &&
        viewer.world.getItemCount() > 0 &&
        event.zoom <= minimumZoom
      ) {
        centeringAtMinimum = true
        viewer.viewport.zoomTo(minimumZoom, undefined, event.immediately)
        viewer.viewport.panTo(
          viewer.world.getHomeBounds().getCenter(),
          event.immediately,
        )
        centeringAtMinimum = false
      }
    })
    viewer.addHandler('canvas-drag', (event) => {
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
          width: Math.abs(end.x - selectionStart.x) / pixelsPerInch,
          height: Math.abs(end.y - selectionStart.y) / pixelsPerInch,
        })
      } else if (viewer.viewport.getZoom() <= viewer.viewport.getMinZoom()) {
        event.preventDefaultAction = true
      } else if (gridBoundaryReady) {
        event.preventDefaultAction = true
        showPanGrid()
        viewer.viewport.panBy(
          viewer.viewport.deltaPointsFromPixels(event.delta.negate(), true),
          true,
        )
        viewer.viewport.applyConstraints(true)
      }
    })
    viewer.addHandler('canvas-press', (event) => {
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
      selectionStart = null
    })
    viewer.addHandler('canvas-click', () => {
      if (!measuring || !selection || selectionDragged) return
      selection = null
      selectionBox.remove()
      onMeasureChange?.(true, null)
    })
    viewer.addHandler('canvas-double-click', (event) => {
      if (!onMeasureChange) return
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
        viewer.viewport.panBy(
          viewer.viewport.deltaPointsFromPixels(
            event.lastCenter.minus(event.center),
            true,
          ),
          true,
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
      return widthInches && Number.isFinite(widthInches) && widthInches > 0
        ? size.x / widthInches
        : heightInches && Number.isFinite(heightInches) && heightInches > 0
          ? size.y / heightInches
          : null
    }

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
            (TILE_DETAIL_ZOOM * CSS_PIXELS_PER_INCH * OpenSeadragon.pixelDensityRatio) /
            pixelsPerInch,
        })
      }

      const origin = viewer.viewport.pixelFromPoint(
        image.imageToViewportCoordinates(0, 0),
        true,
      )
      const nextInch = viewer.viewport.pixelFromPoint(
        image.imageToViewportCoordinates(pixelsPerInch, 0),
        true,
      )
      const inchSize = nextInch.x - origin.x
      const trueSizeZoom = image.imageToViewportZoom(CSS_PIXELS_PER_INCH / pixelsPerInch)
      const physicalZoom =
        viewer.viewport.getZoom(true) / trueSizeZoom + Number.EPSILON * 8
      const subdivision =
        physicalZoom >= 1.5 ? 4 : physicalZoom >= 1 ? 2 : 1
      const zoomPercent = Math.floor(physicalZoom * 100)
      if (zoomPercent !== reportedZoom || subdivision !== reportedSubdivision) {
        reportedZoom = zoomPercent
        reportedSubdivision = subdivision
        const gridSquareSize =
          subdivision === 4 ? '0.25 in' : subdivision === 2 ? '0.5 in' : '1.0 in'
        onMetricsChange?.(zoomPercent, gridSquareSize)
      }
      element.style.setProperty('--viewer-grid-size', `${inchSize / subdivision}px`)
      element.style.setProperty('--viewer-grid-x', `${origin.x}px`)
      element.style.setProperty('--viewer-grid-y', `${origin.y}px`)
      element.classList.add('viewer-canvas--grid')
    }

    viewer.addHandler('open', () => {
      const tiledImage = viewer.world.getItemAt(0)
      const pixelsPerInch = getPixelsPerInch(tiledImage) ?? DEFAULT_IMAGE_DPI
      const trueSizeZoom = tiledImage.imageToViewportZoom(CSS_PIXELS_PER_INCH / pixelsPerInch)
      const openingZoom = Math.min(
        viewer.viewport.getHomeZoom(),
        trueSizeZoom,
      )
      const maximumZoom = tiledImage.imageToViewportZoom(288 / pixelsPerInch)

      Object.assign(viewer.viewport, {
        defaultZoomLevel: openingZoom,
        minZoomLevel: openingZoom,
        maxZoomLevel: maximumZoom,
      })
      viewer.viewport.goHome(true)
      viewer.viewport.applyConstraints(true)
      barsReady = true
      updateBars()
      setError(null)
      if (getPixelsPerInch(tiledImage) !== null) {
        const gridBounds = viewer.viewport.getBounds(true)
        const imageWidth = tiledImage.getContentSize().x
        // An invisible world layer lets OpenSeadragon constrain every gesture to the opening grid.
        viewer.addTiledImage({
          tileSource: new OpenSeadragon.TileSource({
            width: gridBounds.width * imageWidth,
            height: gridBounds.height * imageWidth,
            tileSize: 256,
          }),
          x: gridBounds.x,
          y: gridBounds.y,
          width: gridBounds.width,
          opacity: 0,
          preload: false,
          success: () => {
            gridBoundaryReady = true
          },
          error: () => setError('The grid boundaries could not be initialized.'),
        })
      }
      updateGrid()
    })
    viewer.addHandler('viewport-change', () => {
      if (gridBoundaryReady) {
        const bounds = viewer.viewport.getBounds(true)
        const constrained = viewer.viewport.getConstrainedBounds(true)
        if (
          Math.abs(bounds.x - constrained.x) > 1e-10 ||
          Math.abs(bounds.y - constrained.y) > 1e-10
        ) {
          viewer.viewport.panTo(constrained.getCenter(), true)
        }
      }
      updateBars()
      updateGrid()
      updateSelection()
    })
    viewer.addHandler('resize', () => {
      if (!onZoomChange || !barsReady) return
      const wasAtMinimum =
        resizeHomeFrame !== null ||
        viewer.viewport.getZoom(true) <= viewer.viewport.getMinZoom() * (1 + Number.EPSILON * 8)
      const image = viewer.world.getItemAt(0)
      const size = image.getContentSize()
      const pixelsPerInch = getPixelsPerInch(image) ?? DEFAULT_IMAGE_DPI
      const container = viewer.viewport.getContainerSize()
      const openingImageZoom = Math.min(
        container.x / size.x,
        Math.max(1, container.y - topInset - bottomInset) / size.y,
        CSS_PIXELS_PER_INCH / pixelsPerInch,
      )
      const openingZoom = image.imageToViewportZoom(openingImageZoom)
      Object.assign(viewer.viewport, {
        defaultZoomLevel: openingZoom,
        minZoomLevel: openingZoom,
        maxZoomLevel: image.imageToViewportZoom(288 / pixelsPerInch),
      })
      if (resizeHomeFrame !== null) cancelAnimationFrame(resizeHomeFrame)
      if (wasAtMinimum) {
        resizeHomeFrame = requestAnimationFrame(() => {
          resizeHomeFrame = null
          viewer.viewport.goHome(true)
          viewer.viewport.applyConstraints(true)
          updateBars()
          updateGrid()
        })
      } else {
        resizeHomeFrame = null
      }
    })
    const handleResize = () => {
      if (barsReady && header && footer) {
        const bounds = element.getBoundingClientRect()
        topInset = getHeaderHeight()
        bottomInset = Math.max(
          0,
          footer.getBoundingClientRect().height - (window.innerHeight - bounds.bottom),
        )
        viewer.viewport.setMargins({ top: topInset, bottom: bottomInset })
        updateBars()
      }
      updateGrid()
      scheduleReadingColors()
    }
    window.addEventListener('resize', handleResize)

    return () => {
      if (panTimer !== null) clearTimeout(panTimer)
      if (resizeHomeFrame !== null) cancelAnimationFrame(resizeHomeFrame)
      if (readingFrame !== null) cancelAnimationFrame(readingFrame)
      frame?.removeEventListener('transitionrun', handleTransition)
      frame?.removeEventListener('transitionend', handleTransition)
      frame?.removeEventListener('transitioncancel', handleTransition)
      readings.forEach((reading) => reading.style.removeProperty('color'))
      window.removeEventListener('resize', handleResize)
      viewer.canvas.removeEventListener('wheel', handleWheel)
      viewer.canvas.removeEventListener('gesturestart', handleGestureStart)
      viewer.canvas.removeEventListener('gesturechange', handleGestureChange)
      viewer.canvas.removeEventListener('gestureend', handleGestureEnd)
      element.classList.remove('viewer-canvas--grid', 'viewer-canvas--panning')
      element.classList.remove('viewer-canvas--measuring')
      selectionBox.remove()
      element.style.removeProperty('--viewer-grid-size')
      element.style.removeProperty('--viewer-grid-x')
      element.style.removeProperty('--viewer-grid-y')
      viewer.destroy()
      viewerRef.current = null
    }
  }, [imagePath, tileSource, tileConfig, widthInches, heightInches, onMetricsChange, onZoomChange, onMeasureChange])

  return (
    <div className="deep-zoom-viewer">
      <div className="viewer-stage">
        <div
          aria-label={`${title} scan`}
          className="viewer-canvas"
          ref={containerRef}
          role="img"
        />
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
