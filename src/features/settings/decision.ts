/**
 * A write path's answer: the value it accepted, or the reason it refused.
 *
 * Every setting here is written through one of these, so a screen never has to guess why nothing happened,
 * and a test can assert the exact reason instead of matching a sentence.
 */

export type SettingsRefusal =
  | 'name-empty'
  | 'name-too-long'
  | 'name-control'
  | 'registry-shape'
  | 'country-unknown'
  | 'currency-unknown'
  | 'currency-not-on'
  | 'currency-is-base'
  | 'currency-already-on'
  | 'decimals-out-of-range'
  | 'rate-shape'
  | 'rate-zero'
  | 'rate-too-large'
  | 'rate-is-base'
  | 'rate-date-shape'
  | 'rate-date-future'
  | 'rate-missing'
  | 'amount-too-large'
  | 'time-shape'
  | 'font-scale'
  | 'mode-unknown'
  | 'pin-shape'
  | 'pin-repeat'
  | 'pin-weak'
  | 'pin-missing'
  | 'pin-wrong'
  | 'pin-locked';

export interface Refused {
  readonly ok: false;
  readonly reason: SettingsRefusal;
}

export interface Accepted<T> {
  readonly ok: true;
  readonly value: T;
}

export type Decision<T> = Accepted<T> | Refused;

export function refuse(reason: SettingsRefusal): Refused {
  return { ok: false, reason };
}

export function accept<T>(value: T): Accepted<T> {
  return { ok: true, value };
}
