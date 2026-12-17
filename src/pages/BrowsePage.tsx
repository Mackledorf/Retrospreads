import { useEffect, useRef, useState } from 'react'
import Button from '../components/Button'
import Icon from '../components/Icon'
import type { IconName } from '../components/Icon'
import ImageGrid from '../components/ImageGrid'
import type { ArchiveItem } from '../data/items'

type ExplorerView = 'gallery' | 'list'
type ColumnCount = 1 | 2 | 3 | 4
type RowSize = 'small' | 'medium' | 'large' | 'larger'

type ExplorerSettings = {
  view: ExplorerView
  columns: ColumnCount
  rowSize: RowSize
}

type SettingsResult = {
  settings: ExplorerSettings
  error: string | null
}

type ExplorerReturnState = {
  searchQuery: string
  visibleCount: number
  scrollY: number
}

type ReturnStateResult = {
  state: ExplorerReturnState
  error: string | null
}

const STORAGE_KEY = 'retrospreads.explorer.settings'
const RETURN_STATE_KEY = 'retrospreads.explorer.return'
const BATCH_SIZE = 12
const DEFAULT_SETTINGS: ExplorerSettings = {
  view: 'gallery',
  columns: 3,
  rowSize: 'medium',
}
const DEFAULT_RETURN_STATE: ExplorerReturnState = {
  searchQuery: '',
  visibleCount: BATCH_SIZE,
  scrollY: 0,
}
const COLUMN_ICONS: Record<ColumnCount, IconName> = {
  1: 'columns-1',
  2: 'columns-2',
  3: 'columns-3',
  4: 'columns-4',
}
const ROW_SIZE_LABELS: Record<RowSize, string> = {
  small: '1x',
  medium: '1.5x',
  large: '2x',
  larger: '3x',
}
const ROW_SIZE_ICONS: Record<RowSize, IconName> = {
  small: 'rows-small',
  medium: 'rows-medium',
  large: 'rows-large',
  larger: 'rows-larger',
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
      value.rowSize === 'large' ||
      value.rowSize === 'larger')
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

function isExplorerReturnState(
  value: unknown,
  itemCount: number,
): value is ExplorerReturnState {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  return (
    'searchQuery' in value &&
    typeof value.searchQuery === 'string' &&
    'visibleCount' in value &&
    typeof value.visibleCount === 'number' &&
    Number.isInteger(value.visibleCount) &&
    value.visibleCount > 0 &&
    value.visibleCount <= itemCount &&
    'scrollY' in value &&
    typeof value.scrollY === 'number' &&
    Number.isFinite(value.scrollY) &&
    value.scrollY >= 0
  )
}

function readReturnState(itemCount: number): ReturnStateResult {
  let storedState: string | null

  try {
    storedState = window.sessionStorage.getItem(RETURN_STATE_KEY)
  } catch {
    return {
      state: DEFAULT_RETURN_STATE,
      error: 'Explorer position could not be restored.',
    }
  }

  if (storedState === null) {
    return { state: DEFAULT_RETURN_STATE, error: null }
  }

  let parsedState: unknown

  try {
    parsedState = JSON.parse(storedState)
  } catch {
    return {
      state: DEFAULT_RETURN_STATE,
      error: 'Saved Explorer position is invalid.',
    }
  }

  if (!isExplorerReturnState(parsedState, itemCount)) {
    return {
      state: DEFAULT_RETURN_STATE,
      error: 'Saved Explorer position is invalid.',
    }
  }

  return { state: parsedState, error: null }
}

type BrowsePageProps = {
  items: ArchiveItem[]
}

function BrowsePage({ items }: BrowsePageProps) {
  const [initialSettings] = useState(readSettings)
  const [initialReturnState] = useState(() => readReturnState(items.length))
  const [settings, setSettings] = useState(initialSettings.settings)
  const [settingsError, setSettingsError] = useState(initialSettings.error)
  const [searchQuery, setSearchQuery] = useState(
    initialReturnState.state.searchQuery,
  )
  const [visibleCount, setVisibleCount] = useState(
    initialReturnState.state.visibleCount,
  )
  const [returnStateError] = useState(initialReturnState.error)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const lastSavedSettingsRef = useRef(settings)
  const previousSearchQueryRef = useRef(searchQuery)
  const scrollYRef = useRef(initialReturnState.state.scrollY)
  const returnStateRef = useRef({ searchQuery, visibleCount })
  returnStateRef.current = { searchQuery, visibleCount }

  const matchingItems = items.filter((item) => {
    const query = searchQuery.trim().toLowerCase()
    return (
      query === '' ||
      item.tags.some((tag) => tag.toLowerCase().includes(query))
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
    const scrollY = initialReturnState.state.scrollY
    if (scrollY === 0) {
      return
    }

    const frame = window.requestAnimationFrame(() => {
      window.scrollTo(0, scrollY)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [initialReturnState.state.scrollY])

  useEffect(() => {
    const updateScrollPosition = () => {
      scrollYRef.current = window.scrollY
    }

    window.addEventListener('scroll', updateScrollPosition, { passive: true })

    return () => {
      window.removeEventListener('scroll', updateScrollPosition)
      try {
        window.sessionStorage.setItem(
          RETURN_STATE_KEY,
          JSON.stringify({
            ...returnStateRef.current,
            scrollY: scrollYRef.current,
          }),
        )
      } catch (error) {
        console.error('Unable to preserve Explorer return state.', error)
      }
    }
  }, [])

  useEffect(() => {
    if (previousSearchQueryRef.current === searchQuery) {
      return
    }

    previousSearchQueryRef.current = searchQuery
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
  const explorerError = settingsError ?? returnStateError

  return (
    <section aria-label="Explorer" className="explorer">
      <h1 className="visually-hidden">Explorer</h1>
      <div aria-label="Explorer controls" className="explorer-toolbar">
        <div aria-label="View" className="explorer-control-group" role="group">
          <Button
            aria-label="Gallery view"
            aria-pressed={settings.view === 'gallery'}
            className="button--icon"
            onClick={() => updateSettings('view', 'gallery')}
            variant={settings.view === 'gallery' ? 'primary' : 'quiet'}
          >
            <Icon name="gallery" />
          </Button>
          <Button
            aria-label="List view"
            aria-pressed={settings.view === 'list'}
            className="button--icon"
            onClick={() => updateSettings('view', 'list')}
            variant={settings.view === 'list' ? 'primary' : 'quiet'}
          >
            <Icon name="list" />
          </Button>
        </div>
        {settings.view === 'gallery' ? (
          <div
            aria-label="Gallery columns"
            className="explorer-control-group"
            role="group"
          >
            {([4, 3, 2, 1] as const).map((count) => (
              <Button
                key={count}
                aria-label={`${count} column${count === 1 ? '' : 's'}`}
                aria-pressed={settings.columns === count}
                className="button--icon"
                onClick={() => updateSettings('columns', count)}
                variant={settings.columns === count ? 'primary' : 'quiet'}
              >
                <Icon name={COLUMN_ICONS[count]} />
              </Button>
            ))}
          </div>
        ) : (
          <div
            aria-label="List row size"
            className="explorer-control-group"
            role="group"
          >
            {(['small', 'medium', 'large', 'larger'] as const).map((rowSize) => (
              <Button
                key={rowSize}
                aria-label={`${ROW_SIZE_LABELS[rowSize]} row height`}
                aria-pressed={settings.rowSize === rowSize}
                className="button--icon"
                onClick={() => updateSettings('rowSize', rowSize)}
                variant={settings.rowSize === rowSize ? 'primary' : 'quiet'}
              >
                <Icon name={ROW_SIZE_ICONS[rowSize]} />
              </Button>
            ))}
          </div>
        )}
        <input
          aria-label="Search"
          autoComplete="off"
          className="explorer-search"
          id="tag-search"
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search"
          type="search"
          value={searchQuery}
        />
      </div>
      {explorerError && (
        <p className="explorer-error" role="alert">
          {explorerError}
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
