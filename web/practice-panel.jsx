import React, { useMemo, useRef, useState } from 'react';
import { wordFilter } from '../shared/vocabulary.mjs';

// Both activities use the same live selection. Keep the search order stable
// when a checkbox changes so the next row stays under the user's finger.
export function PracticePanel({ reading, words, picked, selectedIds, note, disabled, toggle,
  saving, retry, openLibrary, children }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(40);
  const results = useRef(null);
  const matches = useMemo(() => words.filter(wordFilter({ query })), [words, query]);
  const activity = reading ? '阅读' : '交流';
  const search = value => {
    setQuery(value);
    setLimit(40);
    results.current?.scrollTo({top:0});
  };
  return <aside className="practice-panel" aria-label="本次练习">
    <div className="practice-panel-head">
      <h2>练习用词 <span className="picked-count">{picked.length} 词</span></h2>
      {saving ? <small role="status">同步中…</small> : <button className="quiet" onClick={openLibrary}>去词库</button>}
    </div>
    <div className="practice-panel-body">
      <details className="conversation-picker practice-picker" onToggle={event => {
        if (event.currentTarget.open) event.currentTarget.querySelector('input')?.focus({preventScroll:true});
      }}>
        <summary>搜索和勾选单词</summary>
        <input type="search" aria-label={'搜索'+activity+'用词'} placeholder="搜索单词或笔记"
          value={query} onChange={event => search(event.target.value)} />
        <div ref={results} className="conversation-picker-list">
          {matches.slice(0,limit).map(word => <label className="check-label" key={word.id}>
            <input type="checkbox" aria-label={activity+'用词 '+word.word} disabled={disabled}
              checked={selectedIds.has(word.id)} onChange={() => toggle(word)} />
            <span><strong>{word.word}</strong>{note(word) && <small>{note(word)}</small>}</span>
          </label>)}
          {!words.length ? <button className="quiet" onClick={openLibrary}>去词库录入新词</button>
            : !matches.length && <p role="status">没有匹配的词。<button className="quiet" onClick={() => search('')}>清除搜索</button></p>}
          {matches.length > limit && <button className="quiet" onClick={() => setLimit(value => value + 40)}>显示更多单词</button>}
        </div>
      </details>
      {picked.length ? <div className="selected-chips">{picked.map(word =>
        <span key={word.id}><span>{word.word}{note(word) && <small className="chip-hint">{note(word)}</small>}</span><button disabled={disabled} aria-label={(reading ? '从目标词移除 ' : '本次不练 ') + word.word}
          onClick={() => toggle(word)}>×</button></span>)}</div>
        : <p className="practice-empty">{reading ? '先定主题也可以。选好至少一个单词后，就能生成阅读。' : '不选词也能自由交流。选词后，ChatGPT 会把它们自然地带入对话。'}</p>}
    </div>
    <div className="practice-launch">{retry}{children}</div>
  </aside>;
}
