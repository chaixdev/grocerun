import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SettingsForm } from '@/components/settings-form'

const mocks = vi.hoisted(() => ({
  pendingCount: 0,
  logout: vi.fn(),
  clearAllLocalData: vi.fn(),
  clearLocalData: vi.fn(),
  clearOutbox: vi.fn(),
  navigate: vi.fn(),
  updateProfile: vi.fn(),
}))

vi.mock('@/core/auth', () => ({
  useAuth: () => ({
    accountKey: 'user-1',
    logout: mocks.logout,
  }),
}))

vi.mock('@/core/outbox', () => ({
  useOutboxCommands: () => ({ pendingCount: mocks.pendingCount }),
  useOutboxEngine: () => ({ clear: mocks.clearOutbox }),
}))

vi.mock('@/core/query', () => ({
  clearAllLocalData: mocks.clearAllLocalData,
  useClearLocalData: () => mocks.clearLocalData,
}))

vi.mock('@/router', () => ({
  router: { navigate: mocks.navigate },
}))

vi.mock('@/hooks/useProfile', () => ({
  useUpdateProfile: () => ({ mutate: mocks.updateProfile, isPending: false }),
}))

vi.mock('@/features/households', () => ({
  InvitationManager: () => null,
}))

vi.mock('@/components/mode-toggle', () => ({
  ModeToggle: () => null,
}))

describe('SettingsForm local data and logout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.pendingCount = 0
    mocks.clearAllLocalData.mockResolvedValue(undefined)
    mocks.clearLocalData.mockResolvedValue(undefined)
    mocks.clearOutbox.mockResolvedValue(undefined)
    localStorage.clear()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function renderSettings() {
    const queryClient = new QueryClient()
    const user = userEvent.setup()

    render(
      <QueryClientProvider client={queryClient}>
        <SettingsForm
          user={{ id: 'user-1', name: 'Alex', email: 'alex@example.com' }}
          households={[]}
          invitationTimeoutMinutes={60}
        />
      </QueryClientProvider>,
    )

    return user
  }

  async function openSection(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
    await user.click(await screen.findByRole('button', { name }))
  }

  it('logs out immediately after wiping local data when no changes are pending', async () => {
    const user = renderSettings()
    await openSection(user, /profile/i)

    await user.click(screen.getByTestId('logout-trigger'))

    await waitFor(() => expect(mocks.logout).toHaveBeenCalledOnce())
    expect(mocks.clearAllLocalData).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ queryClient: expect.any(QueryClient) }),
    )
    // The live outbox is cleared first so subscribers drop the pending pill (M-4).
    expect(mocks.clearOutbox).toHaveBeenCalledOnce()
    expect(mocks.clearOutbox.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.logout.mock.invocationCallOrder[0],
    )
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(mocks.clearAllLocalData.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.logout.mock.invocationCallOrder[0],
    )
  })

  it('keeps the user signed in and preserves pending changes when logout is cancelled', async () => {
    mocks.pendingCount = 2
    const user = renderSettings()
    await openSection(user, /profile/i)

    await user.click(screen.getByTestId('logout-trigger'))

    expect(screen.getByRole('alertdialog')).toBeVisible()
    expect(screen.getByText(/2 unsynced changes/i)).toBeVisible()
    expect(mocks.clearAllLocalData).not.toHaveBeenCalled()
    expect(mocks.clearOutbox).not.toHaveBeenCalled()
    expect(mocks.logout).not.toHaveBeenCalled()

    await user.click(screen.getByTestId('logout-cancel'))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(mocks.clearAllLocalData).not.toHaveBeenCalled()
    expect(mocks.logout).not.toHaveBeenCalled()
  })

  it('discards pending changes only after logout is confirmed', async () => {
    mocks.pendingCount = 1
    const user = renderSettings()
    await openSection(user, /profile/i)

    await user.click(screen.getByTestId('logout-trigger'))
    expect(screen.getByText(/1 unsynced change/i)).toBeVisible()
    expect(mocks.logout).not.toHaveBeenCalled()

    await user.click(screen.getByTestId('logout-confirm'))

    await waitFor(() => expect(mocks.logout).toHaveBeenCalledOnce())
    expect(mocks.clearAllLocalData).toHaveBeenCalledOnce()
    expect(mocks.clearAllLocalData.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.logout.mock.invocationCallOrder[0],
    )
  })

  it('clears local data and resyncs after the escape hatch is confirmed', async () => {
    const user = renderSettings()
    await openSection(user, /general/i)

    await user.click(screen.getByTestId('clear-local-cache-btn'))

    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith({ to: '/lists', replace: true }))
    expect(window.confirm).toHaveBeenCalledWith(
      'This will delete all local data and re-sync from the server. Continue?',
    )
    expect(mocks.clearLocalData).toHaveBeenCalledOnce()
  })

  it('preserves local data when the escape hatch is cancelled', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    const user = renderSettings()
    await openSection(user, /general/i)

    await user.click(screen.getByTestId('clear-local-cache-btn'))

    expect(mocks.clearLocalData).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })
})
