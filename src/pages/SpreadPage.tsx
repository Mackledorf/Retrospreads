import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { findItemByRoute, getItemPath } from '../data/items'
import type { ArchiveItem } from '../data/items'
import type { ViewerMeasurement, ViewerMotion } from '../components/DeepZoomViewer'
import ViewerFooter from '../components/ViewerFooter'
import NotFoundPage from './NotFoundPage'

const DeepZoomViewer = lazy(() => import('../components/DeepZoomViewer'))
const MEASURE_MODE_ENABLED = false

type SpreadPageProps = {
  items: ArchiveItem[]
  onZoomChange: (itemId: string | undefined, motion: ViewerMotion | null) => void
}

function SpreadPage({ items, onZoomChange }: SpreadPageProps) {
  const { id } = useParams()
  const navigate = useNavigate()
  const item = findItemByRoute(items, id)
  const itemId = item?.source?.id ?? item?.id
  const sourceItem = item?.source ? items.find((entry) => entry.source?.id === item.source?.id) : item
  const [metrics, setMetrics] = useState<{
    itemId: string | undefined
    zoomPercent: number | null
    gridSquareSize: string
  } | null>(null)
  const [measure, setMeasure] = useState<{
    itemId: string | undefined
    active: boolean
    measurement: ViewerMeasurement
  } | null>(null)
  const handleMetricsChange = useCallback(
    (zoomPercent: number | null, gridSquareSize: string) => {
      setMetrics({ itemId, zoomPercent, gridSquareSize })
    },
    [itemId],
  )
  const handleZoomChange = useCallback(
    (motion: ViewerMotion) => onZoomChange(itemId, motion),
    [itemId, onZoomChange],
  )
  const handleMeasureChange = useCallback(
    (active: boolean, measurement: ViewerMeasurement) => setMeasure({ itemId, active, measurement }),
    [itemId],
  )
  useEffect(() => () => onZoomChange(itemId, null), [itemId, onZoomChange])

  if (!item) {
    return <NotFoundPage />
  }

  if (item.slug && id !== item.slug) {
    return <Navigate to={getItemPath(item)} replace />
  }

  const currentMetrics = metrics?.itemId === itemId ? metrics : null
  const zoomText = currentMetrics?.zoomPercent != null ? `${currentMetrics.zoomPercent}%` : '—'
  const gridText = currentMetrics?.gridSquareSize ?? '—'
  const currentMeasure = measure?.itemId === itemId && measure?.active ? measure : null

  return (
    <section className={`viewer-page${currentMeasure ? ' viewer-page--measuring' : ''}`}>
      <h1 className="visually-hidden">{item.topic}</h1>
      <div className="viewer-layout">
        <Suspense
          fallback={
            <div className="viewer-canvas viewer-canvas--loading" role="status">
              Loading scan
            </div>
          }
        >
          <DeepZoomViewer
            imagePath={item.source ? '' : item.imagePath}
            tileSource={sourceItem?.tileSource}
            tileConfig={sourceItem?.tileConfig}
            widthInches={item.source?.widthInches ?? item.widthInches}
            heightInches={item.source?.heightInches ?? item.heightInches}
            contentRegion={item.source ? undefined : item.contentRegion}
            title={item.topic}
            onMetricsChange={handleMetricsChange}
            onZoomChange={handleZoomChange}
            onMeasureChange={MEASURE_MODE_ENABLED ? handleMeasureChange : undefined}
            regionNavigation={item.source ? {
              activeId: item.id,
              regions: items.filter((entry) => entry.source?.id === item.source?.id)
                .map((entry) => ({ id: entry.id, title: entry.topic, region: entry.source?.region ?? null })),
              onSelect: (selectedId) => {
                const selected = items.find((entry) => entry.id === selectedId)
                if (selected) navigate(getItemPath(selected))
              },
            } : undefined}
          />
        </Suspense>
        <aside aria-label={currentMeasure ? 'Measurements' : 'Scan details'} className="viewer-details">
          <ViewerFooter
            item={item}
            zoomText={zoomText}
            gridText={gridText}
            measure={currentMeasure?.measurement}
            measuring={!!currentMeasure}
          />
        </aside>
      </div>
    </section>
  )
}

export default SpreadPage
