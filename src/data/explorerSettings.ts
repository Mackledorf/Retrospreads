export type ExplorerView = 'gallery' | 'list'
export type ColumnCount = 1 | 2 | 3 | 4
export type GalleryColumns = 2 | 4 | 6 | 8
export type RowSize = 'small' | 'medium' | 'large' | 'larger'

// Keep the stored values so existing preferences select the same size button.
export const GALLERY_COLUMN_COUNTS: Record<ColumnCount, GalleryColumns> = {
  1: 2,
  2: 4,
  3: 6,
  4: 8,
}

export type ExplorerSettings = {
  view: ExplorerView
  columns: ColumnCount
  rowSize: RowSize
}

export const STORAGE_KEY = 'retrospreads.explorer.settings'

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
      value.rowSize === 'large' ||
      value.rowSize === 'larger')
  )
}

export function readExplorerSettings(): { settings: ExplorerSettings; error: string | null } {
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
