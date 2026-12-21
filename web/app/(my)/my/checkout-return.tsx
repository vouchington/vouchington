'use client'

import { useEffect } from 'react'

export function CheckoutReturn() {
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('checkout') !== 'success') return
    url.searchParams.delete('checkout')
    url.searchParams.delete('session_id')
    window.history.replaceState(null, '', url)
  }, [])
  return null
}
