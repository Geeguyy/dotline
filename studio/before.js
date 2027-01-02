// What a browser kept while the app had its older name. It is read until something is kept under the name of now, and it stays where it is.
export const readKept = (key) => localStorage.getItem(key) ?? localStorage.getItem(key.replace(/^dotline\./, 'touchstone.'));
