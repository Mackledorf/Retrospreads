import { useEffect, useState } from 'react'
import { Route, Routes } from 'react-router-dom'
import PageLayout from './components/PageLayout'
import AboutPage from './pages/AboutPage'
import BrowsePage from './pages/BrowsePage'
import ItemPage from './pages/ItemPage'
import NotFoundPage from './pages/NotFoundPage'
import OnboardPage from './pages/OnboardPage'
import { isArchiveItemList } from './data/items'
import type { ArchiveItem } from './data/items'

function App() {
  const [items, setItems] = useState<ArchiveItem[] | null>(null)
  const [itemsError, setItemsError] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    async function loadItems() {
      try {
        const response = await fetch('/items.json', { cache: 'no-store' })
        if (!response.ok) {
          throw new Error(`Archive data request failed (${response.status}).`)
        }

        const data: unknown = await response.json()
        if (!isArchiveItemList(data)) {
          throw new Error('Archive data is invalid.')
        }

        if (active) {
          setItems(data)
        }
      } catch (error) {
        if (active) {
          setItemsError(
            error instanceof Error
              ? error.message
              : 'Archive data could not be loaded.',
          )
        }
      }
    }

    void loadItems()
    return () => {
      active = false
    }
  }, [])

  return (
    <PageLayout>
      {itemsError ? (
        <p role="alert">{itemsError}</p>
      ) : items === null ? (
        <p role="status">Loading archive.</p>
      ) : (
        <Routes>
          <Route path="/" element={<BrowsePage items={items} />} />
          <Route path="/items/:id" element={<ItemPage items={items} />} />
          <Route
            path="/onboard"
            element={
              <OnboardPage
                onSaved={(item) =>
                  setItems((currentItems) =>
                    currentItems
                      ? [...currentItems, item]
                      : [item],
                  )
                }
              />
            }
          />
          <Route path="/about" element={<AboutPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      )}
    </PageLayout>
  )
}

export default App
