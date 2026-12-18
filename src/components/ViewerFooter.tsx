import { getItemYear } from '../data/items'
import type { ArchiveItem } from '../data/items'

type ViewerFooterProps = {
  item: ArchiveItem
  zoomText: string
  gridText: string
}

function ViewerFooter({ item, zoomText, gridText }: ViewerFooterProps) {
  return (
    <div className="viewer-footer">
      <span className="viewer-zoom" aria-label={`Zoom: ${zoomText === '—' ? 'unavailable' : zoomText}`}>
        {zoomText}
      </span>
      <time dateTime={item.date}>{getItemYear(item.date)}</time>
      <span className="viewer-size">
        {item.widthInches !== undefined && item.heightInches !== undefined
          ? `${item.widthInches.toFixed(2)} × ${item.heightInches.toFixed(2)} in`
          : '—'}
      </span>
      <span className="viewer-type">{item.type ?? ''}</span>
      <span className="viewer-tags">{item.tags.join(', ')}</span>
      <span className="viewer-grid-size" aria-label={`Grid square size: ${gridText === '—' ? 'unavailable' : gridText}`}>
        {gridText}
      </span>
    </div>
  )
}

export default ViewerFooter
