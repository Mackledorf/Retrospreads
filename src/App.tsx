import { useCallback, useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import PageLayout from './components/PageLayout'
import SpreadsPage from './pages/SpreadsPage'
import SpreadPage from './pages/SpreadPage'
import NotFoundPage from './pages/NotFoundPage'
import UploadPage from './pages/UploadPage'
import { isArchiveItemList } from './data/items'
import type { ArchiveItem } from './data/items'
import type { ViewerMotion } from './components/DeepZoomViewer'

function App() {
  const [items, setItems] = useState<ArchiveItem[] | null>(null)
  const [itemsError, setItemsError] = useState<string | null>(null)
  const [viewerMotion, setViewerMotion] = useState<{ itemId: string; motion: ViewerMotion } | null>(null)
  const handleViewerZoomChange = useCallback(
    (itemId: string | undefined, motion: ViewerMotion | null) => {
      if (!itemId) return
      setViewerMotion((current) =>
        motion ? { itemId, motion } : current?.itemId === itemId ? null : current,
      )
    },
    [],
  )

  useEffect(() => {
    let active = true

    async function loadItems() {
      try {
        const response = await fetch('/items.json', { cache: 'no-store' })
        if (!response.ok) {
          throw new Error(`Archive data request failed (${response.status}).`)
        }

        const data: unknown = await response.json()
        if (!isArchiveItemList(data)) {
          throw new Error('Archive data is invalid.')
        }

        if (active) {
          setItems(data)
        }
      } catch (error) {
        if (active) {
          setItemsError(
            error instanceof Error
              ? error.message
              : 'Archive data could not be loaded.',
          )
        }
      }
    }

    void loadItems()
    return () => {
      active = false
    }
  }, [])

  return (
    <PageLayout items={items} viewerMotion={viewerMotion}>
      {itemsError ? (
        <p role="alert">{itemsError}</p>
      ) : items === null ? (
        <p role="status">Loading archive.</p>
      ) : (
        <Routes>
          <Route path="/" element={<Navigate to="/spreads" replace />} />
          <Route path="/spreads" element={<SpreadsPage items={items} />} />
          <Route path="/spreads/:id" element={<SpreadPage items={items} onZoomChange={handleViewerZoomChange} />} />
          <Route
            path="/upload"
            element={
              <UploadPage
                onSaved={(item) =>
                  setItems((currentItems) =>
                    currentItems
                      ? [...currentItems, item]
                      : [item],
                  )
                }
              />
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      )}
    </PageLayout>
  )
}

export default App
