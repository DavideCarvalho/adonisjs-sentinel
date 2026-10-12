export function playwright() {
  // Sentinel: `__pwClock` is set by page.clock, which needs no exposed binding (upstream PR #93)
  return ['__pwInitScripts', '__playwright__binding__', '__pwClock'].some((name) => name in window)
}
