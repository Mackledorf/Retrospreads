import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { CALIBRATION_KEY, calibrateScreen, CARD_WIDTH_INCHES, parseCalibration } from '../data/screenCalibration'
import type { ScreenCalibration as Calibration } from '../data/screenCalibration'
import Button from './Button'
import { ScreenCalibrationContext } from './screenCalibrationContext'
import { useMobileScreen } from './useMobileScreen'

function currentScreen() {
  return { density: window.devicePixelRatio, width: window.screen.width, height: window.screen.height }
}

function readCalibration(): { calibration: Calibration | null; error: string | null } {
  try {
    const saved = window.localStorage.getItem(CALIBRATION_KEY)
    if (saved === null) return { calibration: null, error: null }
    const calibration = parseCalibration(JSON.parse(saved), currentScreen())
    return {
      calibration,
      error: calibration ? null : 'Saved screen measurement is invalid or screen settings changed. Measure again.',
    }
  } catch {
    return { calibration: null, error: 'Screen measurement could not be loaded.' }
  }
}

export function ScreenCalibrationProvider({ children }: { children: ReactNode }) {
  const location = useLocation()
  const mobile = useMobileScreen()
  const [initial] = useState(readCalibration)
  const [calibration, setCalibration] = useState(initial.calibration)
  const [error, setError] = useState(initial.error)
  const [open, setOpen] = useState(false)
  const [cardWidth, setCardWidth] = useState(Math.round((initial.calibration?.pixelsPerInch ?? 96) * CARD_WIDTH_INCHES))
  const prompted = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const line = useRef<HTMLDivElement>(null)
  const openCalibration = useCallback(() => setOpen(true), [])

  useEffect(() => {
    if (!mobile && !prompted.current && !calibration && /^\/spreads\/[^/]+\/?$/.test(location.pathname)) {
      prompted.current = true
      setOpen(true)
    }
  }, [calibration, location.pathname, mobile])

  useEffect(() => {
    const checkScreen = () => {
      if (calibration && !parseCalibration(calibration, currentScreen())) {
        setCalibration(null)
        setError('Screen settings changed. Measure the screen again for true size.')
        prompted.current = false
      }
    }
    window.addEventListener('resize', checkScreen)
    return () => window.removeEventListener('resize', checkScreen)
  }, [calibration])

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !mobile && !element.open) element.showModal()
    if ((!open || mobile) && element.open) element.close()
  }, [open, mobile])

  function save() {
    try {
      if (!line.current) throw new Error('Screen measurement is unavailable.')
      const next = calibrateScreen(line.current.getBoundingClientRect().width, currentScreen())
      window.localStorage.setItem(CALIBRATION_KEY, JSON.stringify(next))
      setCalibration(next)
      setError(null)
      setOpen(false)
    } catch {
      setError('Screen measurement could not be saved.')
    }
  }

  return (
    <ScreenCalibrationContext.Provider value={{ pixelsPerInch: calibration?.pixelsPerInch ?? null, openCalibration }}>
      {children}
      <dialog ref={dialog} className="screen-calibration" onCancel={() => setOpen(false)}>
        <h2>Measure screen</h2>
        <p>Adjust the line to match the long edge of a standard payment card.</p>
        <p>Measure again after changing screens or browser zoom.</p>
        <div ref={line} className="screen-calibration__line" style={{ width: `${cardWidth}px` }} />
        <label htmlFor="screen-card-width">Card width</label>
        <input id="screen-card-width" type="range" min="140" max="700" value={cardWidth}
          onChange={(event) => setCardWidth(Number(event.target.value))} />
        <div className="screen-calibration__actions">
          <Button onClick={() => setOpen(false)} variant="quiet">Later</Button>
          <Button onClick={save}>Save</Button>
        </div>
        {error && <p role="alert">{error}</p>}
      </dialog>
      {error && !open && <p className="screen-calibration__error" role="alert">{error}</p>}
    </ScreenCalibrationContext.Provider>
  )
}
