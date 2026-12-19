import React from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

function App() { return <main><nav>DhoopDry</nav><h1>Find your best drying spot</h1><p>Weather, sun and local geometry in one clear recommendation.</p><p>Scientific analysis is being built. The API contract and synthetic development fixtures are ready.</p></main> }
createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
