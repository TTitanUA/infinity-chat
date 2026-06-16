import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { StorySceneToneCombobox } from '@features/story/session/StorySceneToneCombobox';

const OPTIONS = ['Тёплый', 'Напряжённый', 'Ироничный'] as const;

function Harness({ initial = [] as readonly string[] }: { readonly initial?: readonly string[] }) {
  const [value, setValue] = useState<readonly string[]>(initial);

  return (
    <StorySceneToneCombobox
      ariaLabel="Тон сцены"
      onChange={(next) => setValue(next)}
      options={OPTIONS}
      value={value}
    />
  );
}

describe('StorySceneToneCombobox', () => {
  it('suggests project tone values and adds the picked one as a chip', () => {
    render(<Harness />);

    const input = screen.getByRole('combobox', { name: 'Тон сцены' });
    fireEvent.focus(input);

    fireEvent.click(screen.getByRole('option', { name: 'Напряжённый' }));

    expect(screen.getByRole('button', { name: 'Убрать тон Напряжённый' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Напряжённый' })).not.toBeInTheDocument();
  });

  it('filters suggestions by the typed query', () => {
    render(<Harness />);

    const input = screen.getByRole('combobox', { name: 'Тон сцены' });
    fireEvent.change(input, { target: { value: 'иро' } });

    expect(screen.getByRole('option', { name: 'Ироничный' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Тёплый' })).not.toBeInTheDocument();
  });

  it('adds a custom value that is not in the project vocabulary', () => {
    render(<Harness />);

    const input = screen.getByRole('combobox', { name: 'Тон сцены' });
    fireEvent.change(input, { target: { value: 'мой тон' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByRole('button', { name: 'Убрать тон мой тон' })).toBeInTheDocument();
  });

  it('splits a comma-separated value into chips and de-duplicates case-insensitively', () => {
    render(<Harness />);

    const input = screen.getByRole('combobox', { name: 'Тон сцены' });
    fireEvent.change(input, { target: { value: 'тёплый, ИРОНИЧНЫЙ, тёплый' } });

    expect(screen.getByRole('button', { name: 'Убрать тон тёплый' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Убрать тон ИРОНИЧНЫЙ' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Убрать тон/u })).toHaveLength(2);
  });

  it('removes the last chip on Backspace when the input is empty', () => {
    render(<Harness initial={['Тёплый', 'Ироничный']} />);

    const input = screen.getByRole('combobox', { name: 'Тон сцены' });
    fireEvent.keyDown(input, { key: 'Backspace' });

    expect(screen.queryByRole('button', { name: 'Убрать тон Ироничный' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Убрать тон Тёплый' })).toBeInTheDocument();
  });

  it('removes a chip through its remove button', () => {
    render(<Harness initial={['Тёплый']} />);

    fireEvent.click(screen.getByRole('button', { name: 'Убрать тон Тёплый' }));

    expect(screen.queryByRole('button', { name: 'Убрать тон Тёплый' })).not.toBeInTheDocument();
  });
});
