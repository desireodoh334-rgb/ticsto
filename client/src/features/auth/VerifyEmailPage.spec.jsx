import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { StrictMode } from 'react';
import { api } from '../../api/client.js';
import VerifyEmailPage from './VerifyEmailPage.jsx';

vi.mock('../../api/client.js', () => ({ api: vi.fn(), errorText: (err) => err.message }));
const refresh = vi.fn();
vi.mock('../../context/AuthContext.jsx', () => ({ useAuth: () => ({ user: { name: 'Ada', emailVerified: false }, refresh }) }));

const TOKEN = '6aeef7833b8b77e3b34783e5._LsuXM3pdq9HNuiZ-mbjTlBmJRj7viMBsGWDf4TDSjE';

function open(url) {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/verify-email" element={<VerifyEmailPage />} />
        </Routes>
      </MemoryRouter>
    </StrictMode>
  );
}
const apiError = (code, message = 'x') => Object.assign(new Error(message), { code });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('VerifyEmailPage', () => {
  test('sends the token from the URL, exactly once, then shows the confirmation', async () => {
    api.mockResolvedValue({ verified: true, email: 'ada@example.com' });
    open(`/verify-email?token=${encodeURIComponent(TOKEN)}`);
    expect(await screen.findByText('Your email address is confirmed.')).toBeTruthy();
    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith('/auth/verify-email', { method: 'POST', body: { token: TOKEN } });
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Continue to your seller application' }).getAttribute('href')).toBe('/seller');
  });

  test('a token left un-encoded, with a trailing full stop, is still sent whole', async () => {
    api.mockResolvedValue({ verified: true, email: 'ada@example.com' });
    open(`/verify-email?token=${TOKEN}.`);
    await screen.findByText('Your email address is confirmed.');
    expect(api.mock.calls[0][1].body.token).toBe(TOKEN);
  });

  test('no token: says the link isn’t valid without asking the server', async () => {
    open('/verify-email');
    expect(await screen.findByText('This link isn’t valid.')).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });

  test.each([
    ['link_invalid', 'This link isn’t valid.'],
    ['link_expired', 'This link has expired.'],
    ['link_used', 'This link has already been used.'],
  ])('%s gets its own message, never the generic one', async (code, title) => {
    api.mockRejectedValue(apiError(code, 'Please check the highlighted fields.'));
    open(`/verify-email?token=${TOKEN}`);
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.queryByText('Please check the highlighted fields.')).toBeNull();
  });
});
