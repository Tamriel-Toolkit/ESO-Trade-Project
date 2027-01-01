import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ReportButton } from '../components/ReportButton';
import Moderation from '../pages/Moderation';

const auth = vi.hoisted(() => ({ user: null, loading: false }));
const api = vi.hoisted(() => ({ sendReport: vi.fn(), fetchModeration: vi.fn(), decideReport: vi.fn(), setSuspended: vi.fn() }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../components/ui/navbar', () => ({ default: () => null }));
vi.mock('../api/api', () => api);

const open = page => render(<MemoryRouter>{page}</MemoryRouter>);
const item = { kind: 'build', id: 7, title: 'Bad build', text: 'Rude words', link: 'https://example.test', owner: 'Poster', suspended: false,
  reports: [{ reporter: 'Reader', reason: 'offensive', details: 'Look', created_at: 1 }] };
beforeEach(() => {
  auth.user = { id: 1, role: 'admin' };
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue({ success: true });
  api.fetchModeration.mockResolvedValue({ success: true, items: [item], suspended: [{ username: 'Old', suspended_at: 1 }],
    log: [{ id: 1, action: 'remove', kind: 'build', content_id: 3, username: null, moderator: 'Boss', note: 'Spam', created_at: 1 }] });
});

it('sends a report once a reason is chosen, and keeps the form when it fails', async () => {
  const user = userEvent.setup();
  api.sendReport.mockResolvedValueOnce({ success: false, error: 'Try again tomorrow.' });
  open(<ReportButton kind="build" id={7} signedIn />);
  await user.click(screen.getByRole('button', { name: 'Report' }));
  await user.click(screen.getByRole('button', { name: 'Send report' }));
  expect(api.sendReport).not.toHaveBeenCalled();
  await user.selectOptions(screen.getByLabelText('What’s wrong?'), 'Spam');
  await user.type(screen.getByLabelText('Details (optional)'), 'Adverts');
  await user.click(screen.getByRole('button', { name: 'Send report' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Try again tomorrow.');
  expect(screen.getByLabelText('Details (optional)')).toHaveValue('Adverts');
  await user.click(screen.getByRole('button', { name: 'Send report' }));
  expect(api.sendReport).toHaveBeenLastCalledWith({ kind: 'build', id: 7, reason: 'spam', details: 'Adverts' });
  expect(screen.getByRole('status')).toHaveTextContent('Report sent');
});

it('asks visitors to sign in before reporting', () => {
  open(<ReportButton kind="build" id={7} signedIn={false} />);
  expect(screen.getByRole('link', { name: 'Sign in to report' })).toHaveAttribute('href', '/login');
});

it('removes content and suspends its account only after confirming', async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  open(<Moderation />);
  const card = within(await screen.findByRole('article', { name: 'Bad build' }));
  // A reported link is shown as text, so nobody opens it by accident.
  expect(card.queryByRole('link', { name: /example.test/ })).toBeNull();
  await user.type(card.getByLabelText('Note for the record (optional)'), 'Rude');
  await user.click(card.getByRole('button', { name: 'Remove and suspend account' }));
  expect(api.decideReport).not.toHaveBeenCalled();
  await user.click(card.getByRole('button', { name: 'Remove and suspend account' }));
  expect(confirm).toHaveBeenLastCalledWith('Remove this build for good and suspend Poster?');
  expect(api.decideReport).toHaveBeenCalledWith({ kind: 'build', id: 7, action: 'remove', suspend: true, note: 'Rude' });
  await waitFor(() => expect(api.fetchModeration).toHaveBeenCalledTimes(2));
  await user.click(screen.getByRole('button', { name: 'Restore Old' }));
  expect(api.setSuspended).toHaveBeenCalledWith('Old', false);
  expect(screen.getByText(/Removed build 3 by a deleted account: Spam/)).toBeVisible();
});

it('shows a failed decision after reloading the list', async () => {
  const user = userEvent.setup();
  api.decideReport.mockResolvedValue({ success: false, error: 'This was already removed.' });
  open(<Moderation />);
  await user.click(await screen.findByRole('button', { name: 'Keep' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('already removed');
});

it('looks like a missing page to everyone else', async () => {
  auth.user = { id: 2, role: 'user' };
  open(<Moderation />);
  expect(screen.queryByRole('heading', { name: 'Reports' })).toBeNull();
  expect(screen.getByRole('heading')).toBeVisible();
  expect(api.fetchModeration).not.toHaveBeenCalled();
});
