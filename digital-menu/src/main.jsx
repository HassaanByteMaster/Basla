import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// الخطوط على نفس الموقع: أسرع، ومبتعتمدش على جوجل، وبتشتغل أوفلاين في اللوحة
import '@fontsource-variable/readex-pro/wght.css'
import '@fontsource/lalezar/arabic-400.css'
import '@fontsource/lalezar/latin-400.css'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
