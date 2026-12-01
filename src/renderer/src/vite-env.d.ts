/// <reference types="vite/client" />
import type { MdeditApi } from '../../shared/types'

declare global {
  interface Window {
    api: MdeditApi
  }
}
