import { renderHook } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { useGlobal } from 'qapp-core';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import {
  namesAtom,
  namesStatusAtom,
  primaryNameAtom,
} from '../state/global/names';
import { makeGlobalMock } from '../test/qappCoreMock';
import { usePublishName } from './usePublishName';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

function publishName(options: {
  chosen: string;
  names: string[];
  primary: string;
  /** Whether the node has said which names it has. */
  read?: boolean;
}) {
  vi.mocked(useGlobal).mockReturnValue(
    makeGlobalMock({ name: options.chosen }) as unknown as ReturnType<
      typeof useGlobal
    >
  );
  const store = createStore();
  store.set(
    namesAtom,
    options.names.map((name) => ({ name, owner: 'QTestAddress' }))
  );
  store.set(primaryNameAtom, options.primary);
  if (options.read) store.set(namesStatusAtom, 'ready');
  return renderHook(() => usePublishName(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    ),
  }).result.current;
}

it('is the name chosen in Hub', () => {
  expect(
    publishName({ chosen: 'bob', names: ['alice', 'bob'], primary: 'alice' })
  ).toBe('bob');
});

it('is the primary name when nothing is chosen, or a name sold since', () => {
  expect(
    publishName({ chosen: '', names: ['alice', 'bob'], primary: 'alice' })
  ).toBe('alice');
  expect(
    publishName({ chosen: 'sold', names: ['alice'], primary: 'alice' })
  ).toBe('alice');
});

it("takes Hub's word until the names are read", () => {
  expect(publishName({ chosen: 'bob', names: [], primary: '' })).toBe('bob');
});

it('is nothing for an account without names', () => {
  expect(publishName({ chosen: '', names: [], primary: '' })).toBe('');
  // Hub still holds the last one it had.
  expect(
    publishName({ chosen: 'sold', names: [], primary: '', read: true })
  ).toBe('');
});
