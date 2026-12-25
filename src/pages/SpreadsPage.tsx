import { useEffect, useRef, useState } from 'react'
import type { Dispatch, KeyboardEvent, SetStateAction } from 'react'
import Button from '../components/Button'
import Icon from '../components/Icon'
import type { IconName } from '../components/Icon'
import ImageGrid from '../components/ImageGrid'
import { useMobileScreen } from '../components/useMobileScreen'
import { filterAndSortExplorerItems, getExplorerSort, hasExplorerFilter, setExplorerSort, toggleExplorerFilter } from '../data/items'
import type { ArchiveItem, ExplorerField, ExplorerFilter } from '../data/items'
import { GALLERY_COLUMN_COUNTS } from '../data/explorerSettings'
import type { ColumnCount, ExplorerSettings, RowSize } from '../data/explorerSettings'

type ExplorerReturnState = {
  searchQuery: string
  visibleCount: number
  scrollY: number
  filter?: ExplorerFilter | null
  filters?: ExplorerFilter[]
}

type ReturnStateResult = {
  state: ExplorerReturnState
  error: string | null
}

const RETURN_STATE_KEY = 'retrospreads.explorer.return'
const BATCH_SIZE = 12
const DEFAULT_RETURN_STATE: ExplorerReturnState = {
  searchQuery: '',
  visibleCount: BATCH_SIZE,
  scrollY: 0,
}
const COLUMN_ICONS: Record<ColumnCount, IconName> = {
  1: 'columns-2',
  2: 'columns-4',
  3: 'columns-6',
  4: 'columns-8',
}
const ROW_SIZE_LABELS: Record<RowSize, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
  larger: 'Larger',
}
const ROW_SIZE_ICONS: Record<RowSize, IconName> = {
  small: 'rows-small',
  medium: 'rows-medium',
  large: 'rows-large',
  larger: 'rows-larger',
}

function isExplorerFilter(value: unknown): value is ExplorerFilter {
  return typeof value === 'object' && value !== null &&
    'field' in value &&
    (value.field === 'brand' || value.field === 'year' ||
      value.field === 'type' || value.field === 'size') &&
    'value' in value && typeof value.value === 'string'
}

function isExplorerReturnState(value: unknown): value is ExplorerReturnState {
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
    'scrollY' in value &&
    typeof value.scrollY === 'number' &&
    Number.isFinite(value.scrollY) &&
    value.scrollY >= 0 &&
    (!('filter' in value) || value.filter === null || isExplorerFilter(value.filter)) &&
    (!('filters' in value) ||
      (Array.isArray(value.filters) && value.filters.every(isExplorerFilter)))
  )
}

function readReturnState(): ReturnStateResult {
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

  if (!isExplorerReturnState(parsedState)) {
    return {
      state: DEFAULT_RETURN_STATE,
      error: 'Saved Explorer position is invalid.',
    }
  }

  return { state: parsedState, error: null }
}

type SpreadsPageProps = {
  items: ArchiveItem[]
  mobileItems: ArchiveItem[]
  settings: ExplorerSettings
  settingsError: string | null
  setSettings: Dispatch<SetStateAction<ExplorerSettings>>
}

function SpreadsPage({ items, mobileItems, settings, settingsError, setSettings }: SpreadsPageProps) {
  const mobile = useMobileScreen()
  const [initialReturnState] = useState(readReturnState)
  const [searchQuery, setSearchQuery] = useState(
    initialReturnState.state.searchQuery,
  )
  const [filters, setFilters] = useState<ExplorerFilter[]>(
    initialReturnState.state.filters ??
      (initialReturnState.state.filter ? [initialReturnState.state.filter] : []),
  )
  const [visibleCount, setVisibleCount] = useState(
    initialReturnState.state.visibleCount,
  )
  const [returnStateError] = useState(initialReturnState.error)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const searchHighlightRef = useRef<HTMLDivElement>(null)
  const previousSearchQueryRef = useRef(searchQuery)
  const scrollYRef = useRef(initialReturnState.state.scrollY)
  const returnStateRef = useRef({ searchQuery, visibleCount, filters })
  returnStateRef.current = { searchQuery, visibleCount, filters }

  const sort = getExplorerSort(searchQuery)
  const matchingItems = filterAndSortExplorerItems(
    mobile ? mobileItems : items,
    searchQuery,
    filters,
    !mobile && settings.view === 'list',
  )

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

  function updateSearch(value: string) {
    setSearchQuery(value)
    setFilters((current) => current.filter((filter) => hasExplorerFilter(value, filter)))
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if ((event.key !== '(' && event.key !== ')') || event.ctrlKey || event.metaKey ||
      event.altKey || event.nativeEvent.isComposing) return
    const input = event.currentTarget
    const start = input.selectionStart ?? searchQuery.length
    const end = input.selectionEnd ?? start
    if (event.key === ')' && start === end && searchQuery[start] === ')') {
      event.preventDefault()
      input.setSelectionRange(start + 1, start + 1)
      return
    }
    event.preventDefault()
    const selected = searchQuery.slice(start, end)
    updateSearch(`${searchQuery.slice(0, start)}(${selected})${searchQuery.slice(end)}`)
    requestAnimationFrame(() => searchRef.current?.setSelectionRange(start + 1, start + 1 + selected.length))
  }

  function handleSort(field: ExplorerField) {
    const direction = sort?.field !== field ? 'ascending'
      : sort.direction === 'ascending' ? 'descending' : null
    setSearchQuery(setExplorerSort(searchQuery, direction ? { field, direction } : null))
  }

  function handleFilter(next: ExplorerFilter) {
    const updated = toggleExplorerFilter(searchQuery, filters, next)
    setSearchQuery(updated.query)
    setFilters(updated.filters)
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
                aria-label={`${GALLERY_COLUMN_COUNTS[count]} columns`}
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
        <div className="explorer-search-wrapper">
          <div aria-hidden="true" className="explorer-search-highlight">
            <div ref={searchHighlightRef}>
              {searchQuery.split(/(\([^)]*(?:\)|$))/g).map((part, index) =>
                part.startsWith('(') ? <span key={index}>{part}</span> : part,
              )}
            </div>
          </div>
          <input
            aria-label="Search"
            autoComplete="off"
            className="explorer-search"
            id="tag-search"
            onChange={(event) => updateSearch(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            onScroll={(event) => {
              if (searchHighlightRef.current) {
                searchHighlightRef.current.style.transform = `translateX(${-event.currentTarget.scrollLeft}px)`
              }
            }}
            placeholder="Search"
            ref={searchRef}
            type="search"
            value={searchQuery}
          />
        </div>
      </div>
      {explorerError && (
        <p className="explorer-error" role="alert">
          {explorerError}
        </p>
      )}
      {(matchingItems.length > 0 || settings.view === 'list') && (
          <ImageGrid
            columns={mobile ? 2 : GALLERY_COLUMN_COUNTS[settings.columns]}
            columnItems={items}
            filters={filters}
            items={loadedItems}
            onFilter={handleFilter}
            onSort={handleSort}
            rowSize={settings.rowSize}
            sort={sort}
            view={settings.view}
          />
      )}
      {matchingItems.length === 0 && <p className="explorer-empty">No results.</p>}
      {visibleCount < matchingItems.length && (
        <div aria-hidden="true" className="explorer-sentinel" ref={sentinelRef} />
      )}
    </section>
  )
}

export default SpreadsPage
