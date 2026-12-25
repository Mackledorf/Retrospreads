import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import PageLayout from './components/PageLayout'
import SpreadsPage from './pages/SpreadsPage'
import SpreadPage from './pages/SpreadPage'
import NotFoundPage from './pages/NotFoundPage'
import UploadPage from './pages/UploadPage'
import { parseArchiveItems, shuffleExplorerItems } from './data/items'
import type { ArchiveItem } from './data/items'
import { readExplorerSettings, STORAGE_KEY } from './data/explorerSettings'
import type { ViewerMotion } from './components/DeepZoomViewer'

const SpreadmakerPage = import.meta.env.DEV
  ? lazy(() => import('./pages/SpreadmakerPage'))
  : null

function App() {
  const { pathname } = useLocation()
  const [initialSettings] = useState(readExplorerSettings)
  const [settings, setSettings] = useState(initialSettings.settings)
  const [settingsError, setSettingsError] = useState(initialSettings.error)
  const lastSavedSettingsRef = useRef(settings)
  const [items, setItems] = useState<ArchiveItem[] | null>(null)
  const mobileItems = useMemo(() => items === null ? null : shuffleExplorerItems(items), [items])
  const [itemsError, setItemsError] = useState<string | null>(null)
  const [deleteMode, setDeleteMode] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [sourceMode, setSourceMode] = useState(false)
  const [mapMode, setMapMode] = useState(false)
  const [deleteDisabled, setDeleteDisabled] = useState(false)
  const [mobileViewerFullscreen, setMobileViewerFullscreen] = useState(false)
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
    if (lastSavedSettingsRef.current === settings) return

    lastSavedSettingsRef.current = settings
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
      setSettingsError(null)
    } catch {
      setSettingsError('Explorer preferences could not be saved.')
    }
  }, [settings])

  useEffect(() => {
    let active = true

    async function loadItems() {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}items.json`, { cache: 'no-store' })
        if (!response.ok) {
          throw new Error(`Archive data request failed (${response.status}).`)
        }

        const base = import.meta.env.BASE_URL
        const withBase = (path: string) => (path.startsWith('/') ? `${base}${path.slice(1)}` : path)
        const data = parseArchiveItems(await response.json()).map((item) => ({
          ...item,
          imagePath: withBase(item.imagePath),
          thumbnailVariants: item.thumbnailVariants?.map((variant) => ({ ...variant, src: withBase(variant.src) })),
        }))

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

  if (import.meta.env.DEV && pathname === '/spreadmaker' && SpreadmakerPage) {
    return (
      <Suspense fallback={<p role="status">Loading Spreadmaker.</p>}>
        <Routes>
          <Route path="/spreadmaker" element={<SpreadmakerPage />} />
        </Routes>
      </Suspense>
    )
  }

  return (
    <PageLayout
      deleteDisabled={deleteDisabled}
      deleteMode={deleteMode}
      editMode={editMode}
      mapMode={mapMode}
      sourceMode={sourceMode}
      items={items}
      onToggleDelete={() => {
        setEditMode(false)
        setSourceMode(false)
        setMapMode(false)
        setDeleteMode((active) => !active)
      }}
      onToggleEdit={() => {
        setDeleteMode(false)
        setSourceMode(false)
        setMapMode(false)
        setEditMode((active) => !active)
      }}
      onToggleSource={() => {
        setDeleteMode(false)
        setEditMode(false)
        setMapMode(false)
        setSourceMode((active) => !active)
      }}
      onToggleMap={() => {
        setDeleteMode(false)
        setEditMode(false)
        setSourceMode(false)
        setMapMode((active) => !active)
      }}
      viewerMotion={viewerMotion}
      mobileViewerFullscreen={mobileViewerFullscreen}
    >
      {itemsError ? (
        <p role="alert">{itemsError}</p>
      ) : items === null ? (
        <p role="status">Loading archive.</p>
      ) : (
        <Routes>
          <Route path="/" element={<Navigate to="/spreads" replace />} />
          <Route path="/index.html" element={<Navigate to="/spreads" replace />} />
          <Route path="/spreads" element={<SpreadsPage items={items} mobileItems={mobileItems ?? items} settings={settings} settingsError={settingsError} setSettings={setSettings} />} />
          <Route
            path="/spreads/:id"
            element={
              <SpreadPage
                items={items}
                mobileFullscreen={mobileViewerFullscreen}
                onMobileFullscreenChange={setMobileViewerFullscreen}
                onZoomChange={handleViewerZoomChange}
              />
            }
          />
          {import.meta.env.DEV && (
            <Route
              path="/upload"
              element={
                <UploadPage
                  deleteMode={deleteMode}
                  editMode={editMode}
                  mapMode={mapMode}
                  sourceMode={sourceMode}
                  items={items}
                  rowSize={settings.rowSize}
                  settingsError={settingsError}
                  onDeleteModeChange={setDeleteMode}
                  onEditModeChange={setEditMode}
                  onSourceModeChange={setSourceMode}
                  onDeleteDisabledChange={setDeleteDisabled}
                  onDeleted={(id) =>
                    setItems((currentItems) => currentItems?.filter((item) => item.id !== id) ?? null)
                  }
                  onEdited={(updated) =>
                    setItems((currentItems) =>
                      currentItems?.map((item) => updated.find((entry) => entry.id === item.id) ?? item) ?? null,
                    )
                  }
                  onSaved={(savedItems) =>
                    setItems((currentItems) =>
                      currentItems
                        ? [...currentItems, ...savedItems]
                        : savedItems,
                    )
                  }
                />
              }
            />
          )}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      )}
    </PageLayout>
  )
}

export default App
