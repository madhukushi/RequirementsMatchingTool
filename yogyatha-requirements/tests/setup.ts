import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';

// The list remembers its filters in localStorage. Every test starts with none.
afterEach(() => {
  if (typeof window !== 'undefined') window.localStorage?.clear();
});

// jsdom has no modal dialogs yet. This stand-in opens and closes them the same way for the tests.
if (typeof HTMLDialogElement !== 'undefined' && typeof HTMLDialogElement.prototype.showModal !== 'function') {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}
