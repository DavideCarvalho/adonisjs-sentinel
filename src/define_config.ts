import type { SentinelConfig, SentinelConfigInput } from './types.js'

/**
 * Key of the sandbox and of the examples. It is public, so it is refused
 * in production.
 */
export const DEFAULT_FINGERPRINT_KEY = '__DEFAULT_FPSCANNER_KEY__'

const DEFAULTS: SentinelConfig = {
  // Logs what would have been blocked: switch to 'block' once the logs
  // show no false positives
  mode: 'count',
  login: {
    accountField: 'email',
    rateLimit: true,
    // High: an IPv4 is often shared (mobile CGNAT, office NAT, VPN), and a
    // neighbour's failures must not block a good password
    maxAttemptsPerIp: 50,
    maxAttemptsPerAccountAndIp: 5,
    maxAttemptsPerAccount: false,
    maxAttemptsPerDevice: false,
    windowDuration: '15 mins',
    blockDuration: '30 mins',
  },
  signup: {
    emailField: 'email',
    blockDisposableEmails: true,
    // Shared IPv4 (CGNAT, NAT): several real people can sign up from one IP
    maxSignupsPerIp: 10,
    windowDuration: '1 hour',
    maxSignupsPerDevice: false,
    deviceWindowDuration: '24 hours',
    blockDuration: '1 hour',
  },
  fingerprint: {
    enabled: false,
    encryptionKey: '',
    headerName: 'x-fp-token',
    maxAgeMs: 60_000,
    clockSkewMs: 300_000,
    blockAiAgents: false,
    ignoreRules: [],
    maxTokensPerIp: 30,
    windowDuration: '1 min',
    blockDuration: '10 mins',
  },
  beacon: {
    maxPerIp: 15,
    windowDuration: '1 min',
    blockDuration: '10 mins',
  },
  logging: {
    enabled: true,
    account: 'hash',
    evidence: false,
  },
  weights: {
    failedBrowserCheck: 1,
    automatedBrowser: 5,
    disposableEmail: 3,
  },
}

/**
 * Fills the missing options with their defaults and validates the result.
 */
export function defineConfig(config: SentinelConfigInput = {}): SentinelConfig {
  const resolved: SentinelConfig = {
    mode: config.mode ?? DEFAULTS.mode,
    limiterStore: config.limiterStore,
    skip: config.skip,
    login: { ...DEFAULTS.login, ...config.login },
    signup: { ...DEFAULTS.signup, ...config.signup },
    fingerprint: { ...DEFAULTS.fingerprint, ...config.fingerprint },
    beacon: { ...DEFAULTS.beacon, ...config.beacon },
    logging: { ...DEFAULTS.logging, ...config.logging },
    weights: { ...DEFAULTS.weights, ...config.weights },
  }

  for (const [name, weight] of Object.entries(resolved.weights)) {
    if (!Number.isInteger(weight) || weight < 1) {
      throw new Error(`[Sentinel] weights.${name} must be an integer of 1 or more`)
    }
  }

  if (resolved.fingerprint.enabled && !resolved.fingerprint.encryptionKey) {
    throw new Error('[Sentinel] fingerprint.encryptionKey is required when fingerprint is enabled')
  }

  return resolved
}

/**
 * The sandbox key is public: anyone could forge fingerprint tokens with it.
 * Called by the provider in production.
 */
export function assertProductionReady(config: SentinelConfig) {
  if (config.fingerprint.enabled && config.fingerprint.encryptionKey === DEFAULT_FINGERPRINT_KEY) {
    throw new Error(
      '[Sentinel] fingerprint.encryptionKey is the public sandbox key. Set your own key (SENTINEL_FINGERPRINT_KEY) in production'
    )
  }
}
