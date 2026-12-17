import React, { useLayoutEffect, useRef } from 'react';
import { normalize } from '../shared/vocabulary.mjs';

const date = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'short',day:'numeric'});

export function History({articles, currentId, positions, state, update, disabled, open, refresh, create, reuse}) {
  const list = useRef(null);
  const {query,order,visited} = state;
  const search = normalize(query);
  const current = articles.find(item => item.lesson_id === currentId);
  const filtered = articles.filter(item => (!visited || positions[item.lesson_id] || item.lesson_id === currentId)
    && normalize([item.title,item.topic,...(item.keywords || [])].join(' ')).includes(search));
  if (order === 'oldest') filtered.reverse();
  const change = patch => update({...state,...patch,scroll:0});
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = state.scroll || 0;
  }, [query,order,visited,articles.length]);
  return <section className="workspace history-workspace archive-view">
    <div className="archive-main">
      <div className="task-heading"><h1>历史文章 <small>{filtered.length} 篇</small></h1>
        <button className="quiet" disabled={disabled} onClick={refresh}>刷新</button>
        <button className="quiet" disabled={disabled} onClick={create}>＋ 新阅读</button>
      </div>
      <div className="archive-tools">
        <input type="search" aria-label="搜索历史文章" placeholder="搜索标题、主题或目标词" value={query} onChange={event => change({query:event.target.value})}/>
        <button aria-pressed={visited} onClick={() => change({visited:!visited})}>读过的</button>
        <select aria-label="文章顺序" value={order} onChange={event => change({order:event.target.value})}>
          <option value="newest">最新在前</option><option value="oldest">最早在前</option>
        </select>
      </div>
      {filtered.length ? <div ref={list} className="archive-list" onScroll={event => update({...state,scroll:event.currentTarget.scrollTop})}>
        {filtered.map(item => {
          const position = positions[item.lesson_id];
          const terms = item.keywords || [];
          return <button className="archive-row" key={item.lesson_id} disabled={disabled} onClick={() => open(item.lesson_id)}>
            <div className="archive-labels"><span>{item.topic}</span><small>{date.format(new Date(item.created_at))} · {item.word_count} 词</small></div>
            <h2>{item.title}</h2>
            <div className="archive-terms">{terms.slice(0,4).map(term => <span key={term}>{term}</span>)}{terms.length>4 && <small>+{terms.length-4}</small>}</div>
            <span className="archive-position">{position ? '读到 '+position.percent+'%' : item.lesson_id === currentId ? '上次阅读' : '阅读'} ›</span>
          </button>;
        })}
      </div> : <div className="empty">
        <h2>{articles.length ? '没有找到这篇文章' : '还没有历史文章'}</h2>
        {articles.length ? <button className="quiet" onClick={()=>change({query:'',visited:false})}>清除搜索</button>
          : <button className="primary" onClick={create}>准备第一篇文章</button>}
      </div>}
    </div>
    {current && <aside className="archive-resume">
      <h2>上次阅读</h2><p>{current.topic}</p><strong>{current.title}</strong>
      <small>{current.word_count} 词 · {date.format(new Date(current.created_at))}{positions[currentId] && ' · 读到 '+positions[currentId].percent+'%'}</small>
      {positions[currentId] && <progress aria-label="上次阅读位置" value={positions[currentId].percent} max="100"/>}
      {current.keywords?.length > 0 && <div className="archive-related">
        <small>按本文目标词找文章</small>
        <div>{current.keywords.map(term => <button key={term} aria-pressed={query===term}
          onClick={() => change({query:query===term ? '' : term,visited:false})}>{term}</button>)}</div>
      </div>}
      <button className="primary" disabled={disabled} onClick={() => open(currentId)}>继续阅读 →</button>
      <button className="quiet" disabled={disabled} onClick={() => reuse(current.topic)}>用这个主题再读一篇</button>
    </aside>}
  </section>;
}
