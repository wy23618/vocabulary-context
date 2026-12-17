import React, { useEffect, useMemo, useRef, useState } from 'react';
import { wordFilter } from '../shared/vocabulary.mjs';

// Both activities use the same live selection. Keep the search order stable
// when a checkbox changes so the next row stays under the user's finger.
export function PracticePanel({ reading, words, picked, selectedIds, note, disabled, toggle,
  saving, retry, openLibrary, children }) {
  const [screen]=useState(()=>window.matchMedia('(min-width:940px) and (min-height:481px) and (orientation:landscape)'));
  const [landscape,setLandscape]=useState(screen.matches);
  useEffect(()=>{
    const sync=()=>setLandscape(screen.matches);
    screen.addEventListener('change',sync);
    return ()=>screen.removeEventListener('change',sync);
  },[screen]);
  const wideChat=!reading && landscape;
  const [initialSelection]=useState(()=>new Set(selectedIds));
  const [onlyPicked,setOnlyPicked]=useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(40);
  const results = useRef(null);
  const matches = useMemo(() => {
    const filtered=words.filter(wordFilter({query}));
    if (!wideChat) return filtered;
    if (onlyPicked) return filtered.filter(word=>selectedIds.has(word.id));
    return filtered.sort((a,b)=>Number(initialSelection.has(b.id))-Number(initialSelection.has(a.id)));
  }, [words,query,wideChat,onlyPicked,selectedIds,initialSelection]);
  const activity = reading ? '阅读' : '交流';
  const search = value => {
    setQuery(value);
    setLimit(40);
    results.current?.scrollTo({top:0});
  };
  const picker=<>
        <input type="search" aria-label={'搜索'+activity+'用词'} placeholder="搜索单词或笔记"
          value={query} onChange={event => search(event.target.value)} />
        <div ref={results} className="conversation-picker-list">
          {matches.slice(0,limit).map(word => <label className="check-label" key={word.id}>
            <input type="checkbox" aria-label={activity+'用词 '+word.word} disabled={disabled}
              checked={selectedIds.has(word.id)} onChange={() => toggle(word)} />
            <span><strong>{word.word}</strong>{note(word) && <small>{note(word)}</small>}</span>
          </label>)}
          {!words.length ? <button className="quiet" onClick={openLibrary}>去词库录入新词</button>
            : !matches.length && onlyPicked && !query ? <button className="quiet" onClick={()=>setOnlyPicked(false)}>还没选词，查看全部</button>
            : !matches.length && <p role="status">没有匹配的词。<button className="quiet" onClick={() => search('')}>清除搜索</button></p>}
          {matches.length > limit && <button className="quiet" onClick={() => setLimit(value => value + 40)}>显示更多单词</button>}
        </div>
  </>;
  const launch=<div className="practice-launch">{retry}{children}</div>;
  return <><aside className="practice-panel" aria-label="本次练习">
    <div className="practice-panel-head">
      <h2>练习用词 <span className="picked-count">{picked.length} 词</span></h2>
      {wideChat && <button className="quiet picked-filter" aria-pressed={onlyPicked}
        onClick={()=>{setOnlyPicked(!onlyPicked);setLimit(40);results.current?.scrollTo({top:0});}}>只看已选</button>}
      {saving ? <small role="status">同步中…</small> : <button className="quiet" onClick={openLibrary}>去词库</button>}
    </div>
    <div className="practice-panel-body">
      {wideChat ? <div className="practice-picker chat-word-list">{picker}</div> : <>
      <details className="conversation-picker practice-picker" onToggle={event => {
        if (event.currentTarget.open) event.currentTarget.querySelector('input')?.focus({preventScroll:true});
      }}>
        <summary>搜索和勾选单词</summary>
        {picker}
      </details>
      {picked.length ? <div className="selected-chips">{picked.map(word =>
        <span key={word.id}><span>{word.word}{note(word) && <small className="chip-hint">{note(word)}</small>}</span><button disabled={disabled} aria-label={(reading ? '从目标词移除 ' : '本次不练 ') + word.word}
          onClick={() => toggle(word)}>×</button></span>)}</div>
        : <p className="practice-empty">{reading ? '先定主题也可以。选好至少一个单词后，就能生成阅读。' : '不选词也能自由交流。选词后，ChatGPT 会把它们自然地带入对话。'}</p>}
      </>}
    </div>
    {!wideChat && launch}
  </aside>{wideChat && launch}</>;
}
