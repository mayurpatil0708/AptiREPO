import React from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource-variable/inter'
import './styles/app.css'
import './styles/print.css'
import { router } from './app/router.tsx'
import { AuthGate } from './app/auth.tsx'
import { ToastProvider } from './components/Toast.tsx'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ToastProvider>
      <AuthGate>
        <RouterProvider router={router} />
      </AuthGate>
    </ToastProvider>
  </React.StrictMode>,
)
