import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './styles/tokens.css'
import './styles/global.css'
import './styles/components.css'
import App from './App.tsx'
import { ScreenCalibrationProvider } from './components/ScreenCalibration.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <ScreenCalibrationProvider><App /></ScreenCalibrationProvider>
    </BrowserRouter>
  </StrictMode>,
)
