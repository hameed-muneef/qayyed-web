import { describe, expect, it } from 'vitest';
import { autoName, chainStopped, daysSince, ownFiles, rotationPlan } from './auto';

describe('autoName', () => {
  it('carries the day and the book', () => {
    expect(autoName('2026-12-23', false)).toBe('qayyid-auto-2026-12-23.qyb');
    expect(autoName('2026-12-23', true)).toBe('qayyid-auto-2026-12-23-personal.qyb');
  });
});

describe('ownFiles', () => {
  it("keeps the app's own finished files, newest first, and nothing else", () => {
    const names = [
      'qayyid-auto-2026-12-21.qyb',
      'qayyid-auto-2026-12-22.qyb.part',
      'notes.txt',
      'qayyid-auto-2026-12-20.qyb',
      'qayyid-auto-2026-12-20-personal.qyb',
    ];
    expect(ownFiles(names)).toEqual([
      'qayyid-auto-2026-12-21.qyb',
      'qayyid-auto-2026-12-20.qyb',
      'qayyid-auto-2026-12-20-personal.qyb',
    ]);
  });
});

describe('rotationPlan', () => {
  it('keeps the newest seven of one book and leaves the other book and foreign files alone', () => {
    const names: string[] = [];
    for (let day = 1; day <= 10; day += 1)
      names.push(autoName('2026-12-' + String(day).padStart(2, '0'), false));
    names.push(autoName('2026-12-10', true), 'photo.jpg');
    const drop = rotationPlan(names, false);
    expect(drop).toHaveLength(3);
    expect(drop).toEqual([
      'qayyid-auto-2026-12-03.qyb',
      'qayyid-auto-2026-12-02.qyb',
      'qayyid-auto-2026-12-01.qyb',
    ]);
  });
});

describe('chainStopped', () => {
  it('says nothing about one missed night', () => {
    expect(daysSince('2026-12-22', '2026-12-23')).toBe(1);
    expect(chainStopped('2026-12-22', '2026-12-23')).toBe(false);
  });

  it('reports a chain that has stopped', () => {
    expect(chainStopped('2026-12-20', '2026-12-23')).toBe(true);
  });

  it('says nothing when nothing has ever succeeded', () => {
    expect(chainStopped(null, '2026-12-23')).toBe(false);
  });
});
