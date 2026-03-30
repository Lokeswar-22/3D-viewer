/**
 * Disposable resource pattern.
 */

export interface IDisposable {
  dispose(): void;
}

/**
 * Dispose all items in the array and clear it.
 */
export function disposeAll(disposables: IDisposable[]): void {
  for (let i = disposables.length - 1; i >= 0; i--) {
    disposables[i].dispose();
  }
  disposables.length = 0;
}
