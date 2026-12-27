import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { applyZoom, readZoom } from './lib/zoom'
import { installTableTools } from './components/tableTools'

applyZoom(readZoom())
// Tri et filtre sur chaque colonne de tous les tableaux
installTableTools()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
