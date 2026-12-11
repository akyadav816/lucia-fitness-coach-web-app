import '@testing-library/jest-dom/vitest';

import { cleanup } from '@testing-library/react';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

// jsdom has no layout or scrolling.
Element.prototype.scrollTo ??= function () {};
window.scrollTo = () => {};
