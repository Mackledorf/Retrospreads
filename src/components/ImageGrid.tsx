import { Link } from 'react-router-dom'
import { EXPLORER_FIELDS, getExplorerValue, getItemPath, isNearSquareImage } from '../data/items'
import type { ArchiveItem, ExplorerField, ExplorerFilter, ExplorerSort } from '../data/items'
import type { GalleryColumns } from '../data/explorerSettings'
import Card from './Card'

type ImageGridProps = {
  items: ArchiveItem[]
  view: 'gallery' | 'list'
  columns: GalleryColumns
  rowSize: 'small' | 'medium' | 'large' | 'larger'
  sort: ExplorerSort | null
  filters: ExplorerFilter[]
  onSort: (field: ExplorerField) => void
  onFilter: (filter: ExplorerFilter) => void
}

function GalleryRow({ items, columns }: { items: ArchiveItem[]; columns: GalleryColumns }) {
  return (
    <div className="image-grid__gallery-row" style={{ gridColumn: `span ${items.length}` }}>
      {items.map((item) => (
        <Card key={item.id}>
          <Link className="scan-card__link" to={getItemPath(item)}>
            <img
              alt={item.topic}
              className="scan-card__image"
              loading="lazy"
              onLoad={(event) => {
                const image = event.currentTarget
                const region = item.source?.region
                const width = region?.width ?? item.cropWidth
                const height = region?.height ?? item.cropHeight
                const hasDimensions = width !== undefined && height !== undefined &&
                  Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
                image.classList.toggle('scan-card__image--near-square', isNearSquareImage(
                  hasDimensions ? width : image.naturalWidth,
                  hasDimensions ? height : image.naturalHeight,
                ))
              }}
              src={item.imagePath}
              srcSet={item.thumbnailVariants?.map(({ src, width }) => `${src} ${width}w`).join(', ')}
              sizes={`${100 / columns}vw`}
            />
          </Link>
        </Card>
      ))}
    </div>
  )
}

function ImageGrid({ items, view, columns, rowSize, sort, filters, onSort, onFilter }: ImageGridProps) {
  const className = [
    'image-grid',
    `image-grid--${view}`,
    `image-grid--columns-${columns}`,
    `image-grid--row-size-${rowSize}`,
    ...(view === 'list' && filters.length > 0 ? ['image-grid--filtered'] : []),
  ].join(' ')

  return (
    <div className={className}>
      {view === 'list' && (
        <div className="image-grid__header">
          {EXPLORER_FIELDS.map((field) => (
            <button
              aria-label={`Sort by ${field}${sort?.field === field ? `, ${sort.direction}` : ''}`}
              className={`image-grid__sort${filters.some((filter) => filter.field === field) ? ' image-grid__sort--filtered' : ''}`}
              key={field}
              onClick={() => onSort(field)}
              type="button"
            >
              {field[0].toUpperCase() + field.slice(1)}
              {sort?.field === field && (
                <span aria-hidden="true" className={`image-grid__triangle image-grid__triangle--${sort.direction}`} />
              )}
            </button>
          ))}
        </div>
      )}
      {view === 'gallery'
        ? Array.from({ length: Math.ceil(items.length / columns) }, (_, index) =>
          items.slice(index * columns, (index + 1) * columns),
        ).map((row) => (
          <GalleryRow columns={columns} items={row} key={row[0].id} />
        ))
        : items.map((item) => (
          <Card key={item.id}>
            <div className="scan-card__row">
              <h2 className="scan-card__title">
                <Link className="scan-card__link" to={getItemPath(item)}>{item.topic}</Link>
              </h2>
              {(['brand', 'year', 'type', 'size'] as const).map((field) => {
                const value = getExplorerValue(item, field)
                return value ? (
                  <button
                    aria-label={`Filter ${field}: ${value}`}
                    aria-pressed={filters.some((filter) => filter.field === field && filter.value === value)}
                    className="scan-card__filter"
                    key={field}
                    onClick={() => onFilter({ field, value })}
                    type="button"
                  >
                    {field === 'year' && !/^[0-9]{4}s$/.test(item.date) ? <time dateTime={item.date}>{value}</time> : value}
                  </button>
                ) : <span key={field} />
              })}
            </div>
          </Card>
        ))}
    </div>
  )
}

export default ImageGrid
