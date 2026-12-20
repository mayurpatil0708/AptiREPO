import React from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource-variable/inter'
import './styles/app.css'
import './styles/print.css'
import { router } from './app/router.tsx'
import { ToastProvider } from './components/Toast.tsx'
import { applyPreferencesToDOM, getSettings, writePrefsMirror } from './store/preferences.ts'
import { reconcileAllOpenDeadlines } from './store/repository.ts'

getSettings()
  .then(s => {
    applyPreferencesToDOM(s)
    writePrefsMirror(s)
  })
  .catch(() => {})

reconcileAllOpenDeadlines().catch(() => {})

window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (document.documentElement.getAttribute('data-theme-pref') === 'system') {
    getSettings().then(applyPreferencesToDOM).catch(() => {})
  }
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>
  </React.StrictMode>,
)
