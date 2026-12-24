import { Fragment, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Button from '../components/Button'
import FormInput from '../components/FormInput'
import { EXPLORER_FIELDS, formatScanSize, getItemYear, isArchiveItemList, isYear } from '../data/items'
import type { ArchiveItem, ScanRegion, ScanSource } from '../data/items'
import type { RowSize } from '../data/explorerSettings'

const DeepZoomViewer = lazy(() => import('../components/DeepZoomViewer'))
const MAX_MAP_SCANS = 12

type UploadPageProps = {
  deleteMode: boolean
  editMode: boolean
  mapMode: boolean
  sourceMode: boolean
  items: ArchiveItem[]
  rowSize: RowSize
  settingsError: string | null
  onDeleteModeChange: (active: boolean) => void
  onEditModeChange: (active: boolean) => void
  onSourceModeChange: (active: boolean) => void
  onDeleteDisabledChange: (disabled: boolean) => void
  onDeleted: (id: string) => void
  onEdited: (items: ArchiveItem[]) => void
  onSaved: (items: ArchiveItem[]) => void
}

type ProcessingStatus =
  | 'idle'
  | 'checking'
  | 'cropping'
  | 'tiling'
  | 'ready'
  | 'saving'
  | 'deleting'
  | 'editing'
  | 'replacing'
  | 'discarding'
  | 'saved'
  | 'error'

type CropResult = {
  previewId: string
  widthInches: number
  heightInches: number
}

type TiledResult = {
  item: ArchiveItem
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isCropResult(value: unknown): value is CropResult {
  return (
    isRecord(value) &&
    typeof value.previewId === 'string' &&
    typeof value.widthInches === 'number' &&
    Number.isFinite(value.widthInches) &&
    value.widthInches > 0 &&
    typeof value.heightInches === 'number' &&
    Number.isFinite(value.heightInches) &&
    value.heightInches > 0
  )
}

function isTiledResult(value: unknown): value is TiledResult {
  return isRecord(value) && isArchiveItemList([value.item])
}

class ImageProcessorError extends Error {
  readonly code: string | undefined

  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

async function readResponse(response: Response): Promise<unknown> {
  let result: unknown
  try {
    result = await response.json()
  } catch {
    throw new Error('The image processor returned an invalid response.')
  }

  if (!response.ok) {
    const message =
      isRecord(result) && typeof result.error === 'string'
        ? result.error
        : `The image processor returned an error (${response.status}).`
    throw new ImageProcessorError(message, isRecord(result) && typeof result.code === 'string' ? result.code : undefined)
  }
  return result
}

function errorMessage(error: unknown): string {
  if (error instanceof TypeError) {
    return 'Could not reach the local image processor. Start it in a second terminal and try again.'
  }
  if (error instanceof ImageProcessorError && error.code) return `${error.message} (code: ${error.code})`
  return error instanceof Error ? error.message : 'The scan could not be processed.'
}

async function checkHelper() {
  const health = await readResponse(await fetch('/api/health'))
  if (!isRecord(health) || health.status !== 'ready' || health.version !== 17) {
    throw new Error('Restart the local image processor before continuing.')
  }
}

type EditableField = 'topic' | 'brand' | 'year' | 'type'
type EditDraft = Partial<Record<EditableField, string>> & { region?: ScanRegion }
type SourceField = 'title' | 'brand' | 'year' | 'type'
type SourceDraft = Partial<Record<SourceField, string>>
type SpreadDraft = { id: number; topic: string; brand: string; type: string; region: ScanRegion | null }
const emptySpread = (id: number): SpreadDraft => ({ id, topic: '', brand: '', type: '', region: null })

function ProcessingFeedback({ status, mapMode = false }: { status: 'checking' | 'cropping' | 'tiling'; mapMode?: boolean }) {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    const started = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const message = {
    checking: 'Checking the image processor.',
    cropping: mapMode ? 'Uploading map scans and preparing the map.' : 'Uploading the scan and cropping transparent margins.',
    tiling: mapMode ? 'Stitching scans and creating 200 and 400 DPI tiles.' : 'Creating 200 and 400 DPI tiles and preview images.',
  }[status]
  const time = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`

  return (
    <p aria-live="polite" className="onboard-status" role="status">
      {message} <span aria-hidden="true">Elapsed: {time}</span>
    </p>
  )
}

function UploadPage({ deleteMode, editMode, mapMode, sourceMode, items, rowSize, settingsError, onDeleteModeChange, onEditModeChange, onSourceModeChange, onDeleteDisabledChange, onDeleted, onEdited, onSaved }: UploadPageProps) {
  const [file, setFile] = useState<File | null>(null)
  const [mapFiles, setMapFiles] = useState<File[]>([])
  const [mapOrientation, setMapOrientation] = useState<'vertical' | 'horizontal'>('horizontal')
  const [mapColumns, setMapColumns] = useState('1')
  const [mapRows, setMapRows] = useState('1')
  const [sourceTitle, setSourceTitle] = useState('')
  const [sourceBrand, setSourceBrand] = useState('')
  const [sourceYear, setSourceYear] = useState('')
  const [sourceType, setSourceType] = useState('')
  const [spreads, setSpreads] = useState<SpreadDraft[]>([])
  const [activeSpread, setActiveSpread] = useState(0)
  const [locked, setLocked] = useState(false)
  const [saveStarted, setSaveStarted] = useState(false)
  const nextSpreadId = useRef(0)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [previewItem, setPreviewItem] = useState<ArchiveItem | null>(null)
  const [rotation, setRotation] = useState('0')
  const [sourcePreview, setSourcePreview] = useState<string | null>(null)
  const [sourcePreviewRegion, setSourcePreviewRegion] = useState<ScanRegion | null>(null)
  const [status, setStatus] = useState<ProcessingStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [replacementId, setReplacementId] = useState<string | null>(null)
  const [replacementRotation, setReplacementRotation] = useState('0')
  const [cleanupMessage, setCleanupMessage] = useState<string | null>(null)
  const [replacementSaved, setReplacementSaved] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, EditDraft>>({})
  const [sourceDrafts, setSourceDrafts] = useState<Record<string, SourceDraft>>({})
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null)
  const [confirmEdit, setConfirmEdit] = useState(false)
  const [confirmUpload, setConfirmUpload] = useState(false)
  const [metrics, setMetrics] = useState<{
    zoomPercent: number | null
    gridSquareSize: string
  } | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const handleMetricsChange = useCallback(
    (zoomPercent: number | null, gridSquareSize: string) => {
      setMetrics({ zoomPercent, gridSquareSize })
    },
    [],
  )

  const isBusy =
    status === 'checking' ||
    status === 'cropping' ||
    status === 'tiling' ||
    status === 'saving' ||
    status === 'discarding' ||
    status === 'deleting' ||
    status === 'editing'
    || status === 'replacing'
  const hasPreview = previewId !== null
  const fieldsDisabled = isBusy || locked || deleteMode || editMode
  const mapColumnsValue = mapColumns.trim() === '' ? NaN : Number(mapColumns)
  const mapRowsValue = mapRows.trim() === '' ? NaN : Number(mapRows)
  const mapScanCount = mapColumnsValue * mapRowsValue
  const validMapGrid =
    Number.isInteger(mapColumnsValue) &&
    Number.isInteger(mapRowsValue) &&
    mapColumnsValue > 0 &&
    mapRowsValue > 0 &&
    mapScanCount <= MAX_MAP_SCANS
  const hasMapDetails = Boolean(sourceTitle.trim() && sourceBrand.trim()) &&
    (!sourceYear || isYear(sourceYear))
  const hasRequiredDetails = Boolean(sourceTitle.trim()) &&
    (!sourceYear || isYear(sourceYear)) && !sourceType.includes(',') &&
    (spreads.length === 0
      ? Boolean(sourceBrand.trim() && sourceType.trim())
      : spreads.every((spread) => Boolean(spread.topic.trim() && spread.brand.trim() && spread.type.trim())))
  const hasAllRegions = spreads.every((spread) => spread.region !== null)
  const rotationValue = rotation.trim() === '' ? NaN : Number(rotation)
  const isMapProcessReady = mapMode && validMapGrid && mapFiles.length === mapScanCount &&
    mapFiles.length > 0 && hasMapDetails
  const isProcessReady = mapMode
    ? isMapProcessReady
    : Boolean(file && hasRequiredDetails && Number.isFinite(rotationValue))
  const incompleteSpread = spreads.findIndex((spread) => !(spread.topic.trim() && spread.brand.trim() && spread.type.trim()))
  const blockedReason = mapMode
    ? hasPreview || locked ? null
      : !validMapGrid ? `Choose a grid from 1 to ${MAX_MAP_SCANS} scans total.`
    : mapFiles.length !== mapScanCount ? `Select ${mapScanCount} scan${mapScanCount === 1 ? '' : 's'} for this grid.`
      : !sourceTitle.trim() ? 'Enter a topic.'
      : !sourceBrand.trim() ? 'Enter a brand.'
      : sourceYear && !isYear(sourceYear) ? 'Year must be four digits, optionally followed by s, or blank.'
      : null
    : hasPreview || locked ? null
    : !sourceTitle.trim() ? 'Enter a topic. (code: source_topic_missing)'
    : sourceYear && !isYear(sourceYear) ? 'Year must be four digits, optionally followed by s, or blank. (code: source_year_invalid)'
    : sourceType.includes(',') ? 'Type cannot contain commas. (code: source_type_invalid)'
    : spreads.length === 0 && !sourceBrand.trim() ? 'Enter a brand. (code: item_brand_missing)'
    : spreads.length === 0 && !sourceType.trim() ? 'Enter a type. (code: item_type_missing)'
    : incompleteSpread >= 0 ? `Spread ${incompleteSpread + 1} needs a topic, brand, and type. (code: spread_incomplete)`
    : !Number.isFinite(rotationValue) ? 'Enter a valid rotation. (code: rotation_invalid)'
    : null
  const editingItem = editMode ? items.find((item) => item.id === editingAreaId) : undefined
  const hasEdits = Object.keys(drafts).length > 0 || Object.keys(sourceDrafts).length > 0
  const savedGroups: { source: ScanSource | undefined; items: ArchiveItem[] }[] = []
  const sourceGroups = new Map<string, { source: ScanSource; items: ArchiveItem[] }>()
  for (const item of [...items].reverse()) {
    if (!item.source) {
      savedGroups.push({ source: undefined, items: [item] })
      continue
    }
    let group = sourceGroups.get(item.source.id)
    if (!group) {
      group = { source: item.source, items: [] }
      sourceGroups.set(item.source.id, group)
      savedGroups.push(group)
    }
    group.items.push(item)
  }

  useEffect(() => {
    if (!file || sourceMode || mapMode) return
    const url = URL.createObjectURL(file)
    const image = new Image()
    let active = true
    setSourcePreview(url)
    setSourcePreviewRegion(null)
    image.onload = () => {
      if (!active) return
      const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) {
        setError('The scan preview could not be drawn.')
        return
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      let left = canvas.width
      let top = canvas.height
      let right = 0
      let bottom = 0
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          if (pixels[(y * canvas.width + x) * 4 + 3] < 128) continue
          left = Math.min(left, x)
          top = Math.min(top, y)
          right = Math.max(right, x + 1)
          bottom = Math.max(bottom, y + 1)
        }
      }
      if (right <= left || bottom <= top) {
        setError('The scan is fully transparent.')
        return
      }
      setSourcePreviewRegion({
        x: left * image.naturalWidth / canvas.width,
        y: top * image.naturalHeight / canvas.height,
        width: (right - left) * image.naturalWidth / canvas.width,
        height: (bottom - top) * image.naturalHeight / canvas.height,
      })
    }
    image.onerror = () => {
      if (active) setError('The scan preview could not be read.')
    }
    image.src = url
    return () => {
      active = false
      URL.revokeObjectURL(url)
    }
  }, [file, mapMode, sourceMode])

  useEffect(() => {
    onDeleteDisabledChange(isBusy || file !== null || (mapMode && mapFiles.length > 0))
  }, [file, isBusy, mapFiles.length, mapMode, onDeleteDisabledChange])

  useEffect(() => {
    if (mapMode || mapFiles.length > 0 || file) return
    setSourceTitle('')
    setSourceBrand('')
    setSourceYear('')
  }, [file, mapFiles.length, mapMode])

  useEffect(() => () => {
    onDeleteModeChange(false)
    onEditModeChange(false)
    onSourceModeChange(false)
    onDeleteDisabledChange(false)
  }, [onDeleteDisabledChange, onDeleteModeChange, onEditModeChange, onSourceModeChange])

  useEffect(() => {
    if (!sourceMode) {
      setReplacementId(null)
      setReplacementRotation('0')
      setCleanupMessage(null)
      return
    }
    let active = true
    async function cleanOldTiles() {
      try {
        await checkHelper()
        const result = await readResponse(await fetch('/api/replacement-cleanups', { method: 'POST' }))
        if (!isRecord(result) || typeof result.pending !== 'number' || typeof result.cleaned !== 'number') {
          throw new Error('The image processor returned invalid cleanup data.')
        }
        if (active && result.pending > 0) setCleanupMessage('Publish the updated site, then open Source again to remove old tiles from their channel.')
      } catch (caughtError) {
        if (active) setCleanupMessage(errorMessage(caughtError))
      }
    }
    void cleanOldTiles()
    return () => { active = false }
  }, [sourceMode])

  useEffect(() => {
    if (!deleteMode) return
    return () => {
      setSelectedIds([])
      setConfirmDelete(false)
      setError(null)
    }
  }, [deleteMode])

  useEffect(() => {
    if (!editMode) return
    return () => {
      setDrafts({})
      setSourceDrafts({})
      setEditingAreaId(null)
      setConfirmEdit(false)
      setError(null)
    }
  }, [editMode])

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setReplacementSaved(false)
    if (mapMode) {
      const selectedFiles = Array.from(event.target.files ?? [])
      setMapFiles(selectedFiles)
      setFile(null)
      setError(selectedFiles.length > MAX_MAP_SCANS
        ? `A map can use up to ${MAX_MAP_SCANS} scans.`
        : null)
      setStatus('idle')
      return
    }
    setFile(event.target.files?.[0] ?? null)
    setError(null)
    setStatus('idle')
  }

  function moveMapFile(index: number, offset: -1 | 1) {
    setMapFiles((current) => {
      const target = index + offset
      if (target < 0 || target >= current.length) return current
      const reordered = [...current]
      const currentFile = reordered[index]
      reordered[index] = reordered[target]
      reordered[target] = currentFile
      return reordered
    })
  }

  function updateSpread(id: number, patch: Partial<SpreadDraft>) {
    setSpreads((current) => current.map((spread) => spread.id === id ? { ...spread, ...patch } : spread))
    setConfirmUpload(false)
  }

  function resetUpload() {
    setPreviewId(null)
    setPreviewItem(null)
    setRotation('0')
    setSourcePreview(null)
    setSourcePreviewRegion(null)
    setFile(null)
    setMapFiles([])
    setMapOrientation('horizontal')
    setMapColumns('1')
    setMapRows('1')
    setSourceTitle('')
    setSourceBrand('')
    setSourceYear('')
    setSourceType('')
    setSpreads([])
    setActiveSpread(0)
    setLocked(false)
    setSaveStarted(false)
    setMetrics(null)
    setConfirmUpload(false)
    formRef.current?.reset()
  }

  async function handleCancel() {
    if (isBusy || (!file && mapFiles.length === 0)) return
    setError(null)
    if (previewId) {
      setStatus('discarding')
      try {
        await readResponse(await fetch(`/api/previews/${previewId}`, { method: 'DELETE' }))
      } catch (caughtError) {
        if (caughtError instanceof ImageProcessorError && caughtError.code === 'arena_cleanup_required' &&
          window.confirm('Check the local archive and remove any incomplete source channel on Are.na before continuing. Have you done this?')) {
          try {
            await readResponse(await fetch(`/api/previews/${previewId}?arena_cleanup_confirmed=1`, { method: 'DELETE' }))
            resetUpload()
            setStatus('idle')
            return
          } catch (cleanupError) {
            setStatus('error')
            setError(errorMessage(cleanupError))
            return
          }
        }
        setStatus('error')
        setError(errorMessage(caughtError))
        return
      }
    }
    resetUpload()
    setStatus('idle')
  }

  async function createTiles(id: string) {
    setStatus('tiling')
    setError(null)
    try {
      const response = await fetch(`/api/previews/${id}/tiles`, {
        method: 'POST',
      })
      const result = await readResponse(response)
      if (!isTiledResult(result)) {
        throw new Error('The image processor returned invalid preview data.')
      }

      setPreviewItem(result.item)
      setStatus('ready')
    } catch (caughtError) {
      setStatus('error')
      setError(errorMessage(caughtError))
    }
  }

  async function handleProcess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mapMode) {
      if (!isMapProcessReady || isBusy || hasPreview || deleteMode || editMode) return

      setError(null)
      setStatus('checking')
      setLocked(true)
      const metadata = {
        topic: sourceTitle.trim(),
        brand: sourceBrand.trim(),
        date: sourceYear,
        type: 'Map',
        orientation: mapOrientation,
        columns: mapColumnsValue,
        rows: mapRowsValue,
        sourceDpi: 400,
      }

      try {
        await checkHelper()
        setStatus('cropping')
        const formData = new FormData()
        mapFiles.forEach((mapFile) => formData.append('files', mapFile))
        formData.append('metadata', JSON.stringify(metadata))
        const result = await readResponse(await fetch('/api/previews/map', {
          method: 'POST',
          body: formData,
        }))
        if (!isCropResult(result)) {
          throw new Error('The image processor returned invalid map data.')
        }

        setPreviewId(result.previewId)
        await createTiles(result.previewId)
      } catch (caughtError) {
        setStatus('error')
        setError(errorMessage(caughtError))
      }
      return
    }

    if (sourceMode) {
      if (!file || !replacementId || isBusy || replacementRotation.trim() === '' || !Number.isFinite(Number(replacementRotation))) return
      setError(null)
      setStatus('checking')
      try {
        await checkHelper()
        setStatus('replacing')
        const formData = new FormData()
        formData.append('file', file)
        formData.append('metadata', JSON.stringify({ id: replacementId, rotation: Number(replacementRotation) }))
        const result = await readResponse(await fetch('/api/items/replace-source', { method: 'POST', body: formData }))
        if (!isRecord(result) || !isArchiveItemList(result.items) || result.items.length === 0) {
          throw new Error('The image processor returned invalid scan data.')
        }
        onEdited(result.items)
        resetUpload()
        onSourceModeChange(false)
        setReplacementSaved(true)
        setStatus('saved')
      } catch (caughtError) {
        setStatus('error')
        setError(errorMessage(caughtError))
      }
      return
    }
    if (!file || !isProcessReady || isBusy || hasPreview || deleteMode || editMode) {
      return
    }

    setError(null)
    setStatus('checking')
    setLocked(true)
    const metadata = spreads.length === 0 ? {
      topic: sourceTitle.trim(),
      brand: sourceBrand.trim(),
      date: sourceYear,
      type: sourceType.trim(),
      rotation: rotationValue,
    } : {
      sourceTitle: sourceTitle.trim(),
      sourceBrand: sourceBrand.trim(),
      sourceYear,
      sourceType: sourceType.trim(),
      rotation: rotationValue,
      spreads: spreads.map((spread) => ({
        topic: spread.topic.trim(), brand: spread.brand.trim(), date: sourceYear, type: spread.type.trim(),
      })),
    }

    try {
      await checkHelper()
      setStatus('cropping')
      const formData = new FormData()
      formData.append('file', file)
      formData.append('metadata', JSON.stringify(metadata))
      const response = await fetch('/api/previews/crop', {
        method: 'POST',
        body: formData,
      })
      const result = await readResponse(response)
      if (!isCropResult(result)) {
        throw new Error('The image processor returned invalid crop data.')
      }

      setPreviewId(result.previewId)
      await createTiles(result.previewId)
    } catch (caughtError) {
      setStatus('error')
      setError(errorMessage(caughtError))
    }
  }

  async function handleSave() {
    if (!previewId || !previewItem || !hasAllRegions || isBusy) {
      return
    }

    setStatus('saving')
    setSaveStarted(true)
    setError(null)
    try {
      const response = spreads.length === 0
        ? await fetch(`/api/previews/${previewId}/save`, { method: 'POST' })
        : await fetch(`/api/previews/${previewId}/save-source`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ regions: spreads.map((spread) => spread.region) }),
        })
      const result = await readResponse(response)
      if (!isRecord(result)) {
        throw new Error('The image processor returned invalid saved item data.')
      }
      const savedItems = spreads.length === 0 ? [result.item] : result.items
      if (!isArchiveItemList(savedItems) || savedItems.length !== Math.max(1, spreads.length)) {
        throw new Error('The image processor returned invalid saved item data.')
      }
      onSaved(savedItems)
      resetUpload()
      setStatus('saved')
    } catch (caughtError) {
      setStatus('error')
      setError(errorMessage(caughtError))
    }
  }

  function toggleSelection(id: string) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
    )
    setConfirmDelete(false)
  }

  function updateDraft(item: ArchiveItem, field: EditableField, value: string) {
    const original = {
      topic: item.topic,
      brand: item.brand,
      year: item.date ? getItemYear(item.date) : '',
      type: item.type ?? '',
    }[field]
    setDrafts((current) => {
      const next = { ...current }
      const draft = { ...next[item.id] }
      if (value === original) delete draft[field]
      else draft[field] = value
      if (Object.keys(draft).length === 0) delete next[item.id]
      else next[item.id] = draft
      return next
    })
    setConfirmEdit(false)
    setError(null)
  }

  function updateAreaDraft(item: ArchiveItem, region: ScanRegion) {
    setDrafts((current) => ({ ...current, [item.id]: { ...current[item.id], region } }))
    setConfirmEdit(false)
    setError(null)
  }

  function updateSourceDraft(source: ScanSource, field: SourceField, value: string) {
    setSourceDrafts((current) => {
      const next = { ...current }
      const draft = { ...next[source.id] }
      if (value === (source[field] ?? '')) delete draft[field]
      else draft[field] = value
      if (Object.keys(draft).length === 0) delete next[source.id]
      else next[source.id] = draft
      return next
    })
    setConfirmEdit(false)
    setError(null)
  }

  async function handleEdit() {
    if (!editMode || !confirmEdit || !hasEdits || isBusy) return
    const changes = [
      ...Object.entries(drafts).map(([id, draft]) => ({ ...draft, id })),
      ...Object.entries(sourceDrafts).map(([sourceId, draft]) => ({ ...draft, sourceId })),
    ]
    const expectedIds = new Set([
      ...Object.keys(drafts),
      ...items.filter((item) => item.source && sourceDrafts[item.source.id]).map((item) => item.id),
    ])
    setStatus('editing')
    setError(null)
    try {
      await checkHelper()
      const result = await readResponse(await fetch('/api/items/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      }))
      if (!isRecord(result) || !isArchiveItemList(result.items)) {
        throw new Error('The image processor returned invalid scan data.')
      }
      const edited = result.items
      if (edited.length !== expectedIds.size ||
        edited.some((item) => !expectedIds.has(item.id)) ||
        new Set(edited.map((item) => item.id)).size !== expectedIds.size) {
        throw new Error('The image processor returned invalid scan data.')
      }
      onEdited(edited)
      setConfirmEdit(false)
      onEditModeChange(false)
      setStatus('idle')
    } catch (caughtError) {
      setStatus('error')
      setError(errorMessage(caughtError))
    }
  }

  async function handleDelete() {
    if (!deleteMode || !confirmDelete || selectedIds.length === 0 || isBusy) {
      return
    }
    setStatus('deleting')
    setError(null)
    try {
      await checkHelper()
      for (const id of selectedIds) {
        const result = await readResponse(await fetch(`/api/items/${id}`, { method: 'DELETE' }))
        if (!isRecord(result) || result.deleted !== true) {
          throw new Error('The image processor returned invalid deletion data.')
        }
        onDeleted(id)
        setSelectedIds((current) => current.filter((entry) => entry !== id))
      }
      setConfirmDelete(false)
      onDeleteModeChange(false)
      setStatus('idle')
    } catch (caughtError) {
      setStatus('error')
      setError(errorMessage(caughtError))
    }
  }

  return (
    <section className="onboarder">
      <h1 className="visually-hidden">Upload</h1>
      {settingsError && <p className="onboard-error" role="alert">{settingsError}</p>}

      <form
        className={`onboard-form image-grid--row-size-${rowSize}`}
        onSubmit={handleProcess}
        ref={formRef}
      >
        <div aria-label="Upload controls" className={`explorer-toolbar upload-toolbar${mapMode ? ' upload-toolbar--map' : ''}`}>
          <button
            className={`upload-toolbar__button upload-toolbar__upload${deleteMode ? ' upload-toolbar__upload--delete' : editMode ? ' upload-toolbar__upload--edit' : previewItem ? ' upload-toolbar__upload--ready' : mapMode ? mapFiles.length ? ' upload-toolbar__upload--selected' : '' : file ? ' upload-toolbar__upload--selected' : ''}`}
            disabled={sourceMode ? isBusy || !replacementId : deleteMode ? isBusy || selectedIds.length === 0 : editMode ? isBusy || !hasEdits : previewItem ? isBusy || !hasAllRegions : mapMode ? isBusy || locked : fieldsDisabled}
            onClick={() => deleteMode ? setConfirmDelete(true) : editMode ? setConfirmEdit(true) : previewItem ? setConfirmUpload(true) : fileInputRef.current?.click()}
            type="button"
          >
            {deleteMode ? 'Delete' : editMode ? 'Save' : 'Upload'}
          </button>
          <input
            accept="image/png"
            disabled={fieldsDisabled || (mapMode && (isBusy || locked || hasPreview))}
            hidden
            id="scan-file"
            multiple={mapMode}
            onChange={handleFileChange}
            ref={fileInputRef}
            type="file"
          />
          <div
            className={`explorer-search upload-toolbar__filename${mapMode ? ' upload-toolbar__filename--map' : file ? '' : ' upload-toolbar__filename--empty'}`}
          >
            {mapMode ? (
              <div aria-label="Map scan layout" className="upload-toolbar__map-inputs">
                <label>
                  Orientation
                  <select disabled={isBusy || locked || hasPreview} onChange={(event) => setMapOrientation(event.target.value as 'vertical' | 'horizontal')} value={mapOrientation}>
                    <option value="vertical">Vertical — 11 × 17 in</option>
                    <option value="horizontal">Horizontal — 17 × 11 in</option>
                  </select>
                </label>
                <label>
                  Scans wide
                  <input disabled={isBusy || locked || hasPreview} max={MAX_MAP_SCANS} min="1" onChange={(event) => setMapColumns(event.target.value)} required type="number" value={mapColumns} />
                </label>
                <label>
                  Scans tall
                  <input disabled={isBusy || locked || hasPreview} max={MAX_MAP_SCANS} min="1" onChange={(event) => setMapRows(event.target.value)} required type="number" value={mapRows} />
                </label>
              </div>
            ) : (
              <output aria-label="Selected file" className="upload-toolbar__file">
                <span>{file?.name ?? ''}</span>
                {file && <button aria-label="Cancel upload" className="upload-toolbar__cancel" disabled={isBusy} onClick={() => void handleCancel()} type="button">×</button>}
              </output>
            )}
            {mapMode && mapFiles.length > 0 && <button aria-label="Cancel upload" className="upload-toolbar__cancel" disabled={isBusy} onClick={() => void handleCancel()} type="button">×</button>}
          </div>
          {deleteMode || editMode || previewItem ? (
            <button
              className={`upload-toolbar__button upload-toolbar__process${(deleteMode ? confirmDelete : editMode ? confirmEdit : confirmUpload) ? ' upload-toolbar__process--selected' : ' upload-toolbar__process--incomplete'}`}
              disabled={isBusy || (deleteMode ? !confirmDelete || selectedIds.length === 0 : editMode ? !confirmEdit || !hasEdits : !confirmUpload || !hasAllRegions)}
              onClick={() => void (deleteMode ? handleDelete() : editMode ? handleEdit() : handleSave())}
              type="button"
            >
              {deleteMode || editMode || confirmUpload ? 'Confirm' : 'Process scan'}
            </button>
          ) : (
            <button
              className={`upload-toolbar__button upload-toolbar__process${(sourceMode ? Boolean(file && replacementId && replacementRotation.trim() && Number.isFinite(Number(replacementRotation))) : isProcessReady) ? ' upload-toolbar__process--selected' : ' upload-toolbar__process--incomplete'}`}
              disabled={(sourceMode ? !file || !replacementId || !replacementRotation.trim() || !Number.isFinite(Number(replacementRotation)) : !isProcessReady) || isBusy || deleteMode || editMode || hasPreview}
              type="submit"
            >
              Process scan
            </button>
          )}
        </div>
        {mapMode && (
          <>
            <section aria-label="Map scans" className="onboard-map-scans">
              <p aria-live="polite" className="onboard-map-scans__count">
                {mapFiles.length} of {validMapGrid ? mapScanCount : '—'} scan{validMapGrid && mapScanCount === 1 ? '' : 's'} selected. Arrange files left to right, then top to bottom.
              </p>
              {mapFiles.length > 0 && (
                <ol className="onboard-map-scans__list">
                  {mapFiles.map((mapFile, index) => (
                    <li key={`${mapFile.name}-${mapFile.lastModified}-${index}`}>
                      <span>{index + 1}. {mapFile.name}</span>
                      <span className="onboard-map-scans__order">
                        <button aria-label={`Move ${mapFile.name} up`} disabled={isBusy || locked || hasPreview || index === 0} onClick={() => moveMapFile(index, -1)} type="button">Up</button>
                        <button aria-label={`Move ${mapFile.name} down`} disabled={isBusy || locked || hasPreview || index === mapFiles.length - 1} onClick={() => moveMapFile(index, 1)} type="button">Down</button>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <div className="onboard-fields onboard-map-fields">
              <div className="onboard-fields__header">
                {EXPLORER_FIELDS.map((field) => (
                  <span key={field}>{field[0].toUpperCase() + field.slice(1)}</span>
                ))}
              </div>
              <div className="onboard-fields__row onboard-fields__row--regular">
                <FormInput aria-label="Map topic" disabled={isBusy || locked || hasPreview} id="map-topic" label="Topic" onChange={(event) => setSourceTitle(event.target.value)} required value={sourceTitle} />
                <FormInput aria-label="Map brand" disabled={isBusy || locked || hasPreview} id="map-brand" label="Brand" onChange={(event) => setSourceBrand(event.target.value)} required value={sourceBrand} />
                <FormInput aria-label="Map year" disabled={isBusy || locked || hasPreview} id="map-year" label="Year" maxLength={5} onChange={(event) => setSourceYear(event.target.value)} pattern="[0-9]{4}s?" value={sourceYear} />
                <FormInput aria-label="Map type" id="map-type" label="Type" readOnly value="Map" />
                <div className="form-field">
                  <output aria-label="Map size" className={previewItem ? 'upload-size' : 'upload-size upload-size--empty'}>
                    {previewItem?.widthInches !== undefined && previewItem.heightInches !== undefined
                      ? formatScanSize(previewItem.widthInches, previewItem.heightInches) : '—'}
                  </output>
                </div>
              </div>
            </div>
            <div className="onboard-controls">
              {(status === 'checking' || status === 'cropping' || status === 'tiling') ? (
                <ProcessingFeedback key={status} mapMode={mapMode} status={status} />
              ) : (
                <p aria-live="polite" className={error ? 'onboard-status onboard-error' : 'onboard-status'} role="status">
                  {status === 'saving' ? 'Saving map.' : error ?? blockedReason ?? (isMapProcessReady ? 'Ready to process.' : '')}
                </p>
              )}
            </div>
          </>
        )}
        {file && !sourceMode && !mapMode && (
          <>
            <div className="onboard-fields">
              <div className="onboard-fields__header">
                {EXPLORER_FIELDS.map((field) => (
                  <span key={field}>{field[0].toUpperCase() + field.slice(1)}</span>
                ))}
              </div>
              <div className={`onboard-fields__row onboard-fields__row--source${spreads.length > 0 ? '' : ' onboard-fields__row--regular'}`}>
                <FormInput aria-label={spreads.length ? 'Source topic' : 'Topic'} disabled={fieldsDisabled} id="scan-source-topic" label="Topic" onChange={(event) => setSourceTitle(event.target.value)} required value={sourceTitle} />
                <FormInput aria-label={spreads.length ? 'Source brand' : 'Brand'} disabled={fieldsDisabled} id="scan-source-brand" label="Brand" onChange={(event) => setSourceBrand(event.target.value)} value={sourceBrand} />
                <FormInput aria-label={spreads.length ? 'Source year' : 'Year'} disabled={fieldsDisabled} id="scan-source-year" label="Year" maxLength={5} onChange={(event) => setSourceYear(event.target.value)} pattern="[0-9]{4}s?" value={sourceYear} />
                <FormInput aria-label={spreads.length ? 'Source type' : 'Type'} disabled={fieldsDisabled} id="scan-source-type" label="Type" onChange={(event) => setSourceType(event.target.value)} pattern="[^,]*" value={sourceType} />
                <div className="form-field">
                  <output aria-label={spreads.length ? 'Source size' : 'Size'} className={previewItem ? 'upload-size' : 'upload-size upload-size--empty'}>
                    {previewItem && previewItem.widthInches !== undefined && previewItem.heightInches !== undefined
                      ? formatScanSize(previewItem.widthInches, previewItem.heightInches) : '—'}
                  </output>
                </div>
              </div>
              {spreads.map((spread, index) => (
              <div
                aria-label={previewItem ? `Select spread ${index + 1}: ${spread.topic}` : undefined}
                aria-pressed={previewItem ? activeSpread === spread.id : undefined}
                className={`onboard-fields__row${previewItem && activeSpread === spread.id ? ' onboard-fields__row--active' : ''}`}
                key={spread.id}
                onClick={previewItem ? () => setActiveSpread(spread.id) : undefined}
                onKeyDown={previewItem ? (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setActiveSpread(spread.id)
                  }
                } : undefined}
                role={previewItem ? 'button' : undefined}
                tabIndex={previewItem ? 0 : undefined}
              >
                <FormInput aria-label={`Spread ${index + 1} Topic`} disabled={fieldsDisabled} id={`scan-topic-${spread.id}`} label="Topic" onChange={(event) => updateSpread(spread.id, { topic: event.target.value })} onKeyDown={(event) => {
                  if (event.key === 'Backspace' && !spread.topic) {
                    event.preventDefault()
                    const previousId = index > 0 ? `scan-topic-${spreads[index - 1].id}` : 'scan-source-topic'
                    setSpreads((current) => current.filter((entry) => entry.id !== spread.id))
                    setConfirmUpload(false)
                    requestAnimationFrame(() => document.getElementById(previousId)?.focus())
                  }
                }} required value={spread.topic} />
                <FormInput aria-label={`Spread ${index + 1} Brand`} disabled={fieldsDisabled} id={`scan-brand-${spread.id}`} label="Brand" onChange={(event) => updateSpread(spread.id, { brand: event.target.value })} required value={spread.brand} />
                <FormInput aria-label={`Spread ${index + 1} Year`} disabled={fieldsDisabled} id={`scan-year-${spread.id}`} label="Year" readOnly value={sourceYear} />
                <FormInput aria-label={`Spread ${index + 1} Type`} disabled={fieldsDisabled} id={`scan-type-${spread.id}`} label="Type" onChange={(event) => { event.target.setCustomValidity(''); updateSpread(spread.id, { type: event.target.value }) }} onInvalid={(event) => event.currentTarget.setCustomValidity('Enter one type without commas.')} pattern="[^,]*" required value={spread.type} />
                <div className="form-field">
                  <output aria-label={`Spread ${index + 1} Size`} className={spread.region ? 'upload-size' : 'upload-size upload-size--empty'}>
                    {spread.region ? formatScanSize(spread.region.width / 400, spread.region.height / 400) : '—'}
                  </output>
                </div>
              </div>
              ))}
            </div>
            <div className="onboard-controls">
              <button className="onboard-add" disabled={fieldsDisabled} onClick={() => {
                const spread = emptySpread(nextSpreadId.current++)
                if (spreads.length === 0) setActiveSpread(spread.id)
                setSpreads((current) => [...current, spread])
              }} type="button">Add spread</button>
              {(status === 'checking' || status === 'cropping' || status === 'tiling') ? (
                <ProcessingFeedback key={status} status={status} />
              ) : (
                <p aria-live="polite" className={error ? 'onboard-status onboard-error' : 'onboard-status'} role="status">
                  {status === 'saving' ? 'Saving item.' : error ?? blockedReason ?? (isProcessReady ? 'Ready to process.' : '')}
                </p>
              )}
            </div>
          </>
        )}
        {!file && !mapMode && <div aria-label="Saved scans" className="onboard-scans">
          <div className={`onboard-scans__header${editMode || deleteMode || sourceMode ? ' onboard-scans__header--active' : ''}`}>
            {EXPLORER_FIELDS.map((field) => (
              <span key={field}>{field[0].toUpperCase() + field.slice(1)}</span>
            ))}
          </div>
          {savedGroups.map(({ source, items: groupItems }) => (
            <Fragment key={source?.id ?? groupItems[0].id}>
            {source && (editMode ? (
              <div aria-label={`${source.title} source details`} className="onboard-scan onboard-scan--source onboard-scan--group-inner onboard-scan--editing" role="group">
                {(['title', 'brand'] as const).map((field) => (
                  <div className="onboard-scan__editable" data-value={sourceDrafts[source.id]?.[field] ?? source[field] ?? ''} key={field}>
                    <textarea aria-label={`${source.title} source ${field}`} disabled={isBusy} onChange={(event) => updateSourceDraft(source, field, event.target.value.replace(/[\r\n]+/g, ' '))} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} rows={1} value={sourceDrafts[source.id]?.[field] ?? source[field] ?? ''} />
                  </div>
                ))}
                <input aria-label={`${source.title} source year`} disabled={isBusy} maxLength={5} onChange={(event) => updateSourceDraft(source, 'year', event.target.value)} value={sourceDrafts[source.id]?.year ?? source.year ?? ''} />
                <div className="onboard-scan__editable" data-value={sourceDrafts[source.id]?.type ?? source.type ?? ''}>
                  <textarea aria-label={`${source.title} source type`} disabled={isBusy} onChange={(event) => updateSourceDraft(source, 'type', event.target.value.replace(/[\r\n]+/g, ' '))} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} rows={1} value={sourceDrafts[source.id]?.type ?? source.type ?? ''} />
                </div>
                <span>{formatScanSize(source.widthInches, source.heightInches)}</span>
              </div>
            ) : sourceMode ? (
              <button aria-pressed={replacementId === source.id} className={`onboard-scan onboard-scan--source onboard-scan--group-inner onboard-scan--selectable${replacementId === source.id ? ' onboard-scan--source-selected' : ''}`} disabled={isBusy} onClick={() => { setReplacementId(source.id); setReplacementRotation(String(source.rotation ?? 0)); setError(null) }} type="button">
                <span>{source.title}</span><span>{source.brand ?? ''}</span><span>{source.year ?? ''}</span><span>{source.type ?? ''}</span><span>{formatScanSize(source.widthInches, source.heightInches)}</span>
              </button>
            ) : (
              <div className={`onboard-scan onboard-scan--source onboard-scan--group-inner${deleteMode ? ' onboard-scan--source-active' : ''}`}>
                <span>{source.title}</span><span>{source.brand ?? ''}</span><span>{source.year ?? ''}</span><span>{source.type ?? ''}</span><span>{formatScanSize(source.widthInches, source.heightInches)}</span>
              </div>
            ))}
          {groupItems.map((item, index) => {
            const groupInner = Boolean(source) && index < groupItems.length - 1
            const selected = deleteMode && selectedIds.includes(item.id)
            if (editMode) {
              const draft = drafts[item.id] ?? {}
              const sourceWidth = item.source?.widthInches ?? item.widthInches
              const sourceHeight = item.source?.heightInches ?? item.heightInches
              return (
                <div
                  aria-label={`${item.topic} details`}
                  className={`onboard-scan onboard-scan--editing${groupInner ? ' onboard-scan--group-inner' : ''}`}
                  key={item.id}
                  onClick={(event) => {
                    if (!isBusy && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) setEditingAreaId(item.id)
                  }}
                  onKeyDown={(event) => {
                    if (!isBusy && event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                      event.preventDefault()
                      setEditingAreaId(item.id)
                    }
                  }}
                  role="group"
                  tabIndex={0}
                >
                  <div className="onboard-scan__editable" data-value={draft.topic ?? item.topic}>
                    <textarea aria-label={`${item.topic} topic`} disabled={isBusy} onChange={(event) => updateDraft(item, 'topic', event.target.value.replace(/[\r\n]+/g, ' '))} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} rows={1} value={draft.topic ?? item.topic} />
                  </div>
                  <div className="onboard-scan__editable" data-value={draft.brand ?? item.brand}>
                    <textarea aria-label={`${item.topic} brand`} disabled={isBusy} onChange={(event) => updateDraft(item, 'brand', event.target.value.replace(/[\r\n]+/g, ' '))} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} rows={1} value={draft.brand ?? item.brand} />
                  </div>
                  {source ? (
                    <input aria-label={`${item.topic} year`} readOnly value={sourceDrafts[source.id]?.year ?? source.year ?? ''} />
                  ) : (
                    <input aria-label={`${item.topic} year`} disabled={isBusy} maxLength={5} onChange={(event) => updateDraft(item, 'year', event.target.value)} value={draft.year ?? (item.date ? getItemYear(item.date) : '')} />
                  )}
                  <div className="onboard-scan__editable" data-value={draft.type ?? item.type ?? ''}>
                    <textarea aria-label={`${item.topic} type`} disabled={isBusy} onChange={(event) => updateDraft(item, 'type', event.target.value.replace(/[\r\n]+/g, ' '))} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} rows={1} value={draft.type ?? item.type ?? ''} />
                  </div>
                  <button
                    aria-label={`Edit ${item.topic} area`}
                    aria-pressed={editingAreaId === item.id}
                    disabled={isBusy}
                    onClick={() => setEditingAreaId(item.id)}
                    type="button"
                  >{draft.region && item.tileConfig && sourceWidth !== undefined && sourceHeight !== undefined
                    ? formatScanSize(
                      draft.region.width * sourceWidth / item.tileConfig.width,
                      draft.region.height * sourceHeight / item.tileConfig.height,
                    )
                    : item.widthInches !== undefined && item.heightInches !== undefined
                      ? formatScanSize(item.widthInches, item.heightInches) : '—'}</button>
                </div>
              )
            }
            const contents = (
              <>
                <span>{item.topic}</span>
                <span>{item.brand}</span>
                <span>{getItemYear(item.date)}</span>
                <span>{item.type ?? ''}</span>
                <span>{item.widthInches !== undefined && item.heightInches !== undefined
                  ? formatScanSize(item.widthInches, item.heightInches) : '—'}</span>
              </>
            )
            return sourceMode && !source ? (
              <button aria-pressed={replacementId === item.id} className={`onboard-scan onboard-scan--selectable${replacementId === item.id ? ' onboard-scan--source-selected' : ''}`} disabled={isBusy} key={item.id} onClick={() => { setReplacementId(item.id); setReplacementRotation(String(item.sourceRotation ?? 0)); setError(null) }} type="button">{contents}</button>
            ) : deleteMode ? (
              <button
                aria-pressed={selected}
                className={`onboard-scan onboard-scan--selectable${selected ? ' onboard-scan--selected' : ''}${groupInner ? ' onboard-scan--group-inner' : ''}`}
                disabled={isBusy}
                key={item.id}
                onClick={() => toggleSelection(item.id)}
                type="button"
              >
                {contents}
              </button>
            ) : <div className={`onboard-scan${groupInner ? ' onboard-scan--group-inner' : ''}`} key={item.id}>{contents}</div>
          })}
            </Fragment>
          ))}
        </div>}
      </form>

      {sourceMode && file && (
        <div className="onboard-rotation">
          <FormInput id="replacement-rotation" label="Original rotation (degrees)" type="number" step="0.1" disabled={isBusy} value={replacementRotation} onChange={(event) => setReplacementRotation(event.target.value)} />
        </div>
      )}
      {sourceMode && status === 'replacing' && <p aria-live="polite" className="onboard-status" role="status">Replacing scan source.</p>}
      {sourceMode && status === 'checking' && <p aria-live="polite" className="onboard-status" role="status">Checking the image processor.</p>}
      {sourceMode && file && error && <p className="onboard-error" role="alert">{error}</p>}
      {sourceMode && cleanupMessage && <p className="onboard-status" role="status">{cleanupMessage}</p>}

      {!file && status === 'saving' && (
        <p aria-live="polite" className="onboard-status" role="status">
          Saving item.
        </p>
      )}
      {status === 'deleting' && (
        <p aria-live="polite" className="onboard-status" role="status">Deleting scans.</p>
      )}
      {status === 'editing' && (
        <p aria-live="polite" className="onboard-status" role="status">Saving changes.</p>
      )}
      {status === 'saved' && (
        <p aria-live="polite" className="onboard-status" role="status">
          {replacementSaved ? 'Source replaced. Publish the site, then open Source to remove old tiles from their channel.' : 'Item saved.'} <Link to="/spreads">Open Explorer</Link>
        </p>
      )}
      {error && !file && !mapMode && (
        <p className="onboard-error" role="alert">
          {error}
        </p>
      )}

      {editingItem && (
        <div className="onboard-preview">
          {editingItem.tileConfig && (editingItem.source || (editingItem.widthInches && editingItem.heightInches)) ? (
            <div className="viewer-layout">
              <Suspense fallback={<div className="viewer-canvas viewer-canvas--loading" role="status">Loading scan</div>}>
                <DeepZoomViewer
                  imagePath=""
                  tileConfig={editingItem.tileConfig}
                  widthInches={editingItem.source?.widthInches ?? editingItem.widthInches}
                  heightInches={editingItem.source?.heightInches ?? editingItem.heightInches}
                  title={editingItem.topic}
                  onMetricsChange={handleMetricsChange}
                  overlayReadings={{
                    zoomText: metrics?.zoomPercent != null ? `${metrics.zoomPercent}%` : '—',
                    gridText: metrics?.gridSquareSize ?? '—',
                  }}
                  regionEditor={{
                    regions: [{
                      id: editingItem.id,
                      title: editingItem.topic,
                      region: drafts[editingItem.id]?.region ?? editingItem.source?.region ?? {
                        x: 0, y: 0, width: editingItem.tileConfig.width, height: editingItem.tileConfig.height,
                      },
                    }],
                    activeId: editingItem.id,
                    disabled: isBusy,
                    onChange: (_id, region) => updateAreaDraft(editingItem, region),
                  }}
                />
              </Suspense>
            </div>
          ) : <p className="onboard-error" role="alert">This scan's source tiles are unavailable for editing.</p>}
        </div>
      )}
      {file && !sourceMode && !mapMode && !hasPreview && sourcePreview && (
        <div className="onboard-preview">
          <div className="onboard-rotation">
            <FormInput
              disabled={fieldsDisabled}
              id="scan-rotation"
              label="Rotation (degrees)"
              onChange={(event) => setRotation(event.target.value)}
              required
              step="0.1"
              type="number"
              value={rotation}
            />
          </div>
          {!Number.isFinite(rotationValue) && <p className="onboard-error" role="alert">Enter a valid rotation in degrees.</p>}
          <div className="viewer-layout onboard-source-preview">
            <Suspense fallback={<div className="viewer-canvas viewer-canvas--loading" role="status">Loading scan</div>}>
              <DeepZoomViewer
                imagePath={sourcePreview}
                sourcePixelsPerInch={400}
                sourceRotation={Number.isFinite(rotationValue) ? rotationValue : 0}
                contentRegion={sourcePreviewRegion ?? undefined}
                title="Source rotation preview"
                onMetricsChange={handleMetricsChange}
                overlayReadings={{
                  zoomText: metrics?.zoomPercent != null ? `${metrics.zoomPercent}%` : '—',
                  gridText: metrics?.gridSquareSize ?? '—',
                }}
              />
            </Suspense>
          </div>
        </div>
      )}
      {hasPreview && (
        <div className="onboard-preview">
          {previewItem ? (
            <>
              <div className="viewer-layout">
                <Suspense
                  fallback={
                    <div
                      className="viewer-canvas viewer-canvas--loading"
                      role="status"
                    >
                      Loading scan
                    </div>
                  }
                >
                  <DeepZoomViewer
                    imagePath={previewItem.imagePath}
                    tileConfig={previewItem.tileConfig}
                    widthInches={previewItem.widthInches}
                    heightInches={previewItem.heightInches}
                    title={previewItem.topic}
                    onMetricsChange={handleMetricsChange}
                    overlayReadings={{
                      zoomText: metrics?.zoomPercent != null ? `${metrics.zoomPercent}%` : '—',
                      gridText: metrics?.gridSquareSize ?? '—',
                    }}
                    regionEditor={spreads.length ? {
                      regions: spreads.map((spread) => ({ id: String(spread.id), title: spread.topic, region: spread.region })),
                      activeId: String(activeSpread),
                      disabled: isBusy || saveStarted,
                      onChange: (id, region) => updateSpread(Number(id), { region }),
                    } : undefined}
                  />
                </Suspense>
              </div>
            </>
          ) : status === 'error' ? (
            <div className="onboard-actions">
              <Button
                disabled={isBusy}
                onClick={() => void createTiles(previewId)}
                type="button"
              >
                Retry tiles
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}

export default UploadPage
