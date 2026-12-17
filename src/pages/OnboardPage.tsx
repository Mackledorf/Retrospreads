import { lazy, Suspense, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Button from '../components/Button'
import FormInput from '../components/FormInput'
import { isArchiveItemList } from '../data/items'
import type { ArchiveItem } from '../data/items'

const DeepZoomViewer = lazy(() => import('../components/DeepZoomViewer'))

type OnboardPageProps = {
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
}

type TiledResult = {
  item: ArchiveItem
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isCropResult(value: unknown): value is CropResult {
  return isRecord(value) && typeof value.previewId === 'string'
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

function OnboardPage({ onSaved }: OnboardPageProps) {
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [description, setDescription] = useState('')
  const [type, setType] = useState('')
  const [tags, setTags] = useState('')
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [previewItem, setPreviewItem] = useState<ArchiveItem | null>(null)
  const [status, setStatus] = useState<ProcessingStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const formRef = useRef<HTMLFormElement>(null)

  const isBusy =
    status === 'cropping' ||
    status === 'tiling' ||
    status === 'saving' ||
    status === 'discarding'
  const hasPreview = previewId !== null
  const fieldsDisabled = isBusy || hasPreview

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
    if (!file || !title.trim() || isBusy || hasPreview) {
      return
    }

    setError(null)
    setStatus('cropping')
    const metadata = {
      title: title.trim(),
      date,
      description,
      type: type.trim(),
      tags: tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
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
      setPreviewItem(null)
      setFile(null)
      setTitle('')
      setDate('')
      setDescription('')
      setType('')
      setTags('')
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
      setPreviewItem(null)
      setStatus('idle')
    } catch (caughtError) {
      setStatus('error')
      setError(errorMessage(caughtError))
    }
  }

  return (
    <section className="onboarder">
      <h1 className="visually-hidden">Onboarder</h1>

      <form
        className="onboard-form"
        onSubmit={handleProcess}
        ref={formRef}
      >
        <FormInput
          accept="image/png"
          disabled={fieldsDisabled}
          id="scan-file"
          label="PNG scan"
          onChange={handleFileChange}
          required
          type="file"
        />
        <div className="onboard-fields">
          <FormInput
            disabled={fieldsDisabled}
            id="scan-title"
            label="Title"
            onChange={(event) => setTitle(event.target.value)}
            required
            type="text"
            value={title}
          />
          <FormInput
            disabled={fieldsDisabled}
            id="scan-date"
            label="Date"
            onChange={(event) => setDate(event.target.value)}
            type="date"
            value={date}
          />
          <div className="form-field">
            <label htmlFor="scan-description">Description</label>
            <textarea
              disabled={fieldsDisabled}
              id="scan-description"
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              value={description}
            />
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
            type="text"
            value={type}
          />
          <FormInput
            disabled={fieldsDisabled}
            id="scan-tags"
            label="Tags"
            onChange={(event) => setTags(event.target.value)}
            type="text"
            value={tags}
          />
        </div>

        {!hasPreview && (
          <Button
            disabled={!file || !title.trim() || isBusy}
            type="submit"
          >
            Process scan
          </Button>
        )}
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
          Item saved. <Link to="/">Open Explorer</Link>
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
                />
              </Suspense>
              <aside className="viewer-details">
                <h2>{previewItem.title}</h2>
                <dl className="viewer-metadata">
                  <div>
                    <dt>Date</dt>
                    <dd>{previewItem.date}</dd>
                  </div>
                  <div>
                    <dt>Description</dt>
                    <dd>{previewItem.description}</dd>
                  </div>
                  {previewItem.widthInches !== undefined &&
                    previewItem.heightInches !== undefined && (
                      <div>
                        <dt>Size</dt>
                        <dd>
                          {previewItem.widthInches.toFixed(2)} ×{' '}
                          {previewItem.heightInches.toFixed(2)} in
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>Type</dt>
                      <dd>{previewItem.type}</dd>
                    </div>
                  <div>
                    <dt>Tags</dt>
                    <dd>
                      {previewItem.tags.length > 0 && (
                        <ul className="tag-list">
                          {previewItem.tags.map((tag) => (
                            <li key={tag}>{tag}</li>
                          ))}
                        </ul>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Tile levels</dt>
                    <dd>{previewItem.tileLevelCount}</dd>
                  </div>
                </dl>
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

export default OnboardPage
