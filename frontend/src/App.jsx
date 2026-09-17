import { useState, useEffect } from 'react'
import './App.css'
import AuthPage from './AuthPage'

function App() {
  return (
    <AuthPage
      onAuthSuccess={(data, mode) => {
        console.log('Authenticated:', data, mode)
      }}
    />
  )
}

export default App