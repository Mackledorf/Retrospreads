import { lazy, Suspense, useCallback, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getItemYear } from '../data/items'
import type { ArchiveItem } from '../data/items'
import NotFoundPage from './NotFoundPage'

const DeepZoomViewer = lazy(() => import('../components/DeepZoomViewer'))

type ItemPageProps = {
  items: ArchiveItem[]
}

function ItemPage({ items }: ItemPageProps) {
  const { id } = useParams()
  const [metrics, setMetrics] = useState<{
    itemId: string | undefined
    zoomPercent: number
    gridSquareSize: string
  } | null>(null)
  const handleMetricsChange = useCallback(
    (zoomPercent: number, gridSquareSize: string) => {
      setMetrics({ itemId: id, zoomPercent, gridSquareSize })
    },
    [id],
  )
  const item = items.find((archiveItem) => archiveItem.id === id)

  if (!item) {
    return <NotFoundPage />
  }

  const currentMetrics = metrics?.itemId === item.id ? metrics : null
  const zoomText = currentMetrics ? `${currentMetrics.zoomPercent}%` : '—'
  const gridText = currentMetrics?.gridSquareSize ?? '—'

  return (
    <section className="viewer-page">
      <h1 className="visually-hidden">{item.title}</h1>
      <div className="viewer-layout">
        <Suspense
          fallback={
            <div className="viewer-canvas viewer-canvas--loading" role="status">
              Loading scan
            </div>
          }
        >
          <DeepZoomViewer
            imagePath={item.imagePath}
            tileSource={item.tileSource}
            tileConfig={item.tileConfig}
            widthInches={item.widthInches}
            heightInches={item.heightInches}
            title={item.title}
            onMetricsChange={handleMetricsChange}
          />
        </Suspense>
        <aside aria-label="Scan details" className="viewer-details">
          <div className="viewer-footer">
            <span
              className="viewer-zoom"
              aria-label={`Zoom: ${currentMetrics ? zoomText : 'unavailable'}`}
            >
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
            <span
              className="viewer-grid-size"
              aria-label={`Grid square size: ${currentMetrics ? gridText : 'unavailable'}`}
            >
              {gridText}
            </span>
          </div>
        </aside>
      </div>
    </section>
  )
}

export default ItemPage
