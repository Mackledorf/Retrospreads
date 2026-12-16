import { useEffect, useRef, useState } from 'react'
import Button from '../components/Button'
import FormInput from '../components/FormInput'
import ImageGrid from '../components/ImageGrid'
import { items } from '../data/items'

type ExplorerView = 'gallery' | 'list'
type ColumnCount = 1 | 2 | 3 | 4
type RowSize = 'small' | 'medium' | 'large'

type ExplorerSettings = {
  view: ExplorerView
  columns: ColumnCount
  rowSize: RowSize
}

type SettingsResult = {
  settings: ExplorerSettings
  error: string | null
}

const STORAGE_KEY = 'retrospreads.explorer.settings'
const BATCH_SIZE = 12
const DEFAULT_SETTINGS: ExplorerSettings = {
  view: 'gallery',
  columns: 3,
  rowSize: 'medium',
}

function isExplorerSettings(value: unknown): value is ExplorerSettings {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  return (
    'view' in value &&
    (value.view === 'gallery' || value.view === 'list') &&
    'columns' in value &&
    (value.columns === 1 ||
      value.columns === 2 ||
      value.columns === 3 ||
      value.columns === 4) &&
    'rowSize' in value &&
    (value.rowSize === 'small' ||
      value.rowSize === 'medium' ||
      value.rowSize === 'large')
  )
}

function readSettings(): SettingsResult {
  let storedSettings: string | null

  try {
    storedSettings = window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return {
      settings: DEFAULT_SETTINGS,
      error: 'Explorer preferences could not be loaded or saved.',
    }
  }

  if (storedSettings === null) {
    return { settings: DEFAULT_SETTINGS, error: null }
  }

  let parsedSettings: unknown

  try {
    parsedSettings = JSON.parse(storedSettings)
  } catch {
    return {
      settings: DEFAULT_SETTINGS,
      error: 'Saved Explorer preferences are invalid.',
    }
  }

  if (!isExplorerSettings(parsedSettings)) {
    return {
      settings: DEFAULT_SETTINGS,
      error: 'Saved Explorer preferences are invalid.',
    }
  }

  return { settings: parsedSettings, error: null }
}

function isColumnCount(value: number): value is ColumnCount {
  return value === 1 || value === 2 || value === 3 || value === 4
}

function isRowSize(value: string): value is RowSize {
  return value === 'small' || value === 'medium' || value === 'large'
}

function BrowsePage() {
  const [initialSettings] = useState(readSettings)
  const [settings, setSettings] = useState(initialSettings.settings)
  const [settingsError, setSettingsError] = useState(initialSettings.error)
  const [searchQuery, setSearchQuery] = useState('')
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const lastSavedSettingsRef = useRef(settings)

  const matchingItems = items.filter((item) => {
    const query = searchQuery.trim().toLocaleLowerCase()
    return (
      query === '' ||
      item.tags.some((tag) => tag.toLocaleLowerCase().includes(query))
    )
  })

  useEffect(() => {
    if (lastSavedSettingsRef.current === settings) {
      return
    }

    lastSavedSettingsRef.current = settings
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
      setSettingsError(null)
    } catch {
      setSettingsError('Explorer preferences could not be saved.')
    }
  }, [settings])

  useEffect(() => {
    setVisibleCount(BATCH_SIZE)
  }, [searchQuery])

  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || visibleCount >= matchingItems.length) {
      return
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisibleCount((currentCount) =>
          Math.min(currentCount + BATCH_SIZE, matchingItems.length),
        )
      }
    })

    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [matchingItems.length, visibleCount])

  function updateSettings<Key extends keyof ExplorerSettings>(
    key: Key,
    value: ExplorerSettings[Key],
  ) {
    setSettings((currentSettings) => ({
      ...currentSettings,
      [key]: value,
    }))
  }

  const loadedItems = matchingItems.slice(0, visibleCount)

  return (
    <section aria-label="Explorer" className="explorer">
      <section className="page-heading">
        <h1>Explorer</h1>
      </section>
      <div className="explorer-toolbar">
        <FormInput
          autoComplete="off"
          id="tag-search"
          label="Search tags"
          onChange={(event) => setSearchQuery(event.target.value)}
          type="search"
          value={searchQuery}
        />
        <div className="explorer-field">
          <span id="view-label">View</span>
          <div aria-labelledby="view-label" className="explorer-view-control" role="group">
            <Button
              aria-pressed={settings.view === 'gallery'}
              onClick={() => updateSettings('view', 'gallery')}
              variant={settings.view === 'gallery' ? 'primary' : 'quiet'}
            >
              Gallery
            </Button>
            <Button
              aria-pressed={settings.view === 'list'}
              onClick={() => updateSettings('view', 'list')}
              variant={settings.view === 'list' ? 'primary' : 'quiet'}
            >
              List
            </Button>
          </div>
        </div>
        {settings.view === 'gallery' ? (
          <label className="explorer-field" htmlFor="column-count">
            Columns
            <select
              id="column-count"
              onChange={(event) => {
                const count = Number(event.target.value)
                if (isColumnCount(count)) {
                  updateSettings('columns', count)
                }
              }}
              value={settings.columns}
            >
              {[1, 2, 3, 4].map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="explorer-field" htmlFor="row-size">
            Row size
            <select
              id="row-size"
              onChange={(event) => {
                if (isRowSize(event.target.value)) {
                  updateSettings('rowSize', event.target.value)
                }
              }}
              value={settings.rowSize}
            >
              <option value="small">Small</option>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
            </select>
          </label>
        )}
      </div>
      {settingsError && (
        <p className="explorer-error" role="alert">
          {settingsError}
        </p>
      )}
      {matchingItems.length === 0 ? (
        <p className="explorer-empty">No results.</p>
      ) : (
        <>
          <ImageGrid
            columns={settings.columns}
            items={loadedItems}
            rowSize={settings.rowSize}
            view={settings.view}
          />
          {visibleCount < matchingItems.length && (
            <div aria-hidden="true" className="explorer-sentinel" ref={sentinelRef} />
          )}
        </>
      )}
    </section>
  )
}

export default BrowsePage
