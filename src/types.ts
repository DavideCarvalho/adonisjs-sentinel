import type { HttpContext } from '@adonisjs/core/http'
import type {
  DetectionRuleResult,
  FastBotDetectionDetails,
  FingerprintSignals,
} from './fpscanner/types.js'

/**
 * `block` rejects matching requests. `count` only logs them and lets them
 * through, to measure false positives before enforcing.
 */
export type SentinelMode = 'block' | 'count'

/**
 * Routes protected by `middleware.sentinel(route)`.
 */
export type SentinelRoute = 'login' | 'signup'

/**
 * Config sections that can reject a request.
 */
export type SentinelRule = 'login' | 'signup' | 'fingerprint'

/**
 * Resolved configuration, see `defineConfig` for the defaults.
 */
export interface SentinelConfig {
  /** Default mode for every rule. @default 'block' */
  mode: SentinelMode
  /** Limiter store of `config/limiter.ts`. @default the default store */
  limiterStore?: string
  login: {
    /** Overrides the global mode. */
    mode?: SentinelMode
    /** Request field holding the account identifier. @default 'email' */
    accountField: string
    /** Failed logins per IP address. @default 10 */
    maxAttemptsPerIp: number
    /** Failed logins per account (email). @default 5 */
    maxAttemptsPerAccount: number
    /** Failed logins per browser fingerprint, when fingerprint is enabled. @default 10 */
    maxAttemptsPerDevice: number
    /** @default '15 mins' */
    windowDuration: string | number
    /** @default '30 mins' */
    blockDuration: string | number
    /**
     * Tells a successful login from a failed one, once the controller ran.
     * Needed when the controller catches the invalid credentials error
     * itself and redirects back without flashing an error.
     * @default status below 400 and no `error` / `errorsBag` flashed to the session
     */
    isSuccessful?: (ctx: HttpContext) => boolean | Promise<boolean>
  }
  signup: {
    /** Overrides the global mode. */
    mode?: SentinelMode
    /** Request field holding the email. @default 'email' */
    emailField: string
    /** @default true */
    blockDisposableEmails: boolean
    /**
     * Also download the latest list at boot, on top of the bundled one.
     * A failed download keeps the bundled list. @default false
     */
    refreshDisposableDomains: boolean
    /** Signups per IP address. @default 3 */
    maxSignupsPerIp: number
    /** @default '1 hour' */
    windowDuration: string | number
    /** @default '24 hours' */
    blockDuration: string | number
  }
  fingerprint: {
    /** Overrides the global mode. */
    mode?: SentinelMode
    /**
     * Requires the token sent by the browser client. Off by default:
     * without the client, every request would be rejected.
     * @default false
     */
    enabled: boolean
    /** Required when enabled. Shared with the browser client. */
    encryptionKey: string
    /** @default 'x-fp-token' */
    headerName: string
    /** Token lifetime, against replays. @default 60000 */
    maxAgeMs: number
    /**
     * Also block pages driven by an AI agent (Claude in Chrome, Codex,
     * Comet, browser-use...). They may act for a real user, so they are
     * only reported by default. @default false
     */
    blockAiAgents: boolean
  }
}

/**
 * What users write in `config/sentinel.ts`: every option is optional.
 */
export type SentinelConfigInput = {
  mode?: SentinelMode
  limiterStore?: string
} & {
  [Section in Exclude<keyof SentinelConfig, 'mode' | 'limiterStore'>]?: Partial<
    SentinelConfig[Section]
  >
}

export interface SentinelMatch {
  rule: SentinelRule
  code: string
  message: string
  /** `count` means the request was let through. */
  mode: SentinelMode
  /** Rule specific context (disposable domain, throttled key...). */
  details?: Record<string, unknown>
}

/**
 * Decoded token of the browser client.
 */
export interface FingerprintPayload {
  /** Generation timestamp in ms. */
  time: number
  /** Random id of the token, accepted once. */
  nonce: string
  /** Signals of FPScanner, validated. */
  signals: FingerprintSignals
  /** AI agents found in the page (Sentinel signal). */
  agents: string[]
}

/**
 * The 21 rules of FPScanner plus the ones of Sentinel, evaluated by the
 * server. Only `high` rules block, the others are there for your scoring.
 */
export type SentinelDetections = FastBotDetectionDetails & {
  /** The user agent of the token is not the one of the request. */
  userAgentMismatch: DetectionRuleResult
  /** Half of the signals or more could not be read. */
  incompleteSignals: DetectionRuleResult
  /** An AI agent is driving the page. Blocks with `blockAiAgents`. */
  aiAgent: DetectionRuleResult
}

/**
 * What Sentinel learned about the request, for your own risk scoring.
 */
export interface SentinelRequestState {
  /** Every rule that matched, in both modes. */
  matches: SentinelMatch[]
  /** Set when a valid browser token was received. */
  fingerprint?: FingerprintPayload & {
    /** FPScanner id, computed by the server from the signals. */
    fsid: string
    detections: SentinelDetections
  }
  /** The shared checks already ran (several Sentinel middleware on a route). */
  checked: boolean
}

declare module '@adonisjs/core/http' {
  interface HttpContext {
    sentinel?: SentinelRequestState
  }
}
