import { useEffect, useRef, useState } from 'react'
import OpenSeadragon from 'openseadragon'
import type { DziTileConfig } from '../data/items'
import Button from './Button'
import Icon from './Icon'

type DeepZoomViewerProps = {
  imagePath: string
  tileSource?: string
  tileConfig?: DziTileConfig
  title: string
}

function DeepZoomViewer({
  imagePath,
  tileSource,
  tileConfig,
  title,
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
        scrollToZoom: true,
        clickToZoom: false,
        dblClickToZoom: true,
      },
      gestureSettingsTouch: {
        dragToPan: true,
        pinchToZoom: true,
      },
    })

    viewerRef.current = viewer
    viewer.addHandler('open-failed', () => {
      setError('The scan could not be opened.')
    })
    viewer.addHandler('open', () => {
      const tiledImage = viewer.world.getItemAt(0)
      const trueSizeZoom = tiledImage.imageToViewportZoom(96 / 300)
      const openingZoom = Math.min(
        viewer.viewport.getHomeZoom(),
        trueSizeZoom,
      )
      const maximumZoom = tiledImage.imageToViewportZoom(192 / 300)

      Object.assign(viewer.viewport, {
        defaultZoomLevel: openingZoom,
        minZoomLevel: openingZoom,
        maxZoomLevel: maximumZoom,
      })
      viewer.viewport.goHome(true)
      viewer.viewport.applyConstraints(true)
      setError(null)
    })

    return () => {
      viewer.destroy()
      viewerRef.current = null
    }
  }, [imagePath, tileSource, tileConfig])

  function zoomBy(factor: number) {
    const viewer = viewerRef.current
    if (!viewer) {
      return
    }

    viewer.viewport.zoomBy(factor)
    viewer.viewport.applyConstraints()
  }

  return (
    <div className="deep-zoom-viewer">
      <div className="viewer-stage">
        <div
          aria-label={`${title} scan`}
          className="viewer-canvas"
          ref={containerRef}
          role="img"
        />
        <div
          aria-label="Scan controls"
          className="viewer-controls"
          role="group"
        >
          <Button
            aria-label="Zoom in"
            className="button--icon"
            onClick={() => zoomBy(1.5)}
            variant="quiet"
          >
            <Icon name="zoom-in" />
          </Button>
          <Button
            aria-label="Zoom out"
            className="button--icon"
            onClick={() => zoomBy(1 / 1.5)}
            variant="quiet"
          >
            <Icon name="zoom-out" />
          </Button>
          <Button
            aria-label="Reset zoom"
            className="button--icon"
            onClick={() => viewerRef.current?.viewport.goHome()}
            variant="quiet"
          >
            <Icon name="reset" />
          </Button>
        </div>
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
