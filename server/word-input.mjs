// An explicit phrase separator takes precedence over whitespace. A Chinese
// definition pasted from a spreadsheet belongs to the cell on its left.
export function parseWordInput(text) {
  const entries = [];
  for (const line of text.split(/[\r\n]+/)) {
    const cells = line.split('\t').map(cell => cell.trim());
    if (cells.length === 2 && /^[a-z][a-z ’'‐‑-]*$/i.test(cells[0]) && /\p{Script=Han}/u.test(cells[1])) {
      entries.push({word:cells[0], user_note:cells[1]});
      continue;
    }
    for (const cell of cells) {
      for (const part of cell.split(/[,，;；、]+/)) {
        const row = part.trim();
        if (!row) continue;
        const annotated = row.match(/^([a-z][a-z ’'‐‑-]*?)\s*[:：–—]\s*(.+)$/i);
        if (annotated) {
          entries.push({word:annotated[1], user_note:annotated[2]});
        } else if (/\p{Script=Han}/u.test(row)) {
          const pair = row.match(/^([a-z][a-z’'‐‑-]*)\s*(.*)$/i);
          entries.push(pair ? {word:pair[1],user_note:pair[2]} : {word:row,uncertain:true});
        } else {
          entries.push(...row.split(/\s+/));
        }
      }
    }
  }
  return entries;
}
