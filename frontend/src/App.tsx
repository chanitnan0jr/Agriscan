import { BrowserRouter } from 'react-router'
import { AppRoutes } from './app/AppRoutes'
import { PageBoundary } from './app/PageBoundary'
import { AuthProvider } from './features/auth/AuthProvider'
import { LocaleProvider } from './shared/i18n/LocaleProvider'

export default function App() {
  return (
    <LocaleProvider>
      <PageBoundary>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </PageBoundary>
    </LocaleProvider>
  )
}
