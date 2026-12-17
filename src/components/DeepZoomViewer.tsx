import { useEffect, useRef, useState } from 'react'
import OpenSeadragon from 'openseadragon'
import type { DziTileConfig } from '../data/items'

type DeepZoomViewerProps = {
  imagePath: string
  tileSource?: string
  tileConfig?: DziTileConfig
  widthInches?: number
  heightInches?: number
  title: string
  onMetricsChange?: (zoomPercent: number, gridSquareSize: string) => void
}

type SafariGestureEvent = Event & {
  scale: number
  clientX: number
  clientY: number
}

function DeepZoomViewer({
  imagePath,
  tileSource,
  tileConfig,
  widthInches,
  heightInches,
  title,
  onMetricsChange,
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
      if (viewer.viewport.getZoom() <= viewer.viewport.getMinZoom()) {
        event.preventDefaultAction = true
      } else if (gridBoundaryReady) {
        event.preventDefaultAction = true
        viewer.viewport.panBy(
          viewer.viewport.deltaPointsFromPixels(event.delta.negate(), true),
          true,
        )
        viewer.viewport.applyConstraints(true)
      }
    })
    viewer.addHandler('canvas-pinch', (event) => {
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

      const origin = viewer.viewport.pixelFromPoint(
        image.imageToViewportCoordinates(0, 0),
        true,
      )
      const nextInch = viewer.viewport.pixelFromPoint(
        image.imageToViewportCoordinates(pixelsPerInch, 0),
        true,
      )
      const inchSize = nextInch.x - origin.x
      const trueSizeZoom = image.imageToViewportZoom(96 / pixelsPerInch)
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
      const pixelsPerInch = getPixelsPerInch(tiledImage) ?? 300
      const trueSizeZoom = tiledImage.imageToViewportZoom(96 / pixelsPerInch)
      const openingZoom = Math.min(
        viewer.viewport.getHomeZoom(),
        trueSizeZoom,
      )
      const maximumZoom = tiledImage.imageToViewportZoom(192 / pixelsPerInch)

      Object.assign(viewer.viewport, {
        defaultZoomLevel: openingZoom,
        minZoomLevel: openingZoom,
        maxZoomLevel: maximumZoom,
      })
      viewer.viewport.goHome(true)
      viewer.viewport.applyConstraints(true)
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
      updateGrid()
    })

    return () => {
      viewer.canvas.removeEventListener('wheel', handleWheel)
      viewer.canvas.removeEventListener('gesturestart', handleGestureStart)
      viewer.canvas.removeEventListener('gesturechange', handleGestureChange)
      viewer.canvas.removeEventListener('gestureend', handleGestureEnd)
      element.classList.remove('viewer-canvas--grid')
      element.style.removeProperty('--viewer-grid-size')
      element.style.removeProperty('--viewer-grid-x')
      element.style.removeProperty('--viewer-grid-y')
      viewer.destroy()
      viewerRef.current = null
    }
  }, [imagePath, tileSource, tileConfig, widthInches, heightInches, onMetricsChange])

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
