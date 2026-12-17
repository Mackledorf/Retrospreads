import { Link } from 'react-router-dom'
import { getItemYear } from '../data/items'
import type { ArchiveItem } from '../data/items'
import Card from './Card'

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
          <Link className="scan-card__link" to={`/items/${item.id}`}>
            {view === 'gallery' && (
              <img
                alt={item.title}
                className="scan-card__image"
                loading="lazy"
                src={item.imagePath}
              />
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
