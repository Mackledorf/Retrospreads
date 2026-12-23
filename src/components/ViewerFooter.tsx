import { formatScanSize, getItemYear } from '../data/items'
import type { ArchiveItem } from '../data/items'
import type { ViewerMeasurement } from './DeepZoomViewer'
import { useScreenCalibration } from './screenCalibrationContext'
import { toggleViewerZoom } from './viewerGeometry'

type ViewerFooterProps = {
  item: ArchiveItem
  zoomText: string
  gridText: string
  measuring?: boolean
  measure?: ViewerMeasurement
}

function ViewerFooter({ item, zoomText, gridText, measuring = false, measure = null }: ViewerFooterProps) {
  const { pixelsPerInch, openCalibration } = useScreenCalibration()
  const year = getItemYear(item.date)
  const size = item.widthInches !== undefined && item.heightInches !== undefined
    ? formatScanSize(item.widthInches, item.heightInches)
    : '—'

  return (
    <div className="viewer-footer">
      <span
        aria-label={pixelsPerInch === null
          ? 'True-size zoom unavailable until screen is measured'
          : `Zoom: ${zoomText === '—' ? 'unavailable' : zoomText}. Toggle 100% and fit`}
        className="viewer-zoom"
        onClick={pixelsPerInch === null ? openCalibration : toggleViewerZoom}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            if (pixelsPerInch === null) openCalibration()
            else toggleViewerZoom()
          }
        }}
        role="button"
        tabIndex={0}
      >
        {zoomText}
      </span>
      {measuring ? (
        <>
          <span className="viewer-measurement">
            {measure === null ? 'width × height' : measure === 'unavailable' ? '—' : formatScanSize(measure.width, measure.height)}
          </span>
          <span className="viewer-points">
            {measure === null ? 'pt size' : measure === 'unavailable' ? '—' : `${Math.round(measure.height * 72)} pt`}
          </span>
        </>
      ) : (
        <>
          <span className="viewer-identity">
            <span className="viewer-title">{item.topic}</span>
            <span className="viewer-brand">{item.brand}</span>
          </span>
          <span className="viewer-meta">
            {/^[0-9]{4}s$/.test(item.date)
              ? <span className="viewer-year">{year}</span>
              : <time className="viewer-year" dateTime={item.date}>{year}</time>}
            <span aria-hidden="true" className="viewer-meta-divider">|</span>
            <span className="viewer-type">{item.type ?? ''}</span>
            <span aria-hidden="true" className="viewer-meta-divider">|</span>
            <span className="viewer-size">{size}</span>
          </span>
        </>
      )}
      <span className="viewer-grid-size" aria-label={`Grid square size: ${gridText === '—' ? 'unavailable' : gridText}`}>
        {gridText}
      </span>
    </div>
  )
}

export default ViewerFooter
