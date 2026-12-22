import { formatScanSize, getItemYear } from '../data/items'
import type { ArchiveItem } from '../data/items'
import type { ViewerMeasurement } from './DeepZoomViewer'
import { toggleViewerZoom } from './viewerGeometry'
import { useScreenCalibration } from './screenCalibrationContext'

type ViewerFooterProps = {
  item: ArchiveItem
  zoomText: string
  gridText: string
  measuring?: boolean
  measure?: ViewerMeasurement
}

function ViewerFooter({ item, zoomText, gridText, measuring = false, measure = null }: ViewerFooterProps) {
  const { pixelsPerInch, openCalibration } = useScreenCalibration()
  return (
    <div className="viewer-footer">
      <span
        aria-label={pixelsPerInch === null ? 'Measure screen for true-size zoom' : `Zoom: ${zoomText === '—' ? 'unavailable' : zoomText}. Toggle 100% and fit`}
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
      <button className="viewer-calibrate" onClick={openCalibration} type="button">Measure screen</button>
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
          <span className="viewer-brand">{item.brand}</span>
          {/^[0-9]{4}s$/.test(item.date)
            ? <span>{getItemYear(item.date)}</span>
            : <time dateTime={item.date}>{getItemYear(item.date)}</time>}
          <span className="viewer-type">{item.type ?? ''}</span>
          <span className="viewer-size">
            {item.widthInches !== undefined && item.heightInches !== undefined
              ? formatScanSize(item.widthInches, item.heightInches)
              : '—'}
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
