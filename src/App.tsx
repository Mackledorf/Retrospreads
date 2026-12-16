import { Route, Routes } from 'react-router-dom'
import PageLayout from './components/PageLayout'
import AboutPage from './pages/AboutPage'
import BrowsePage from './pages/BrowsePage'
import ItemPage from './pages/ItemPage'
import NotFoundPage from './pages/NotFoundPage'

function App() {
  return (
    <PageLayout>
      <Routes>
        <Route path="/" element={<BrowsePage />} />
        <Route path="/items/:id" element={<ItemPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </PageLayout>
  )
}

export default App
