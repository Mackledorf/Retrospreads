import { Link } from 'react-router-dom'
import { CSS_PIXELS_PER_INCH, DEFAULT_IMAGE_DPI, getItemYear } from '../data/items'
import type { ArchiveItem } from '../data/items'
import Card from './Card'
import ViewerFooter from './ViewerFooter'

type ImageGridProps = {
  items: ArchiveItem[]
  view: 'gallery' | 'list'
  columns: 1 | 2 | 3 | 4
  rowSize: 'small' | 'medium' | 'large' | 'larger'
}

function ImageGrid({ items, view, columns, rowSize }: ImageGridProps) {
  const className = [
    'image-grid',
    `image-grid--${view}`,
    `image-grid--columns-${columns}`,
    `image-grid--row-size-${rowSize}`,
  ].join(' ')

  return (
    <div className={className}>
      {view === 'list' && (
        <div className="image-grid__header">
          <span>Title</span>
          <span>Year</span>
          <span>Size</span>
          <span>Type</span>
          <span>Tags</span>
        </div>
      )}
      {items.map((item) => (
        <Card key={item.id}>
          <Link className="scan-card__link" to={`/spreads/${item.id}`}>
            {view === 'gallery' && (
              <div className={columns === 1 ? 'scan-card__viewer-frame' : undefined}>
                <img
                  alt={item.title}
                  className="scan-card__image"
                  loading="lazy"
                  src={item.imagePath}
                  srcSet={item.thumbnailVariants?.map(({ src, width }) => `${src} ${width}w`).join(', ')}
                  sizes={`${100 / columns}vw`}
                  style={columns === 1 ? {
                    maxWidth: item.widthInches
                      ? `${item.widthInches * CSS_PIXELS_PER_INCH}px`
                      : item.tileConfig && !item.heightInches
                        ? `${item.tileConfig.width * CSS_PIXELS_PER_INCH / DEFAULT_IMAGE_DPI}px`
                        : undefined,
                    maxHeight: item.heightInches
                      ? `${item.heightInches * CSS_PIXELS_PER_INCH}px`
                      : item.tileConfig && !item.widthInches
                        ? `${item.tileConfig.height * CSS_PIXELS_PER_INCH / DEFAULT_IMAGE_DPI}px`
                        : undefined,
                  } : undefined}
                />
                {columns === 1 && (
                  <div aria-hidden="true" className="viewer-details scan-card__viewer-spacer">
                    <ViewerFooter item={item} zoomText="100%" gridText="1.0 in" />
                  </div>
                )}
              </div>
            )}
            {view === 'list' && (
              <div className="scan-card__body">
                <h2 className="scan-card__title">{item.title}</h2>
                <time className="scan-card__date" dateTime={item.date}>
                  {getItemYear(item.date)}
                </time>
                <span className="scan-card__size">
                  {item.widthInches !== undefined &&
                  item.heightInches !== undefined
                    ? `${item.widthInches.toFixed(2)} × ${item.heightInches.toFixed(2)} in`
                    : '—'}
                </span>
                <span className="scan-card__type">{item.type ?? ''}</span>
                <span className="scan-card__tags">{item.tags.join(', ')}</span>
              </div>
            )}
          </Link>
        </Card>
      ))}
    </div>
  )
}

export default ImageGrid
