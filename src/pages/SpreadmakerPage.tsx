import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties, DragEvent, KeyboardEvent, PointerEvent } from 'react'

type BookUploadType = 'pages' | 'spreads'
type SpreadmakerStep = 'choose' | 'book-setup' | 'book-viewer' | 'map-setup' | 'map-viewer'
type PdfDocument = { file: File; url: string }

const fileNameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const maxGridSize = 20
const dragStep = 24

function isPdf(file: File) {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
}

function GridDragHandle({
  axis,
  value,
  onChange,
}: {
  axis: 'columns' | 'rows'
  value: number
  onChange: (value: number) => void
}) {
  const dragStart = useRef<{ x: number; y: number; value: number } | null>(null)

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    dragStart.current = { x: event.clientX, y: event.clientY, value }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: PointerEvent<HTMLButtonElement>) {
    if (!dragStart.current) return
    const distance = axis === 'columns'
      ? event.clientX - dragStart.current.x
      : event.clientY - dragStart.current.y
    const delta = Math.trunc(distance / dragStep)
    onChange(Math.max(1, Math.min(maxGridSize, dragStart.current.value + delta)))
  }

  function handlePointerUp() {
    dragStart.current = null
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const increase = axis === 'columns'
      ? event.key === 'ArrowRight' || event.key === 'ArrowUp'
      : event.key === 'ArrowDown' || event.key === 'ArrowRight'
    const decrease = axis === 'columns'
      ? event.key === 'ArrowLeft' || event.key === 'ArrowDown'
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
    if (!increase && !decrease) return
    event.preventDefault()
    onChange(Math.max(1, Math.min(maxGridSize, value + (increase ? 1 : -1))))
  }

  return (
    <button
      aria-label={`Adjust map ${axis}`}
      aria-valuemax={maxGridSize}
      aria-valuemin={1}
      aria-valuenow={value}
      className={`spreadmaker-grid-handle spreadmaker-grid-handle--${axis}`}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      type="button"
    >
      {axis === 'columns' ? '↔' : '↕'}
    </button>
  )
}

function PdfPanel({
  document,
  label,
  side,
  isSpread = false,
}: {
  document: PdfDocument | undefined
  label: string
  side: 'left' | 'right'
  isSpread?: boolean
}) {
  if (!document) {
    return <div className={`spreadmaker-book-page spreadmaker-book-page--${side} spreadmaker-book-page--blank`} aria-label="Blank page" />
  }

  const source = `${document.url}#toolbar=0&navpanes=0&scrollbar=0&page=1&view=FitH`

  return (
    <div className={`spreadmaker-book-page spreadmaker-book-page--${side}`}>
      <object
        aria-label={`${label}: ${document.file.name}`}
        className={`spreadmaker-pdf${isSpread ? ' spreadmaker-pdf--spread' : ''}`}
        data={source}
        type="application/pdf"
      >
        <a href={document.url} rel="noreferrer" target="_blank">{document.file.name}</a>
      </object>
      <div className="spreadmaker-pdf-info">
        <span>{document.file.name}</span>
        <a href={document.url} rel="noreferrer" target="_blank">Open PDF</a>
      </div>
    </div>
  )
}

function SpreadmakerPage() {
  const [step, setStep] = useState<SpreadmakerStep>('choose')
  const [uploadType, setUploadType] = useState<BookUploadType>('pages')
  const [files, setFiles] = useState<File[]>([])
  const [documents, setDocuments] = useState<PdfDocument[]>([])
  const [fileError, setFileError] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [spreadIndex, setSpreadIndex] = useState(0)
  const [bookFold, setBookFold] = useState(0)
  const [faceWidth, setFaceWidth] = useState('8')
  const [faceHeight, setFaceHeight] = useState('10')
  const [columns, setColumns] = useState(1)
  const [rows, setRows] = useState(1)
  const [mapFold, setMapFold] = useState(0)
  const [mapRotationX, setMapRotationX] = useState(58)
  const [mapRotationY, setMapRotationY] = useState(-12)
  const [mapPreviewSize, setMapPreviewSize] = useState({ width: 0, height: 0 })
  const pdfInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const mapPreviewRef = useRef<HTMLDivElement>(null)
  const numericFaceWidth = Number(faceWidth)
  const numericFaceHeight = Number(faceHeight)
  const mapWidth = numericFaceWidth * columns
  const mapHeight = numericFaceHeight * rows

  useEffect(() => {
    folderInputRef.current?.setAttribute('webkitdirectory', '')
  }, [])

  useEffect(() => {
    const preview = mapPreviewRef.current
    if (!preview) return

    function updatePreviewSize(maxWidth: number) {
      const maxHeight = window.innerHeight * 0.42
      const width = Math.max(numericFaceWidth, 0.1) * columns
      const height = Math.max(numericFaceHeight, 0.1) * rows
      const scale = Math.min(maxWidth / width, maxHeight / height)
      const next = { width: width * scale, height: height * scale }
      setMapPreviewSize((current) =>
        Math.abs(current.width - next.width) < 1 && Math.abs(current.height - next.height) < 1
          ? current
          : next,
      )
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry) updatePreviewSize(entry.contentRect.width)
    })
    const handleWindowResize = () => updatePreviewSize(mapPreviewRef.current?.clientWidth ?? 0)
    observer.observe(preview)
    window.addEventListener('resize', handleWindowResize)
    updatePreviewSize(preview.clientWidth)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', handleWindowResize)
    }
  }, [columns, numericFaceHeight, numericFaceWidth, rows, step])

  useEffect(() => {
    const nextDocuments = files.map((file) => ({ file, url: URL.createObjectURL(file) }))
    setDocuments(nextDocuments)
    return () => nextDocuments.forEach(({ url }) => URL.revokeObjectURL(url))
  }, [files])

  function loadFiles(fileList: FileList | File[]) {
    const selected = Array.from(fileList)
    const pdfs = selected
      .filter(isPdf)
      .sort((a, b) => fileNameOrder.compare(a.webkitRelativePath || a.name, b.webkitRelativePath || b.name))
    setFiles(pdfs)
    setSpreadIndex(0)
    setFileError(
      selected.length > pdfs.length
        ? `${selected.length - pdfs.length} non-PDF file${selected.length - pdfs.length === 1 ? '' : 's'} ignored.`
        : pdfs.length === 0
          ? 'Choose at least one PDF.'
          : null,
    )
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.currentTarget.files) loadFiles(event.currentTarget.files)
    event.currentTarget.value = ''
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setIsDragging(false)
    loadFiles(event.dataTransfer.files)
  }

  function startBook() {
    setFiles([])
    setDocuments([])
    setFileError(null)
    setStep('book-setup')
  }

  const spreadCount = uploadType === 'pages'
    ? Math.ceil((files.length + 1) / 2)
    : files.length
  const leftPage = uploadType === 'pages'
    ? documents[spreadIndex * 2 - 1]
    : undefined
  const rightPage = uploadType === 'pages'
    ? documents[spreadIndex === 0 ? 0 : spreadIndex * 2]
    : undefined
  const wholeSpread = uploadType === 'spreads' ? documents[spreadIndex] : undefined
  const mapGridStyle = {
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
    width: mapPreviewSize.width > 0 ? `${mapPreviewSize.width}px` : '100%',
    height: mapPreviewSize.height > 0 ? `${mapPreviewSize.height}px` : 'auto',
    aspectRatio: mapWidth > 0 && mapHeight > 0 ? `${mapWidth} / ${mapHeight}` : '1 / 1',
  } as CSSProperties
  const mapStageStyle = {
    '--map-rotation-x': `${mapRotationX}deg`,
    '--map-rotation-y': `${mapRotationY}deg`,
  } as CSSProperties

  return (
    <main className="spreadmaker">
      <div className="spreadmaker__header">
        <h1>Spreadmaker</h1>
        {step !== 'choose' && (
          <button
            className="spreadmaker-button spreadmaker-button--quiet"
            onClick={() => {
              if (step === 'book-viewer') setStep('book-setup')
              else if (step === 'map-viewer') setStep('map-setup')
              else setStep('choose')
            }}
            type="button"
          >
            Back
          </button>
        )}
      </div>

      {step === 'choose' && (
        <section aria-labelledby="spreadmaker-start-title" className="spreadmaker-start">
          <h2 id="spreadmaker-start-title">Choose a format</h2>
          <div className="spreadmaker-choice-row">
            <button className="spreadmaker-button spreadmaker-choice" onClick={startBook} type="button">
              Book
            </button>
            <button
              className="spreadmaker-button spreadmaker-choice"
              onClick={() => setStep('map-setup')}
              type="button"
            >
              Map
            </button>
          </div>
        </section>
      )}

      {step === 'book-setup' && (
        <section aria-labelledby="book-setup-title" className="spreadmaker-setup">
          <h2 id="book-setup-title">Book</h2>
          <fieldset className="spreadmaker-upload-types">
            <legend>Upload Type</legend>
            {(['pages', 'spreads'] as const).map((type) => (
              <button
                aria-pressed={uploadType === type}
                className={`spreadmaker-button${uploadType === type ? ' is-selected' : ''}`}
                key={type}
                onClick={() => {
                  setUploadType(type)
                  setSpreadIndex(0)
                }}
                type="button"
              >
                {type === 'pages' ? 'Pages' : 'Spreads'}
              </button>
            ))}
          </fieldset>

          <div
            className={`spreadmaker-dropzone${isDragging ? ' is-dragging' : ''}`}
            onDragEnter={(event) => {
              event.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false)
            }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={handleDrop}
          >
            <p>Drop PDF files here</p>
            <div className="spreadmaker-choice-row">
              <button
                className="spreadmaker-button spreadmaker-button--accent"
                onClick={() => pdfInputRef.current?.click()}
                type="button"
              >
                Choose PDFs
              </button>
              <button
                className="spreadmaker-button spreadmaker-button--quiet"
                onClick={() => folderInputRef.current?.click()}
                type="button"
              >
                Choose folder
              </button>
            </div>
            <input
              accept=".pdf,application/pdf"
              className="spreadmaker-hidden-input"
              multiple
              onChange={handleFileChange}
              ref={pdfInputRef}
              type="file"
            />
            <input
              accept=".pdf,application/pdf"
              className="spreadmaker-hidden-input"
              multiple
              onChange={handleFileChange}
              ref={folderInputRef}
              type="file"
            />
          </div>
          <p className="spreadmaker-note">Embedded PDF preview depends on browser support.</p>

          {files.length > 0 && (
            <div className="spreadmaker-file-summary" aria-live="polite">
              <span>{files.length} PDF{files.length === 1 ? '' : 's'}</span>
              <ul>
                {files.map((file) => {
                  const filePath = file.webkitRelativePath || file.name
                  return <li key={`${filePath}-${file.lastModified}`}>{filePath}</li>
                })}
              </ul>
            </div>
          )}
          {fileError && <p className="spreadmaker-message" role="status">{fileError}</p>}
          <div className="spreadmaker-actions">
            <button
              className="spreadmaker-button spreadmaker-button--accent"
              disabled={files.length === 0}
              onClick={() => setStep('book-viewer')}
              type="button"
            >
              View book
            </button>
          </div>
        </section>
      )}

      {step === 'book-viewer' && (
        <section aria-labelledby="book-viewer-title" className="spreadmaker-viewer">
          <div className="spreadmaker-viewer__heading">
            <h2 id="book-viewer-title">Book preview</h2>
            <span>{spreadCount > 0 ? `Spread ${spreadIndex + 1} of ${spreadCount}` : 'No pages selected'}</span>
          </div>
          <div className="spreadmaker-book-stage">
            <div className="spreadmaker-book" style={{ '--book-fold-angle': `${bookFold}deg` } as CSSProperties}>
              {uploadType === 'spreads' ? (
                <>
                  <PdfPanel document={wholeSpread} isSpread label="Left half" side="left" />
                  <PdfPanel document={wholeSpread} isSpread label="Right half" side="right" />
                </>
              ) : (
                <>
                  <PdfPanel document={leftPage} label="Left page" side="left" />
                  <PdfPanel document={rightPage} label="Right page" side="right" />
                </>
              )}
            </div>
          </div>
          <div className="spreadmaker-viewer-controls">
            <div className="spreadmaker-choice-row">
              <button
                className="spreadmaker-button spreadmaker-button--quiet"
                disabled={spreadIndex <= 0}
                onClick={() => setSpreadIndex((index) => Math.max(0, index - 1))}
                type="button"
              >
                Previous spread
              </button>
              <button
                className="spreadmaker-button spreadmaker-button--quiet"
                disabled={spreadIndex >= spreadCount - 1}
                onClick={() => setSpreadIndex((index) => Math.min(spreadCount - 1, index + 1))}
                type="button"
              >
                Next spread
              </button>
            </div>
            <label className="spreadmaker-range">
              Fold
              <input
                max="140"
                min="0"
                onChange={(event) => setBookFold(Number(event.currentTarget.value))}
                type="range"
                value={bookFold}
              />
              <output>{bookFold}°</output>
            </label>
          </div>
        </section>
      )}

      {step === 'map-setup' && (
        <section aria-labelledby="map-setup-title" className="spreadmaker-setup spreadmaker-map-setup">
          <h2 id="map-setup-title">Map</h2>
          <div className="spreadmaker-map-layout">
            <div className="spreadmaker-map-form">
              <label>
                Face width (in)
                <input
                  min="0.1"
                  onChange={(event) => setFaceWidth(event.currentTarget.value)}
                  step="0.1"
                  type="number"
                  value={faceWidth}
                />
              </label>
              <label>
                Face height (in)
                <input
                  min="0.1"
                  onChange={(event) => setFaceHeight(event.currentTarget.value)}
                  step="0.1"
                  type="number"
                  value={faceHeight}
                />
              </label>
              <p>{columns} × {rows} faces</p>
              <p>Document size: {mapWidth.toFixed(1)} × {mapHeight.toFixed(1)} in</p>
              <p>Drag the blue arrows to add or remove faces.</p>
            </div>
            <div className="spreadmaker-map-preview-wrap" ref={mapPreviewRef}>
              <div className="spreadmaker-map-preview">
                <div
                  aria-label={`${columns} columns by ${rows} rows`}
                  className="spreadmaker-map-grid"
                  role="grid"
                  style={mapGridStyle}
                >
                  {Array.from({ length: columns * rows }, (_, index) => (
                    <div
                      aria-label={`Face ${index + 1}`}
                      className="spreadmaker-map-face"
                      key={index}
                      role="gridcell"
                    />
                  ))}
                </div>
                <GridDragHandle axis="columns" onChange={setColumns} value={columns} />
                <GridDragHandle axis="rows" onChange={setRows} value={rows} />
              </div>
            </div>
          </div>
          <div className="spreadmaker-actions">
            <button
              className="spreadmaker-button spreadmaker-button--accent"
              disabled={!Number.isFinite(numericFaceWidth) || !Number.isFinite(numericFaceHeight) || numericFaceWidth <= 0 || numericFaceHeight <= 0}
              onClick={() => setStep('map-viewer')}
              type="button"
            >
              View map
            </button>
          </div>
        </section>
      )}

      {step === 'map-viewer' && (
        <section aria-labelledby="map-viewer-title" className="spreadmaker-viewer">
          <div className="spreadmaker-viewer__heading">
            <h2 id="map-viewer-title">Map preview</h2>
            <span>{mapWidth.toFixed(1)} × {mapHeight.toFixed(1)} in</span>
          </div>
          <div className="spreadmaker-map-stage" style={mapStageStyle}>
            <div
              aria-label={`${columns} columns by ${rows} rows`}
              className="spreadmaker-map-grid spreadmaker-map-grid--3d"
              role="grid"
              style={{ ...mapGridStyle, '--map-fold-angle': `${mapFold}deg` } as CSSProperties}
            >
              {Array.from({ length: columns * rows }, (_, index) => (
                <div
                  aria-label={`Face ${index + 1}`}
                  className="spreadmaker-map-face"
                  key={index}
                  role="gridcell"
                  style={{
                    transform: `rotateY(${index % columns % 2 === 0 ? mapFold : -mapFold}deg)`,
                    transformOrigin: `${index % columns % 2 === 0 ? 'right' : 'left'} center`,
                  }}
                />
              ))}
            </div>
          </div>
          <div className="spreadmaker-viewer-controls spreadmaker-map-controls">
            <label className="spreadmaker-range">
              Fold
              <input
                max="70"
                min="0"
                onChange={(event) => setMapFold(Number(event.currentTarget.value))}
                type="range"
                value={mapFold}
              />
              <output>{mapFold}°</output>
            </label>
            <label className="spreadmaker-range">
              Tilt
              <input
                max="85"
                min="0"
                onChange={(event) => setMapRotationX(Number(event.currentTarget.value))}
                type="range"
                value={mapRotationX}
              />
              <output>{mapRotationX}°</output>
            </label>
            <label className="spreadmaker-range">
              Rotate
              <input
                max="45"
                min="-45"
                onChange={(event) => setMapRotationY(Number(event.currentTarget.value))}
                type="range"
                value={mapRotationY}
              />
              <output>{mapRotationY}°</output>
            </label>
          </div>
        </section>
      )}
    </main>
  )
}

export default SpreadmakerPage
