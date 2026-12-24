import { Link } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { distributeGalleryItems, EXPLORER_FIELDS, getExplorerValue, getGalleryAspectRatio, getItemPath } from '../data/items'
import type { ArchiveItem, ExplorerField, ExplorerFilter, ExplorerSort } from '../data/items'
import type { GalleryColumns } from '../data/explorerSettings'
import Card from './Card'
import { useMobileScreen } from './useMobileScreen'

type ImageGridProps = {
  items: ArchiveItem[]
  view: 'gallery' | 'list'
  columns: GalleryColumns
  rowSize: 'small' | 'medium' | 'large' | 'larger'
  sort: ExplorerSort | null
  filters: ExplorerFilter[]
  onSort: (field: ExplorerField) => void
  onFilter: (filter: ExplorerFilter) => void
  columnItems: ArchiveItem[]
}

function GalleryCard({ item, columns, onImageSize }: {
  item: ArchiveItem
  columns: GalleryColumns
  onImageSize: (path: string, ratio: number) => void
}) {
  const ratio = getGalleryAspectRatio(item)
  return (
    <Card key={item.id}>
      <Link className="scan-card__link" to={getItemPath(item)}>
        <img
          alt={item.topic}
          className="scan-card__image"
          loading="lazy"
          onLoad={ratio === null ? (event) => {
            const image = event.currentTarget
            if (image.naturalWidth > 0 && image.naturalHeight > 0) {
              onImageSize(item.imagePath, image.naturalHeight / image.naturalWidth)
            }
          } : undefined}
          src={item.imagePath}
          srcSet={item.thumbnailVariants?.map(({ src, width }) => `${src} ${width}w`).join(', ')}
          sizes={`${100 / columns}vw`}
          style={ratio === null ? undefined : { aspectRatio: `auto 1 / ${ratio}` }}
        />
      </Link>
    </Card>
  )
}

function ImageGrid({ items, view, columns, rowSize, sort, filters, onSort, onFilter, columnItems }: ImageGridProps) {
  const mobile = useMobileScreen()
  const gridRef = useRef<HTMLDivElement>(null)
  const [gridSize, setGridSize] = useState({ width: 0, columnGap: 0, rowGap: 0 })
  const [imageRatios, setImageRatios] = useState<ReadonlyMap<string, number>>(() => new Map())

  useEffect(() => {
    const grid = gridRef.current
    if (!grid || view !== 'gallery') return

    const observer = new ResizeObserver(([entry]) => {
      const style = window.getComputedStyle(grid)
      const next = {
        width: entry.contentRect.width,
        columnGap: parseFloat(style.columnGap) || 0,
        rowGap: parseFloat(style.rowGap) || 0,
      }
      setGridSize((current) =>
        current.width === next.width && current.columnGap === next.columnGap && current.rowGap === next.rowGap
          ? current : next,
      )
    })
    observer.observe(grid)
    return () => observer.disconnect()
  }, [view])

  function rememberImageSize(path: string, ratio: number) {
    setImageRatios((current) => {
      if (current.get(path) === ratio) return current
      return new Map(current).set(path, ratio)
    })
  }

  const columnWidth = Math.max(1, (gridSize.width - gridSize.columnGap * (columns - 1)) / columns)
  const galleryItems = view === 'gallery'
    ? distributeGalleryItems(items, columns, columnWidth, gridSize.rowGap, imageRatios)
    : []
  const fields = mobile
    ? EXPLORER_FIELDS.filter((field) => field !== 'size' && field !== 'type')
    : EXPLORER_FIELDS
  const longestYear = Math.max(4, ...columnItems.map((item) => getExplorerValue(item, 'year').length))
  const longestType = Math.max(4, ...columnItems.map((item) => getExplorerValue(item, 'type').length))
  const mobileColumnWidths = {
    '--mobile-year-width': `calc(var(--font-size-small) * ${longestYear * 0.556})`,
    '--mobile-type-width': `calc(var(--font-size-small) * ${longestType * 0.556})`,
  } as CSSProperties
  const className = [
    'image-grid',
    `image-grid--${view}`,
    `image-grid--columns-${columns}`,
    `image-grid--row-size-${rowSize}`,
    ...(view === 'list' && filters.length > 0 ? ['image-grid--filtered'] : []),
  ].join(' ')

  return (
    <div className={className} ref={gridRef} style={mobile ? mobileColumnWidths : undefined}>
      {view === 'list' && (
        <div className="image-grid__header">
          {fields.map((field) => (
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
        ? galleryItems.map((column, columnIndex) => (
            <div className="image-grid__gallery-column" key={columnIndex}>
              {column.map((item) => <GalleryCard columns={columns} item={item} key={item.id} onImageSize={rememberImageSize} />)}
            </div>
          ))
        : items.map((item) => (
          <Card key={item.id}>
            <div className="scan-card__row">
              <h2 className="scan-card__title">
                <Link className="scan-card__link" to={getItemPath(item)}>{item.topic}</Link>
              </h2>
              {((mobile
                ? ['brand', 'year']
                : ['brand', 'year', 'type', 'size']) as Exclude<ExplorerField, 'topic'>[]).map((field) => {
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
