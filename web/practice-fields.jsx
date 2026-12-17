import React, { useState } from 'react';
import { Dialog } from './controls.jsx';
import { conversationOpening } from '../shared/conversation.mjs';

const readingLengths = [
  ['short','短篇','200–300 词'], ['standard','标准','350–500 词'],
  ['long','长篇','550–750 词'], ['custom','自定义','100–2000 词']
];
export const invalidLength = config => config.length === 'custom' && (!Number.isInteger(config.min_words) || !Number.isInteger(config.max_words)
    || config.min_words < 100 || config.max_words > 2000 || config.min_words > config.max_words);

export function ReadingFields({value:config, onChange:setConfig, disabled, topics:topicOptions}) {
  const invalidRange = invalidLength(config);
  const changeLength = length => {
    const bounds = length === 'custom' ? {min_words:config.min_words || 350, max_words:config.max_words || 500} : {};
    setConfig({...config,length,...bounds});
  };
  return <>
          <label className="stack-label">主题
            <input id="reading-topic" aria-label="主题" maxLength={500} disabled={disabled} value={config.topic}
              onChange={event => setConfig({...config,topic:event.target.value})} placeholder="输入本次文章主题，或从下方选择" />
          </label>
          <div className="topic-options" aria-label="主题建议">{topicOptions.map(topic =>
            <button key={topic} disabled={disabled} aria-pressed={config.topic.trim() === topic}
              onClick={() => setConfig({...config,topic})}>{topic}</button>)}</div>
          <label className="stack-label length-select">篇幅
            <select disabled={disabled} aria-label="篇幅" value={config.length} onChange={event => changeLength(event.target.value)}>
              {readingLengths.map(([value,label,range]) => <option key={value} value={value}>{value === 'custom' ? '自定义篇幅' : label + ' · ' + range}</option>)}
            </select>
          </label>
          <div className="length-options" role="group" aria-label="阅读篇幅">
            <span>篇幅</span>
            {readingLengths.map(([value,label,range]) => <button key={value} disabled={disabled}
              aria-pressed={config.length === value} onClick={() => changeLength(value)}>
              <strong>{label}</strong><small>{range}</small>
            </button>)}
          </div>
          {config.length === 'custom' && <div className="two-fields"><label>至少 <input disabled={disabled} type="number" min="100" max="2000" value={config.min_words ?? 350} onChange={e => setConfig({ ...config, min_words: e.target.value === '' ? '' : Number(e.target.value) })} /></label><label>至多 <input disabled={disabled} type="number" min="100" max="2000" value={config.max_words ?? 500} onChange={e => setConfig({ ...config, max_words: e.target.value === '' ? '' : Number(e.target.value) })} /></label></div>}{invalidRange && <p role="alert">篇幅请填 100–2000 之间的整数，最少词数不能超过最多词数。</p>}
          <div className="two-fields"><label className="stack-label">难度 <select disabled={disabled} aria-label="文章难度" value={config.difficulty} onChange={e => setConfig({ ...config, difficulty: e.target.value })}><option value="easy">稍简单</option><option value="standard">考研标准</option><option value="hard">稍难</option></select></label><label className="stack-label">句法 <select disabled={disabled} aria-label="句法" value={config.syntax} onChange={e => setConfig({ ...config, syntax: e.target.value })}><option value="natural">自然阅读</option><option value="standard">考研标准</option><option value="intensive">长难句强化</option></select></label></div>
  </>;
}

export function ChatFields({value,onChange,disabled}) {
  const [editingOpening,setEditingOpening] = useState(false);
  const {topic:conversationTopic,mode:conversationMode,custom_opening:customOpening} = value;
  const previewOpening = customOpening.trim() || conversationOpening(conversationTopic.trim() || '日常生活',value.opening_variant);
  const openConversation = topic => {
    if (topic === conversationTopic) return;
    setEditingOpening(false);
    onChange({...value,topic,custom_opening:'',opening_variant:0});
  };
  return <>
          <div className="conversation-basics"><label className="stack-label">话题 <input maxLength={500} disabled={disabled} value={conversationTopic} onChange={e => { openConversation(e.target.value); }} placeholder="默认聊日常生活" /></label>
          <label className="stack-label">节奏 <select disabled={disabled} aria-label="交流节奏" value={conversationMode} onChange={e => onChange({...value,mode:e.target.value})}><option value="relaxed">轻松 · 跟随话题</option><option value="balanced">均衡 · 自然用到所选词</option><option value="intensive">强化 · 多一些目标词机会</option></select></label></div>
          <div className="topic-options" aria-label="话题建议">
            {['大学生活','旅行','人工智能','职业规划'].map(topic => <button key={topic} disabled={disabled} aria-pressed={conversationTopic === topic}
              onClick={() => openConversation(topic)}>{topic}</button>)}
          </div>
          <div className="pace-choices" role="group" aria-label="交流节奏">
            <span>交流节奏</span>
            {[
              ['relaxed','轻松','跟着话题聊'],
              ['balanced','均衡','自然带入选词'],
              ['intensive','强化','多练目标词']
            ].map(([mode,title,detail])=><button key={mode} type="button" disabled={disabled}
              aria-pressed={conversationMode===mode} onClick={()=>onChange({...value,mode})}>
              <strong>{title}</strong><small>{detail}</small>
            </button>)}
          </div>
          <div className="conversation-preview"><label className="stack-label">开场问题 · 可直接修改<textarea className="opening" aria-label="自定义开场白" disabled={disabled} value={editingOpening ? customOpening : previewOpening} onBlur={() => setEditingOpening(false)} maxLength={2000} rows={3} onChange={e => { setEditingOpening(true); onChange({...value,custom_opening:e.target.value}); }} /></label><button disabled={disabled} className="quiet" onClick={() => { onChange({...value,custom_opening:'',opening_variant:value.opening_variant+1}); }}>换个推荐开场 ↻</button></div>
  </>;
}

export function QuickPractice({kind,initial,topics,count,onApply,onClose,disabled}) {
  const [draft,setDraft] = useState(initial);
  const reading = kind === 'reading';
  const invalid = reading && invalidLength(draft);
  const missing = reading && (!count || !draft.topic.trim());
  return <Dialog labelId="quick-title" className="settings-modal quick-practice" onClose={onClose}>
    <div className="settings-heading">
      <h2 id="quick-title">{reading ? '阅读设置' : '交流设置'} <small>已选 {count} 词</small></h2>
      <button className="icon-button" aria-label="取消调整" onClick={onClose}>×</button>
    </div>
    <div className="task-form quick-fields">
      {reading ? <ReadingFields value={draft} onChange={setDraft} topics={topics} disabled={disabled}/>
        : <ChatFields value={draft} onChange={setDraft} disabled={disabled}/>}
    </div>
    <div className="settings-footer">
      <button className="quiet" disabled={disabled || invalid} onClick={() => onApply(draft,false)}>应用并留在词库</button>
      <button className="primary" disabled={disabled || invalid || missing} onClick={() => onApply(draft,true)}>{reading ? '开始阅读' : '开始交流'}</button>
    </div>
  </Dialog>;
}
