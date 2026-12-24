import { createRoot } from 'react-dom/client'
import App from './App'
import '@fontsource-variable/manrope/index.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import './styles/base.css'
import './styles/asterra.css'
import './styles/interface.css'

import { useApp } from './store/useAppStore'

let theme
try { theme = localStorage.getItem('dw-theme') } catch { /* private session */ }
useApp.getState().setTheme(theme)

createRoot(document.getElementById('root')).render(<App />)
