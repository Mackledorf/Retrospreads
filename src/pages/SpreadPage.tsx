import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import type { ArchiveItem } from '../data/items'
import type { ViewerMotion } from '../components/DeepZoomViewer'
import ViewerFooter from '../components/ViewerFooter'
import NotFoundPage from './NotFoundPage'

const DeepZoomViewer = lazy(() => import('../components/DeepZoomViewer'))

type SpreadPageProps = {
  items: ArchiveItem[]
  onZoomChange: (itemId: string | undefined, motion: ViewerMotion | null) => void
}

function SpreadPage({ items, onZoomChange }: SpreadPageProps) {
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
  const handleZoomChange = useCallback(
    (motion: ViewerMotion) => onZoomChange(id, motion),
    [id, onZoomChange],
  )
  useEffect(() => () => onZoomChange(id, null), [id, onZoomChange])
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
            onZoomChange={handleZoomChange}
          />
        </Suspense>
        <aside aria-label="Scan details" className="viewer-details">
          <ViewerFooter item={item} zoomText={zoomText} gridText={gridText} />
        </aside>
      </div>
    </section>
  )
}

export default SpreadPage
