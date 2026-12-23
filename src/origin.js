// Where CoreCAD lives, and where it used to.
//
// Browser storage belongs to an origin, not to a page. h0bb3.github.io is one origin for every Pages site
// of the account, so a script on any of them could read the tab's code, the sign-in, the links to shared
// folders and the project from there. Since 2026-12-23 CoreCAD has an address that no other site shares.
// The old one only sends people on, and hands over the work a browser still keeps there: src/moved-first.js
// (before the page), src/moved.js (the old address's side) and src/move-in.js (the new one's).
export const HOME_URL = 'https://corecad.vibedit.app/';
export const HOME_ORIGIN = new URL(HOME_URL).origin;
export const OLD_ORIGIN = 'https://h0bb3.github.io';
export const isOldAddress = (origin = globalThis.location?.origin) => origin === OLD_ORIGIN;
