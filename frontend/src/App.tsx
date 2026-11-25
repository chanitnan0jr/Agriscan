import { BrowserRouter } from 'react-router'
import { AppRoutes } from './app/AppRoutes'
import { AuthProvider } from './features/auth/AuthProvider'
import { LocaleProvider } from './shared/i18n/LocaleProvider'

export default function App() {
  return (
    <LocaleProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </LocaleProvider>
  )
}
