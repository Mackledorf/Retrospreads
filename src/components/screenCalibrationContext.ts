import { createContext, useContext } from 'react'

export type CalibrationContext = { pixelsPerInch: number | null; openCalibration: () => void }
export const ScreenCalibrationContext = createContext<CalibrationContext | null>(null)

export function useScreenCalibration(): CalibrationContext {
  const value = useContext(ScreenCalibrationContext)
  if (!value) throw new Error('Screen calibration is unavailable.')
  return value
}
