import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PaneDivider } from './pane-divider';

it('keeps hold of the divider when a drag outruns its narrow handle', () => {
  const onWidthChange = vi.fn();
  render(
    <PaneDivider width={40} onWidthChange={onWidthChange} hidden={false} onHiddenChange={vi.fn()} />
  );
  const handle = screen.getByRole('separator', { name: 'Resize YAML pane' });
  const capture = vi.fn();
  handle.setPointerCapture = capture;
  fireEvent.pointerDown(handle, { button: 0, pointerId: 7 });
  expect(capture).toHaveBeenCalledWith(7);
  fireEvent.pointerMove(handle, { buttons: 1, clientX: window.innerWidth / 2 });
  expect(onWidthChange).toHaveBeenCalledWith(50);
});
