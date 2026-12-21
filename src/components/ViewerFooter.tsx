import { formatScanSize, getItemYear } from '../data/items'
import type { ArchiveItem } from '../data/items'
import type { ViewerMeasurement } from './DeepZoomViewer'

type ViewerFooterProps = {
  item: ArchiveItem
  zoomText: string
  gridText: string
  measuring?: boolean
  measure?: ViewerMeasurement
}

function ViewerFooter({ item, zoomText, gridText, measuring = false, measure = null }: ViewerFooterProps) {
  return (
    <div className="viewer-footer">
      <span className="viewer-zoom" aria-label={`Zoom: ${zoomText === '—' ? 'unavailable' : zoomText}`}>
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
          <span className="viewer-brand">{item.brand}</span>
          <time dateTime={item.date}>{getItemYear(item.date)}</time>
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
