import { NA } from '../../../src/fpscanner/utils.js'

export function cpuCount() {
  return navigator.hardwareConcurrency || NA
}
