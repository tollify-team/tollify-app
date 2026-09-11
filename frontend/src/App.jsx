import { useState, useEffect } from 'react'
import './App.css'

function App() {
  const [status, setStatus] = useState('Checking backend...')

  useEffect(() => {
    fetch('http://127.0.0.1:8000/api/health/')
      .then((response) => response.json())
      .then((data) => setStatus(data.status))
      .catch((error) => setStatus('Error connecting to backend: ' + error.message))
  }, [])

  return (
    <div style={{ textAlign: 'center', marginTop: '50px' }}>
      <h1>Tollify</h1>
      <p>Backend status: <strong>{status}</strong></p>
    </div>
  )
}

export default App