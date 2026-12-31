// What is lost when orders in Thai are put into English: a number, or a quoted word, that stands in the first and not in the second.
const plain = (t) => t.replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50));
const numbersIn = (t) => plain(t).match(/\d[\d,.]*\d|\d/g) ?? [], bare = (n) => n.replaceAll(',', '');
/** whole numbers are held against whole numbers: 40 is not in 400. fine: the ones somebody has read and said may go */
export function lostIn(was, orders, fine = []) {
  const has = new Set(numbersIn(orders).map(bare)), quoted = [...was.matchAll(/["“”']([^"“”']{1,80})["“”']/g)].map((m) => m[1]);
  return [...new Set([...numbersIn(was).filter((n) => !has.has(bare(n))), ...quoted.filter((w) => !plain(orders).includes(plain(w)))])].filter((w) => !fine.includes(w));
}
