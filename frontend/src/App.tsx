import { useState } from 'react'
import { AppLayout } from './app/AppLayout'
import { AuthProvider } from './features/auth/AuthProvider'
import { HomePage } from './features/homepage/HomePage'
import { LocaleProvider } from './shared/i18n/LocaleProvider'

export default function App() {
  const [heroVisible, setHeroVisible] = useState(true)

  return (
    <LocaleProvider>
      <AuthProvider>
        <AppLayout headerHidden={heroVisible}>
          <HomePage onHeroVisibilityChange={setHeroVisible} />
        </AppLayout>
      </AuthProvider>
    </LocaleProvider>
  )
}
