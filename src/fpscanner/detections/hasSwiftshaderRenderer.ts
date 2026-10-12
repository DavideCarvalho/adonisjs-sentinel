import type { Fingerprint } from '../types.js'

export function hasSwiftshaderRenderer(fingerprint: Fingerprint) {
  return fingerprint.signals.graphics.webGL.renderer.includes('SwiftShader')
}
