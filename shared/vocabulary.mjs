export const normalize=x=>String(x??'').normalize('NFKC').trim().toLowerCase().replace(/[’]/g,"'").replace(/[‐‑]/g,'-').replace(/\s+/g,' ');
export function wordFilter({query, levels} = {}) {
  const search = normalize(query);
  return word => (!levels?.length || levels.includes(word.familiarity_level))
    && (!search || [word.word, word.user_note, word.meaning].some(text => normalize(text).includes(search)));
}
