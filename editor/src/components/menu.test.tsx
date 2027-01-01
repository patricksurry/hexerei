import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Menu, MenuBar, MenuItem } from './menu';

const onSelect = vi.fn();
const button = (name: string) => screen.getByRole('button', { name });
const isOpen = (name: string) => button(name).getAttribute('aria-expanded') === 'true';

describe('menus', () => {
  beforeEach(() => {
    onSelect.mockClear();
    render(
      <>
        <MenuBar>
          <Menu label="File">
            <MenuItem label="Save" shortcut="⌘S" onSelect={onSelect} />
            <MenuItem label="Revert" disabled onSelect={onSelect} />
          </Menu>
          <Menu label="View">
            <input aria-label="Seed" />
          </Menu>
        </MenuBar>
        <p>map</p>
      </>
    );
  });

  it('open and close from their button', () => {
    expect(screen.queryByText('Save')).toBeNull();
    fireEvent.click(button('File'));
    expect(screen.getByText('Save')).toBeInTheDocument();
    expect(screen.getByText('⌘S')).toBeInTheDocument();
    fireEvent.click(button('File'));
    expect(screen.queryByText('Save')).toBeNull();
  });

  it('close after a choice', () => {
    fireEvent.click(button('File'));
    fireEvent.click(screen.getByText('Save'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(isOpen('File')).toBe(false);
  });

  it('open one at a time', () => {
    fireEvent.click(button('File'));
    fireEvent.click(button('View'));
    expect([isOpen('File'), isOpen('View')]).toEqual([false, true]);
  });

  it('stay open while their controls are used, and close on a press elsewhere', () => {
    fireEvent.click(button('View'));
    fireEvent.pointerDown(screen.getByLabelText('Seed'));
    expect(isOpen('View')).toBe(true);
    fireEvent.pointerDown(screen.getByText('map'));
    expect(isOpen('View')).toBe(false);
  });

  it('take Escape for themselves only while open', () => {
    // fireEvent returns false once the default is prevented.
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);
    fireEvent.click(button('File'));
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
    expect(isOpen('File')).toBe(false);
    expect(button('File')).toHaveFocus();
  });
});
