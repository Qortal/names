/**
 * Mock for the parts of qapp-core this app uses. Declare in a test file:
 *
 *   vi.mock('qapp-core', () => import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock()));
 *
 * Then set what `useGlobal()` returns per test:
 *
 *   vi.mocked(useGlobal).mockReturnValue(makeGlobalMock({ address: 'Qabc' }));
 */
import { createElement, type ChangeEvent, type ReactNode } from 'react';
import { vi } from 'vitest';

export interface GlobalMockOverrides {
  address?: string;
  name?: string;
  publicKey?: string;
}

export function makeGlobalMock(overrides: GlobalMockOverrides = {}) {
  const { address = 'QTestAddress', name = 'alice', publicKey } = overrides;
  return {
    auth: {
      address,
      name,
      isLoadingUser: false,
      balance: 100,
      ...(publicKey !== undefined && { publicKey }),
    },
  };
}

class RequestQueueWithPromiseMock {
  enqueue<T>(fn: () => Promise<T>): Promise<T> {
    return fn();
  }
}

export function qappCoreModuleMock() {
  return {
    useGlobal: vi.fn(() => makeGlobalMock()),
    showError: vi.fn(),
    showSuccess: vi.fn(),
    showLoading: vi.fn(() => 'toast-id'),
    dismissToast: vi.fn(),
    Spacer: ({ height, width }: { height?: string; width?: string }) =>
      createElement('div', { style: { height, width } }),
    // The real picker opens a file dialog; this one hands back a test image,
    // or the bytes of a file given to its input. As the real one, it leaves
    // out a GIF over 500 KB without telling the app.
    ImagePicker: ({
      children,
      onPick,
    }: {
      children?: ReactNode;
      onPick?: (file: { base64: string; name: string }) => void;
    }) =>
      createElement(
        'div',
        { 'data-testid': 'image-picker' },
        children,
        createElement('input', {
          type: 'file',
          'aria-label': 'test file',
          onChange: async (event: ChangeEvent<HTMLInputElement>) => {
            const file = event.target.files?.[0];
            if (!file || (file.type === 'image/gif' && file.size > 500 * 1024))
              return;
            onPick?.({ base64: btoa(await file.text()), name: file.name });
          },
        }),
        createElement(
          'button',
          {
            type: 'button',
            onClick: () => onPick?.({ base64: 'UklGRg==', name: 'me.png' }),
          },
          'pick test image'
        )
      ),
    RequestQueueWithPromise: RequestQueueWithPromiseMock,
    GlobalProvider: ({ children }: { children?: ReactNode }) =>
      children ?? null,
  };
}
