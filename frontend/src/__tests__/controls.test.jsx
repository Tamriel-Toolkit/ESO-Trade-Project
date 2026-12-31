import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from '../components/ui/button';

describe('shared control behavior', () => {
  it('does not dispatch a disabled action', async () => {
    const onClick = vi.fn();
    render(<Button disabled onClick={onClick}>Save search</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Save search' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
