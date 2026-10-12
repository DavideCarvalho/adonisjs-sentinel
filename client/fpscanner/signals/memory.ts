import { NA } from '../../../src/fpscanner/utils.js'

export function memory() {
  return (navigator as any).deviceMemory || NA
}
