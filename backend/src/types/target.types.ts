export type CheckState = 'UP' | 'CLIENT_ERROR' | 'SERVER_ERROR' | 'DOWN';

export type ErrorReason =
  | 'CONNECTION_REFUSED'
  | 'DNS_NOT_FOUND'
  | 'TIMEOUT'
  | 'TLS_ERROR'
  | 'TOO_MANY_REDIRECTS'
  | 'NETWORK_ERROR'

export interface CheckResult {
  state: CheckState;
  statusCode: number | null;
  latencyMs: number | null;
  errorReason: ErrorReason | null;
  checkedAt: string;
}  

export interface Target {
  id: number;
  name: string;
  url: string;
  createdAt: string;
  lastCheck: CheckResult | null;
}