import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Account, ConfirmEmail, ForgotPassword, ResetPassword } from '../pages/Account';

const auth = vi.hoisted(() => ({ user: null, loading: false, refreshUser: vi.fn() }));
const api = vi.hoisted(() => ({ changePassword: vi.fn(), confirmEmail: vi.fn(), deleteAccount: vi.fn(), exportAccount: vi.fn(), requestPasswordReset: vi.fn(), resetPassword: vi.fn(), sendEmailLink: vi.fn() }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../components/ui/navbar', () => ({ default: () => null }));
vi.mock('../api/api', () => api);

const open = (page, path = '/') => render(<MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>);
beforeEach(() => {
  auth.user = null;
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue({ success: true });
});

it('asks for a reset link without saying whether the account exists', async () => {
  const user = userEvent.setup();
  open(<ForgotPassword />);
  await user.type(screen.getByLabelText('Email'), 'ann@example.test');
  await user.click(screen.getByRole('button', { name: 'Send link' }));
  expect(api.requestPasswordReset).toHaveBeenCalledWith('ann@example.test');
  expect(screen.getByRole('status')).toHaveTextContent('If an account uses ann@example.test');
});

it('shows a failed request and keeps the form', async () => {
  const user = userEvent.setup();
  api.requestPasswordReset.mockResolvedValue({ success: false, error: 'Password reset by email isn\'t available yet.' });
  open(<ForgotPassword />);
  await user.type(screen.getByLabelText('Email'), 'ann@example.test');
  await user.click(screen.getByRole('button', { name: 'Send link' }));
  expect(screen.getByRole('alert')).toHaveTextContent('isn\'t available yet');
  expect(screen.getByLabelText('Email')).toHaveValue('ann@example.test');
});

it('resets with the secret from the link and takes it out of the address bar', async () => {
  const user = userEvent.setup();
  const replace = vi.spyOn(window.history, 'replaceState');
  open(<ResetPassword />, '/reset-password#link_abc');
  expect(replace.mock.calls.map(call => call[2])).toContain('/reset-password');
  await user.type(screen.getByLabelText('New password'), 'second password');
  await user.type(screen.getByLabelText('Repeat new password'), 'different');
  await user.click(screen.getByRole('button', { name: 'Change password' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match.');
  expect(api.resetPassword).not.toHaveBeenCalled();
  await user.clear(screen.getByLabelText('Repeat new password'));
  await user.type(screen.getByLabelText('Repeat new password'), 'second password');
  await user.click(screen.getByRole('button', { name: 'Change password' }));
  expect(api.resetPassword).toHaveBeenCalledWith('link_abc', 'second password');
  expect(screen.getByRole('heading', { name: 'Password changed' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
});

it('offers a new link when the one opened has no secret', () => {
  open(<ResetPassword />, '/reset-password');
  expect(screen.getByRole('link', { name: 'Send a new link' })).toHaveAttribute('href', '/forgot-password');
});

it('confirms an address once and explains a used link', async () => {
  open(<ConfirmEmail />, '/confirm-email#link_abc');
  expect(await screen.findByRole('heading', { name: 'Email confirmed' })).toBeVisible();
  expect(api.confirmEmail).toHaveBeenCalledTimes(1);
  api.confirmEmail.mockResolvedValue({ success: false, error: 'This link has expired or was already used.' });
  open(<ConfirmEmail />, '/confirm-email#link_abc');
  expect(await screen.findByRole('alert')).toHaveTextContent('already used');
});

it('changes the email and password from the account page', async () => {
  const user = userEvent.setup();
  auth.user = { username: 'Ann', email: 'ann@example.test', email_verified: 0 };
  open(<Account />);
  const email = screen.getByRole('region', { name: 'Email' });
  expect(email).toHaveTextContent('ann@example.test (not confirmed)');
  await user.type(within(email).getByLabelText('Current password'), 'first password');
  await user.click(within(email).getByRole('button', { name: 'Send link' }));
  expect(api.sendEmailLink).toHaveBeenCalledWith('first password', 'ann@example.test');
  await waitFor(() => expect(within(email).getByRole('status')).toHaveTextContent('We sent a link to ann@example.test'));

  const password = screen.getByRole('region', { name: 'Password' });
  await user.type(within(password).getByLabelText('Current password'), 'first password');
  await user.type(within(password).getByLabelText('New password'), 'second password');
  await user.type(within(password).getByLabelText('Repeat new password'), 'second password');
  await user.click(within(password).getByRole('button', { name: 'Change password' }));
  expect(api.changePassword).toHaveBeenCalledWith('first password', 'second password');
  expect(await within(password).findByText(/Your other devices were signed out/)).toBeVisible();
  expect(within(password).getByLabelText('Current password')).toHaveValue('');
});

it('downloads the account as a file', async () => {
  const user = userEvent.setup();
  auth.user = { username: 'Ann', email: 'ann@example.test', email_verified: 1 };
  api.exportAccount.mockResolvedValue({ success: true, data: { account: { username: 'Ann' } } });
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  open(<Account />);
  const section = screen.getByRole('region', { name: 'Your data' });
  await user.type(within(section).getByLabelText('Current password'), 'first password');
  await user.click(within(section).getByRole('button', { name: 'Download' }));
  expect(api.exportAccount).toHaveBeenCalledWith('first password');
  expect(await within(section).findByRole('status')).toHaveTextContent('Your download has started.');
  expect(click).toHaveBeenCalledTimes(1);
});

it('deletes the account only after the box is ticked, and says why when it fails', async () => {
  const user = userEvent.setup();
  auth.user = { username: 'Ann', email: 'ann@example.test', email_verified: 1 };
  api.deleteAccount.mockResolvedValue({ success: false, error: 'Your current password is wrong.' });
  open(<Account />);
  const section = screen.getByRole('region', { name: 'Delete account' });
  const button = within(section).getByRole('button', { name: 'Delete account' });
  await user.type(within(section).getByLabelText('Current password'), 'nope');
  expect(button).toBeDisabled();
  await user.click(within(section).getByRole('checkbox'));
  await user.click(button);
  expect(api.deleteAccount).toHaveBeenCalledWith('nope');
  expect(await within(section).findByRole('alert')).toHaveTextContent('password is wrong');
});

it('asks a signed-out visitor to sign in', () => {
  open(<Account />);
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
});
