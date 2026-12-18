import { lazy, Suspense, useCallback, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Button from '../components/Button'
import FormInput from '../components/FormInput'
import { formatScanSize, getItemYear, isArchiveItemList } from '../data/items'
import type { ArchiveItem } from '../data/items'

const DeepZoomViewer = lazy(() => import('../components/DeepZoomViewer'))

type UploadPageProps = {
  onSaved: (item: ArchiveItem) => void
}

type ProcessingStatus =
  | 'idle'
  | 'cropping'
  | 'tiling'
  | 'ready'
  | 'saving'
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
    throw new Error(message)
  }
  return result
}

function errorMessage(error: unknown): string {
  if (error instanceof TypeError) {
    return 'Could not reach the local image processor. Start it in a second terminal and try again.'
  }
  return error instanceof Error ? error.message : 'The scan could not be processed.'
}

function UploadPage({ onSaved }: UploadPageProps) {
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [year, setYear] = useState('')
  const [type, setType] = useState('')
  const [tags, setTags] = useState('')
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [croppedSize, setCroppedSize] = useState<CropResult | null>(null)
  const [previewItem, setPreviewItem] = useState<ArchiveItem | null>(null)
  const [status, setStatus] = useState<ProcessingStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [metrics, setMetrics] = useState<{
    zoomPercent: number
    gridSquareSize: string
  } | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const handleMetricsChange = useCallback(
    (zoomPercent: number, gridSquareSize: string) => {
      setMetrics({ zoomPercent, gridSquareSize })
    },
    [],
  )

  const isBusy =
    status === 'cropping' ||
    status === 'tiling' ||
    status === 'saving' ||
    status === 'discarding'
  const hasPreview = previewId !== null
  const fieldsDisabled = isBusy || hasPreview
  const parsedTags = tags.split(',').map((tag) => tag.trim()).filter(Boolean)
  const hasRequiredDetails = Boolean(title.trim() && year.trim() && type.trim() && parsedTags.length)
  const isProcessReady = Boolean(file && hasRequiredDetails)

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setFile(event.target.files?.[0] ?? null)
    setError(null)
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
    if (!file || !hasRequiredDetails || isBusy || hasPreview) {
      return
    }

    setError(null)
    setStatus('cropping')
    const metadata = {
      title: title.trim(),
      date: year,
      type: type.trim(),
      tags: parsedTags,
    }

    try {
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
      setCroppedSize(result)
      await createTiles(result.previewId)
    } catch (caughtError) {
      setStatus('error')
      setError(errorMessage(caughtError))
    }
  }

  async function handleSave() {
    if (!previewId || !previewItem || isBusy) {
      return
    }

    setStatus('saving')
    setError(null)
    try {
      const response = await fetch(`/api/previews/${previewId}/save`, {
        method: 'POST',
      })
      await readResponse(response)
      onSaved(previewItem)
      setPreviewId(null)
      setCroppedSize(null)
      setPreviewItem(null)
      setFile(null)
      setTitle('')
      setYear('')
      setType('')
      setTags('')
      setMetrics(null)
      formRef.current?.reset()
      setStatus('saved')
    } catch (caughtError) {
      setStatus('error')
      setError(errorMessage(caughtError))
    }
  }

  async function handleDiscard() {
    if (!previewId || isBusy) {
      return
    }

    setStatus('discarding')
    setError(null)
    try {
      const response = await fetch(`/api/previews/${previewId}`, {
        method: 'DELETE',
      })
      await readResponse(response)
      setPreviewId(null)
      setCroppedSize(null)
      setPreviewItem(null)
      setMetrics(null)
      setStatus('idle')
    } catch (caughtError) {
      setStatus('error')
      setError(errorMessage(caughtError))
    }
  }

  return (
    <section className="onboarder">
      <h1 className="visually-hidden">Upload</h1>

      <form
        className="onboard-form"
        onSubmit={handleProcess}
        ref={formRef}
      >
        <div aria-label="Upload controls" className="explorer-toolbar upload-toolbar">
          <button
            className={`upload-toolbar__button upload-toolbar__upload${file ? ' upload-toolbar__upload--selected' : ''}`}
            disabled={fieldsDisabled}
            onClick={() => fileInputRef.current?.click()}
            type="button"
          >
            Upload
          </button>
          <input
            accept="image/png"
            disabled={fieldsDisabled}
            hidden
            id="scan-file"
            onChange={handleFileChange}
            ref={fileInputRef}
            type="file"
          />
          <output
            aria-label="Selected file"
            className={`explorer-search upload-toolbar__filename${file ? '' : ' upload-toolbar__filename--empty'}`}
          >
            <span>{file?.name ?? ''}</span>
          </output>
          <button
            className={`upload-toolbar__button upload-toolbar__process${isProcessReady ? ' upload-toolbar__process--selected' : ' upload-toolbar__process--incomplete'}`}
            disabled={!isProcessReady || fieldsDisabled}
            type="submit"
          >
            Process scan
          </button>
        </div>
        <div className={`onboard-fields${file ? '' : ' onboard-fields--empty'}`}>
          <FormInput
            disabled={fieldsDisabled}
            id="scan-title"
            label="Name"
            onChange={(event) => setTitle(event.target.value)}
            required
            type="text"
            value={title}
          />
          <FormInput
            disabled={fieldsDisabled}
            id="scan-year"
            inputMode="numeric"
            label="Year"
            maxLength={4}
            onChange={(event) => setYear(event.target.value)}
            pattern="[0-9]{4}"
            required
            type="text"
            value={year}
          />
          <div className="form-field">
            <span className="upload-field-label">Size</span>
            <output className={croppedSize ? 'upload-size' : 'upload-size upload-size--empty'}>
              {croppedSize
                ? formatScanSize(croppedSize.widthInches, croppedSize.heightInches)
                : '—'}
            </output>
          </div>
          <FormInput
            disabled={fieldsDisabled}
            id="scan-type"
            label="Type"
            onChange={(event) => {
              event.target.setCustomValidity('')
              setType(event.target.value)
            }}
            onInvalid={(event) =>
              event.currentTarget.setCustomValidity('Enter one type without commas.')
            }
            pattern="[^,]*"
            required
            type="text"
            value={type}
          />
          <FormInput
            disabled={fieldsDisabled}
            id="scan-tags"
            label="Tags"
            onChange={(event) => setTags(event.target.value)}
            required
            type="text"
            value={tags}
          />
        </div>
      </form>

      {status === 'cropping' && (
        <p aria-live="polite" className="onboard-status" role="status">
          Cropping transparent margins.
        </p>
      )}
      {status === 'tiling' && (
        <p aria-live="polite" className="onboard-status" role="status">
          Creating tile levels.
        </p>
      )}
      {status === 'saving' && (
        <p aria-live="polite" className="onboard-status" role="status">
          Saving item.
        </p>
      )}
      {status === 'discarding' && (
        <p aria-live="polite" className="onboard-status" role="status">
          Discarding preview.
        </p>
      )}
      {status === 'saved' && (
        <p aria-live="polite" className="onboard-status" role="status">
          Item saved. <Link to="/spreads">Open Explorer</Link>
        </p>
      )}
      {error && (
        <p className="onboard-error" role="alert">
          {error}
        </p>
      )}

      {hasPreview && (
        <div className="onboard-preview">
          {previewItem ? (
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
                  title={previewItem.title}
                  onMetricsChange={handleMetricsChange}
                />
              </Suspense>
              <aside aria-label="Scan details" className="viewer-details">
                <div className="viewer-footer">
                  <span className="viewer-zoom" aria-label={`Zoom: ${metrics ? `${metrics.zoomPercent}%` : 'unavailable'}`}>
                    {metrics ? `${metrics.zoomPercent}%` : '—'}
                  </span>
                  <time dateTime={previewItem.date}>{getItemYear(previewItem.date)}</time>
                  <span className="viewer-size">
                    {previewItem.widthInches !== undefined && previewItem.heightInches !== undefined
                      ? formatScanSize(previewItem.widthInches, previewItem.heightInches)
                      : '—'}
                  </span>
                  <span className="viewer-type">{previewItem.type ?? ''}</span>
                  <span className="viewer-grid-size" aria-label={`Grid square size: ${metrics?.gridSquareSize ?? 'unavailable'}`}>
                    {metrics?.gridSquareSize ?? '—'}
                  </span>
                </div>
              </aside>
            </div>
          ) : (
            <p className="onboard-status" role="status">
              The scan was cropped. Retry tile creation or discard this preview.
            </p>
          )}
          <div className="onboard-actions">
            {previewItem ? (
              <Button
                disabled={isBusy}
                onClick={() => void handleSave()}
                type="button"
              >
                Save
              </Button>
            ) : (
              <Button
                disabled={isBusy}
                onClick={() => void createTiles(previewId)}
                type="button"
              >
                Retry tiles
              </Button>
            )}
            <Button
              disabled={isBusy}
              onClick={() => void handleDiscard()}
              type="button"
              variant="quiet"
            >
              Discard
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

export default UploadPage
