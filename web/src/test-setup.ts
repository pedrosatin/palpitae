import '@testing-library/jest-dom'
import { beforeAll, beforeEach } from 'vitest'
import { loadBaseUiOverlays } from './lib/loadBaseUiOverlays'
import { appQueryClient } from './lib/queryClient'

if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = () => null
}

beforeAll(async () => {
  await loadBaseUiOverlays()
})

beforeEach(() => {
  appQueryClient.clear()
})
