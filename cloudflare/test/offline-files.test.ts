/// <reference types="node" />
import { readFileSync, readdirSync } from "node:fs";

import { expect, test } from "vitest";

const STATIC_DIR = "../static";
// Only the browser's install screen and the service worker itself use these.
const NOT_NEEDED_OFFLINE = /^\/(sw\.js|index\.html|screenshots\/.*|icons\/pwa-64x64\.png)$/;

test("the service worker keeps every file the page needs", () => {
  const serviceWorker = readFileSync(`${STATIC_DIR}/sw.js`, "utf8");
  const files = readdirSync(STATIC_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`.slice(STATIC_DIR.length));
  const missingFiles = files.filter((file) => !NOT_NEEDED_OFFLINE.test(file) && !serviceWorker.includes(`"${file}"`));
  expect(missingFiles).toEqual([]);
});
