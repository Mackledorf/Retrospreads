export const CALIBRATION_KEY = 'retrospreads.screen.calibration'
export const CARD_WIDTH_INCHES = 85.6 / 25.4

export type ScreenSignature = { density: number; width: number; height: number }
export type ScreenCalibration = ScreenSignature & { pixelsPerInch: number }

export function calibrateScreen(cardWidth: number, screen: ScreenSignature): ScreenCalibration {
  const pixelsPerInch = cardWidth / CARD_WIDTH_INCHES
  if (!Number.isFinite(pixelsPerInch) || pixelsPerInch < 20 || pixelsPerInch > 400 ||
      !Number.isFinite(screen.density) || screen.density <= 0 ||
      !Number.isFinite(screen.width) || screen.width <= 0 ||
      !Number.isFinite(screen.height) || screen.height <= 0) {
    throw new Error('The screen measurement is invalid.')
  }
  return { ...screen, pixelsPerInch }
}

export function parseCalibration(value: unknown, screen: ScreenSignature): ScreenCalibration | null {
  if (typeof value !== 'object' || value === null ||
      !('pixelsPerInch' in value) || typeof value.pixelsPerInch !== 'number' ||
      !('density' in value) || value.density !== screen.density ||
      !('width' in value) || value.width !== screen.width ||
      !('height' in value) || value.height !== screen.height) return null
  try {
    return calibrateScreen(value.pixelsPerInch * CARD_WIDTH_INCHES, screen)
  } catch {
    return null
  }
}
