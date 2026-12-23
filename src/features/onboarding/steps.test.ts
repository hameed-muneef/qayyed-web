import { describe, expect, it } from 'vitest';
import {
  EMPTY_DRAFT,
  canSubmit,
  isComplete,
  missingFields,
  nextStep,
  previousStep,
  stepNumber,
  toInput,
  type Draft,
} from './steps';

const complete: Draft = { mode: 'business', name: 'متجر النور', country: 'EG', currency: 'EGP' };

describe('the first run steps', () => {
  it('walks welcome, then the kind of book, then the identity', () => {
    expect(stepNumber('welcome')).toBe(1);
    expect(stepNumber('mode')).toBe(2);
    expect(stepNumber('identity')).toBe(3);
    expect(nextStep('welcome')).toBe('mode');
    expect(nextStep('mode')).toBe('identity');
    expect(nextStep('identity')).toBe('done');
  });

  it('goes back one step, and nowhere from the first', () => {
    expect(previousStep('welcome')).toBeNull();
    expect(previousStep('mode')).toBe('welcome');
    expect(previousStep('identity')).toBe('mode');
  });
});

describe('what the identity step needs', () => {
  it('starts with nothing filled and nothing defaulted', () => {
    expect(EMPTY_DRAFT.country).toBe('');
    expect(EMPTY_DRAFT.currency).toBe('');
    expect(EMPTY_DRAFT.name).toBe('');
    expect(missingFields(EMPTY_DRAFT)).toEqual(['name', 'country', 'currency']);
    expect(canSubmit(EMPTY_DRAFT)).toBe(false);
  });

  it('names each missing field, in the order the form shows them', () => {
    expect(missingFields({ ...complete, name: '  ' })).toEqual(['name']);
    expect(missingFields({ ...complete, country: '' })).toEqual(['country']);
    expect(missingFields({ ...complete, currency: '   ' })).toEqual(['currency']);
    expect(missingFields({ ...complete, name: '', currency: '' })).toEqual(['name', 'currency']);
  });

  it('is sendable only when all three are filled', () => {
    expect(canSubmit(complete)).toBe(true);
    expect(canSubmit({ ...complete, currency: '' })).toBe(false);
  });

  it('sends the fields the write function takes, trimmed and without a mode', () => {
    // The ends are trimmed here; collapsing inner spaces and refusing bad names is buildProfile's job, so the
    // seam does not copy that rule into the first-run folder.
    expect(toInput({ ...complete, name: '  متجر  النور ', currency: 'egp' })).toEqual({
      name: 'متجر  النور',
      country: 'EG',
      defaultCurrency: 'EGP',
      fxBase: '',
    });
  });
});

describe('completion', () => {
  it('is the saved identity itself, not a separate flag', () => {
    expect(isComplete({ named: true })).toBe(true);
    expect(isComplete({ named: false })).toBe(false);
  });
});
