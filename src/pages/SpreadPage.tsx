import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { findItemByRoute, getItemPath } from '../data/items'
import type { ArchiveItem } from '../data/items'
import type { ViewerMeasurement, ViewerMotion } from '../components/DeepZoomViewer'
import ViewerFooter from '../components/ViewerFooter'
import Icon from '../components/Icon'
import { useMobileScreen } from '../components/useMobileScreen'
import NotFoundPage from './NotFoundPage'

const DeepZoomViewer = lazy(() => import('../components/DeepZoomViewer'))
const MEASURE_MODE_ENABLED = false

type SpreadPageProps = {
  items: ArchiveItem[]
  mobileFullscreen: boolean
  onMobileFullscreenChange: (fullscreen: boolean) => void
  onZoomChange: (itemId: string | undefined, motion: ViewerMotion | null) => void
}

function SpreadPage({ items, mobileFullscreen, onMobileFullscreenChange, onZoomChange }: SpreadPageProps) {
  const { id } = useParams()
  const navigate = useNavigate()
  const mobile = useMobileScreen()
  const item = findItemByRoute(items, id)
  const itemId = item?.source?.id ?? item?.id
  const sourceId = item?.source?.id
  const sourceItem = useMemo(
    () => sourceId ? items.find((entry) => entry.source?.id === sourceId) : item,
    [item, items, sourceId],
  )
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
  const [rotated, setRotated] = useState(false)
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
  const regionNavigation = useMemo(() => {
    if (!item?.source) return undefined

    return {
      activeId: item.id,
      regions: items.filter((entry) => entry.source?.id === item.source?.id)
        .map((entry) => ({
          id: entry.id,
          title: entry.topic,
          region: entry.source?.region ?? null,
        })),
      onSelect: (selectedId: string) => {
        const selected = items.find((entry) => entry.id === selectedId)
        if (selected) navigate(getItemPath(selected))
      },
    }
  }, [item, items, navigate])
  useEffect(() => () => onZoomChange(itemId, null), [itemId, onZoomChange])
  useEffect(() => {
    onMobileFullscreenChange(false)
    return () => onMobileFullscreenChange(false)
  }, [itemId, onMobileFullscreenChange])
  useEffect(() => setRotated(false), [itemId])
  useEffect(() => {
    if (!mobile) setRotated(false)
  }, [mobile])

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
            regionNavigation={regionNavigation}
            rotationOffset={mobile && rotated ? 90 : 0}
          />
        </Suspense>
        <button
          aria-label={rotated ? 'Restore original orientation' : 'Rotate scan'}
          aria-pressed={rotated}
          className="button button--quiet button--icon viewer-rotate"
          onClick={() => setRotated((current) => !current)}
          type="button"
        >
          <Icon name={rotated ? 'rotate-clockwise' : 'rotate-counterclockwise'} />
        </button>
        <button
          aria-label={mobileFullscreen ? 'Exit fullscreen viewer' : 'Open fullscreen viewer'}
          aria-pressed={mobileFullscreen}
          className="button button--quiet button--icon viewer-fullscreen"
          onClick={() => onMobileFullscreenChange(!mobileFullscreen)}
          type="button"
        >
          <Icon name={mobileFullscreen ? 'fullscreen-exit' : 'fullscreen'} />
        </button>
        <aside
          aria-label={currentMeasure ? 'Measurements' : 'Scan details'}
          className="viewer-details"
        >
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
