import { describe, expect, it } from 'vitest';
import { compareSemver, formatBytes, isUpdateAvailable } from './semver';

describe('semver utils', () => {
  it('compares numeric versions properly', () => {
    expect(compareSemver('0.10.0', '0.2.0')).toBeGreaterThan(0);
    expect(compareSemver('v1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.0-alpha.1', '1.0.0')).toBeLessThan(0);
  });

  it('detects available updates', () => {
    expect(isUpdateAvailable('0.1.0', '0.2.0')).toBe(true);
    expect(isUpdateAvailable('0.11.1', '0.11.1')).toBe(false);
    expect(isUpdateAvailable('2.0.0', '1.9.9')).toBe(false);
  });

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
