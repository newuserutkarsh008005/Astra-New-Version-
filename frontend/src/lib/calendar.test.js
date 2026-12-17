import { describe, expect, it } from 'vitest';
import { calendarCallbackProblem, safeStudioPath } from './calendar.js';

describe('calendar helpers', () => {
  it('follows only same-app paths', () => {
    expect(safeStudioPath('/studio?x=1')).toBe('/studio?x=1');
    expect(safeStudioPath('//evil.com')).toBe('/studio');
    expect(safeStudioPath('https://evil.com')).toBe('/studio');
    expect(safeStudioPath('/\\evil')).toBe('/studio');
    expect(safeStudioPath(null)).toBe('/studio');
  });
  it('maps callback query problems', () => {
    expect(calendarCallbackProblem(new URLSearchParams('error=access_denied'))).toBe('CONNECT_FAILED');
    expect(calendarCallbackProblem(new URLSearchParams('code=a'))).toBe('OAUTH_STATE_INVALID');
    expect(calendarCallbackProblem(new URLSearchParams('code=a&state=b'))).toBeNull();
  });
});
