import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { completeOAuthCallback } from './oauth'
import './styles.css'

if (!completeOAuthCallback()) {
    createRoot(document.getElementById('root')!).render(
        <StrictMode>
            <App />
        </StrictMode>
    )
}
