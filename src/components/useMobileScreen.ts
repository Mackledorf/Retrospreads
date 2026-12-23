import { useSyncExternalStore } from 'react'

const MOBILE_SCREEN_QUERY = '(max-width: 48rem)'

function subscribe(onChange: () => void) {
  const media = window.matchMedia(MOBILE_SCREEN_QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

function getSnapshot() {
  return window.matchMedia(MOBILE_SCREEN_QUERY).matches
}

export function useMobileScreen() {
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
