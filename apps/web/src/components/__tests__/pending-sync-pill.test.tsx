import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PendingSyncPill } from '@/components/pending-sync-pill'

const mocks = vi.hoisted(() => ({
  pendingCount: 0,
}))

vi.mock('@/core/outbox', () => ({
  useOutboxCommands: () => ({ pendingCount: mocks.pendingCount }),
}))

describe('PendingSyncPill', () => {
  beforeEach(() => {
    mocks.pendingCount = 0
  })

  it('renders nothing when there are no pending changes', () => {
    const { container } = render(<PendingSyncPill />)

    expect(container).toBeEmptyDOMElement()
    expect(screen.queryByTestId('pending-sync-pill')).not.toBeInTheDocument()
  })

  it('announces one pending change with singular copy', () => {
    mocks.pendingCount = 1

    render(<PendingSyncPill />)

    expect(screen.getByTestId('pending-sync-pill')).toHaveTextContent('1 change pending')
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
  })

  it('announces multiple pending changes with plural copy', () => {
    mocks.pendingCount = 3

    render(<PendingSyncPill />)

    expect(screen.getByTestId('pending-sync-pill')).toHaveTextContent('3 changes pending')
  })
})
