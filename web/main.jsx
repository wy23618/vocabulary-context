import { History } from './history.jsx';
import { articleSummary } from '../shared/article-summary.mjs';
import { ReadingFields, ChatFields, QuickPractice, invalidLength } from './practice-fields.jsx';
import { PracticePanel } from './practice-panel.jsx';
import { normalize, wordFilter } from '../shared/vocabulary.mjs';
import React, { useLayoutEffect, useMemo, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@modelcontextprotocol/ext-apps';
import { conversationOpening, conversationLaunchMessage } from '../shared/conversation.mjs';
import { matchesReadingRequest, matchesReadingPlan } from './article-request.mjs';
import { UI_VERSION } from '../shared/ui-version.mjs';
import { viewportLayout, requestPresentation } from './viewport.mjs';
import { LevelGlyph, SelectMenu, FloatingDetails, Dialog } from './controls.jsx';
import { Settings, appearanceDefaults, normalizeAppearance } from './settings.jsx';

const bridge = new App({ name: 'Vocabulary Context', version: '0.1.3' }, { availableDisplayModes: ['inline', 'fullscreen'] }, { autoResize: false, strict: true });
let reportedHeight = 0;
let reportedNativeHeight = 0;
function syncViewport(context = {}) {
  const layout = viewportLayout(context, window.innerHeight, window.openai);
  document.documentElement.dataset.collapsedHost = String(layout.collapsed);
  document.documentElement.style.setProperty('--app-height', `${layout.height}px`);
  document.documentElement.style.setProperty('--host-safe-bottom', `${context.safeAreaInsets?.bottom ?? 0}px`);
  const height = layout.height;
  if (height > 0 && height !== reportedHeight) { reportedHeight = height; bridge.sendSizeChanged({ height }).catch(() => {}); }
  if (typeof window.openai?.notifyIntrinsicHeight === 'function' && height !== reportedNativeHeight) {
    try { window.openai.notifyIntrinsicHeight(height); reportedNativeHeight = height; } catch {}
  }
}
const levels = ['Lv.1', 'Lv.2', 'Lv.3', 'Lv.4', 'Lv.5'];
const uid = () => crypto.randomUUID();
const isSeedNote = note => /^测试数据 · library-load-\d{4}-\d{2}-\d{2}$/.test(note?.trim() ?? '');
const wordNote = word => (!isSeedNote(word.user_note) && word.user_note) || word.meaning || '';
const wordCaption = word => [wordNote(word), word.paused ? '暂停自动选入' : ''].filter(Boolean).join(' · ');
const defaults = { topic: '', length: 'standard', difficulty: 'standard', syntax: 'standard' };
const sameIds = (a, b) => {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  const ids = new Set(b);
  return a.every(id => ids.has(id));
};
function sentenceOf(prose, item) {
  const before = prose.slice(0, item.start), previous = Math.max(before.lastIndexOf('. '), before.lastIndexOf('? '), before.lastIndexOf('! '), before.lastIndexOf('\n'));
  const tail = prose.slice(item.end), next = tail.search(/[.!?](?:\s|$)/);
  return prose.slice(previous < 0 ? 0 : previous + (prose[previous] === '\n' ? 1 : 2), next < 0 ? prose.length : item.end + next + 1).trim();
}
const unpack = (result) => {
  let data = result.structuredContent;
  if (!data) for (const content of result.content ?? []) if (content.type === 'text') { try { data = JSON.parse(content.text); break; } catch {} }
  if (result.isError) { const error = new Error(data?.error?.message ?? data?.message ?? result.content?.find(x => x.type === 'text')?.text ?? '操作未完成，请重试。'); error.code = data?.error?.code ?? 'DOMAIN_ERROR'; throw error; }
  return data ?? {};
};
const call = async (name, args = {}) => unpack(await bridge.callServerTool({ name, arguments: args }, { timeout: 45000 }));
const uncertainWrites = new Map();
const write = async (name, args) => {
  const key = JSON.stringify([name, args]);
  const requestId = uncertainWrites.get(key) ?? uid(); uncertainWrites.set(key, requestId);
  try { const result = await call(name, { ...args, request_id: requestId }); uncertainWrites.delete(key); return result; }
  catch (error) { if (error.code && error.code !== 'DOMAIN_ERROR') uncertainWrites.delete(key); throw error; }
};
function LevelSelect({ value, onChange, disabled, label = '熟练度' }) {
  return <div className={`level-control level-${value} ${disabled ? 'is-disabled' : ''}`} title={levels[value]}><div className="level-meter" aria-hidden="true">{levels.map((_, i) => <i key={i} className={i <= value ? 'filled' : ''} />)}<span>{value + 1}/5</span></div><select aria-label={label} value={value} disabled={disabled} onChange={e => onChange(Number(e.target.value))}>{levels.map((text, i) => <option key={i} value={i}>{text}</option>)}</select></div>;
}
function Icon({ name, size = 20 }) {
  const paths = {
    library: <><rect x="3" y="4" width="7" height="16" rx="2"/><path d="m14 4 5-1 3 16-5 1zM6.5 8v6"/></>,
    practice: <><path d="M12 5c-3-2-6-2-10-1v15c4-1 7-1 10 1 3-2 6-2 10-1V4c-4-1-7-1-10 1Zm0 0v15"/></>,
    conversation: <><path d="M21 11a8 8 0 0 1-8 8H7l-5 3 2-6a8 8 0 1 1 17-5Z"/><path d="M8 10h8M8 14h5"/></>,
    history: <><path d="M3 11a9 9 0 1 1 2 7M3 4v7h7M12 7v5l3 2"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6"/>,
    check: <path d="m5 12 4 4L19 6"/>,
  };
  return <svg className="ui-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function Empty({ title, children, action }) { return <div className="empty"><span className="empty-symbol" aria-hidden="true"><Icon name="library" size={28}/></span><h2>{title}</h2><p>{children}</p>{action}</div>; }

function VocabularyApp() {
  const [appearance, setAppearance] = useState(appearanceDefaults), [settingsDraft, setSettingsDraft] = useState(appearanceDefaults), [settingsOpen, setSettingsOpen] = useState(false), [hostTheme, setHostTheme] = useState('light');
  const [quick,setQuick] = useState(null);
  const libraryTask = useRef(null);
  const [launch,setLaunch] = useState(null);
  const [archive,setArchive] = useState({query:'',order:'newest',visited:false,scroll:0});
  const [readerOrigin,setReaderOrigin] = useState('practice');
  const libraryScroll = useRef(0);
  const libraryPageKey = useRef('');
  const [focusPage,setFocusPage] = useState(null);
  const [readingPosition,setReadingPosition] = useState(0);
  const [compactFiltersOpen, setCompactFiltersOpen] = useState(false);
  const [displayMode, setDisplayMode] = useState('inline'), [expanding, setExpanding] = useState(false);
  const [onlySelected, setOnlySelected] = useState(false);
  const activeAppearance = settingsOpen ? settingsDraft : appearance;
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = activeAppearance.theme === 'system' ? hostTheme : activeAppearance.theme;
    root.dataset.density = activeAppearance.density;
    root.dataset.highlight = String(activeAppearance.highlight);
    root.style.setProperty('--reading-size', `${activeAppearance.fontSize}px`);
    root.style.setProperty('--reading-leading', activeAppearance.lineHeight);
  }, [activeAppearance, hostTheme]);
  const [hydrated, setHydrated] = useState(false);
  const [selectionSaving, setSelectionSaving] = useState(false), [selectionError, setSelectionError] = useState('');
  const desiredIds = useRef([]), savedIds = useRef([]), savedSelection = useRef(null), selectionWrite = useRef(null), selectionUncertain = useRef(false);
  const selectionRequestId = useRef(uid());
  const [wordPage, setWordPage] = useState(1), [pageSize, setPageSize] = useState(12), [openingVariant, setOpeningVariant] = useState(0), [detailsPending, setDetailsPending] = useState(null);
  const detailsTimers = useRef([]);
  useEffect(() => () => detailsTimers.current.forEach(clearTimeout), []);
  const [ready, setReady] = useState(false), [dataConnected, setDataConnected] = useState(false), [host, setHost] = useState({});
  const [page, setPage] = useState('library'), [words, setWords] = useState([]), [subset, setSubset] = useState(null), [articles, setArticles] = useState([]);
  const shellRef = useRef(null);
  const [selection, setSelection] = useState(null), [config, setConfig] = useState(defaults), [article, setArticle] = useState(null), [occurrence, setOccurrence] = useState(null);
  useEffect(() => {
    if (page !== focusPage || displayMode !== 'fullscreen') setFocusPage(null);
  }, [page,displayMode]);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(''), [undo, setUndo] = useState([]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 5500); return () => clearTimeout(timer); }, [notice]);
  const [importOpen, setImportOpen] = useState(false), [importText, setImportText] = useState(''), [preview, setPreview] = useState(null), [imageWaiting, setImageWaiting] = useState(false);
  const [filters, setFilters] = useState({ time: 'all', query: '', levels: [], forgotten: false }), [manualIds, setManualIds] = useState([]);
  const byId = useMemo(() => new Map(words.map(w => [w.id, w])), [words]);
  const selectedIds = useMemo(() => new Set(manualIds), [manualIds]);
  const sessionWords = manualIds.map(id => byId.get(id)).filter(Boolean);
  const [staged,setStaged] = useState(null);
  const earlyPane = useRef(null);
  const previewPosition = useRef(null);
  const [previewText,setPreviewText] = useState(null);
  const [load, setLoad] = useState(null), [generation, setGeneration] = useState(null), [waiting, setWaiting] = useState(false), [splitPlan, setSplitPlan] = useState(null), [splitProgress, setSplitProgress] = useState(0);
  const [conversation, setConversation] = useState(null), [conversationTopic, setConversationTopic] = useState(''), [conversationMode, setConversationMode] = useState('balanced');
  const [customOpening, setCustomOpening] = useState(''), [voicePrepared, setVoicePrepared] = useState(false);
  const [unsent, setUnsent] = useState(null);
  const preferenceQueue = useRef(Promise.resolve());
  const [noteDraft, setNoteDraft] = useState(null);
  const [analysis, setAnalysis] = useState(null), [reviewRequested, setReviewRequested] = useState(false);
  const incomingArticle = useRef(null), readingRef = useRef(null), wordTrigger = useRef(null), preferences = useRef({}), mounted = useRef(true), gate = useRef(false), pollTimer = useRef(null), preferenceTimer = useRef(null), previousPage = useRef(null), analysisRequest = useRef(null), watchToken = useRef(0);
  const browseKey = JSON.stringify([filters,pageSize,onlySelected]);
  useLayoutEffect(() => {
    if (!hydrated) return;
    if (libraryPageKey.current && libraryPageKey.current !== browseKey) {
      libraryScroll.current = 0;
      setWordPage(1);
    }
    libraryPageKey.current = browseKey;
  }, [browseKey,hydrated]);
  const advanced = filters.time !== 'all' || filters.forgotten;
  const filtering = advanced && (subset?.time !== filters.time || subset?.forgotten !== filters.forgotten || subset?.source !== words);
  const matchingWords = useMemo(() => {
    if (filtering) return [];
    const matches = wordFilter(filters);
    return words.filter(word => (!advanced || subset.ids.has(word.id))
      && (!onlySelected || selectedIds.has(word.id)) && matches(word));
  }, [words, filters, onlySelected, selectedIds, advanced, subset, filtering]);
  const totalPages = Math.max(1, Math.ceil(matchingWords.length / pageSize));
  const visiblePage = Math.min(wordPage, totalPages);
  const pageWords = matchingWords.slice((visiblePage - 1) * pageSize, visiblePage * pageSize);
  const invalidRange = invalidLength(config);
  const effectiveTopic = conversationTopic.trim() || '日常生活';
  const previewOpening = customOpening.trim() || conversationOpening(effectiveTopic, openingVariant);
  const conversationStale = conversation && (conversation.auto_capture_new_words !== true || conversation.topic !== effectiveTopic || conversation.mode !== conversationMode || conversation.selection_id !== (selection?.id ?? null) || conversation.opening !== previewOpening || !sameIds(conversation.words.map(w => w.id), manualIds));
  const current = useRef({}); current.current = { page, conversationActive:voicePrepared, editing:Boolean(quick || settingsOpen || importOpen || noteDraft), config, article, occurrence, generation, splitPlan, filters, conversation, ready, hydrated, selection, manualIds };
  const addHistory = value => {
    setArticles(items => [articleSummary(value), ...items.filter(x => x.lesson_id !== value.lesson_id)]
      .sort((a,b) => b.created_at.localeCompare(a.created_at)));
  };
  const commitArticle = value => { if (current.current.article?.lesson_id === value.lesson_id && current.current.page === 'read') { setArticle(value); return; } clearTimeout(pollTimer.current); watchToken.current++; setReaderOrigin(current.current.page === 'library' ? 'library' : 'practice'); setArticle(value); setOccurrence(null); setAnalysis(null); setPage('read'); setWaiting(false); setGeneration(null); setNotice('文章已保存，可以开始阅读。'); addHistory(value); call('list_words').then(data => setWords(data.words)).catch(() => {}); };
  const finishReading = value => {
    if (current.current.page === 'practice' || (current.current.page === 'library' && libraryTask.current === value.generation_id && !current.current.conversationActive && !current.current.editing)) return commitArticle(value);
    clearTimeout(pollTimer.current);
    watchToken.current++;
    setWaiting(false);
    setGeneration(null);
    addHistory(value);
    setNotice('新文章已保存，可在历史文章中打开。');
  };
  const acceptSelection = (value, force = false) => {
    if (force || !selectionWrite.current && !selectionUncertain.current && sameIds(desiredIds.current, savedIds.current)) {
      const ids = value?.words.filter(word => !word.deleted && !word.unavailable).map(word => word.id) ?? [];
      selectionUncertain.current = ids.length !== (value?.words.length ?? 0);
      desiredIds.current = ids; savedIds.current = ids; savedSelection.current = value;
      selectionRequestId.current = uid();
      setManualIds(ids); setSelection(value); setSelectionError('');
    }
  };
  // Drain the latest checkboxes in order. Slow responses never restore an older check.
  const syncSelection = () => {
    if (selectionWrite.current) return selectionWrite.current;
    const pending = Promise.resolve().then(async () => {
      setSelectionSaving(true); setSelectionError('');
      try {
        while (selectionUncertain.current || !sameIds(desiredIds.current, savedIds.current)) {
          const ids = [...desiredIds.current];
          const requestId = selectionRequestId.current;
          const result = await call('select_target_words', { mode: 'manual', include_today: false, auto_count: 0, manual_ids: ids, request_id: requestId });
          savedIds.current = ids; savedSelection.current = result.selection; selectionUncertain.current = false;
          if (sameIds(desiredIds.current, ids)) setSelection(result.selection);
        }
        return savedSelection.current;
      } catch (error) { selectionUncertain.current = true; setSelectionError('选词尚未同步，勾选已保留。'); throw error; }
      finally { setSelectionSaving(false); selectionWrite.current = null; }
    });
    selectionWrite.current = pending;
    return pending;
  };
  const updateSession = value => {
    const ids = [...new Set(typeof value === 'function' ? value(desiredIds.current) : value)];
    if (ids.length > 500) { setError('一次练习最多勾选 500 个词，请减少用词。'); return; }
    desiredIds.current = ids; selectionRequestId.current = uid(); setManualIds(ids); setVoicePrepared(false);
    syncSelection().catch(() => {});
  };
  const applyWorkspace = data => {
    setDataConnected(true);
    if (data.words) { setWords(data.words); }
    if ('selection' in data) acceptSelection(data.selection, !current.current.hydrated);
    if (data.words) {
      const available = new Set(data.words.map(word => word.id));
      const remaining = desiredIds.current.filter(id => available.has(id));
      if (!sameIds(remaining, desiredIds.current)) updateSession(remaining);
      else if (selectionUncertain.current) syncSelection().catch(() => {});
    }
    if (data.articles) setArticles(data.articles);
  };
  const refresh = async () => { const data = await call('open_workspace'); applyWorkspace(data); return data; };
  const run = async (key, fn) => {
    if (gate.current) return;
    gate.current = true; setBusy(key); setError(''); setNotice('');
    try { return await fn(); } catch (e) {
      if (key === 'generate' || key === 'generate-split') setWaiting(false);
      if (key === 'image') setImageWaiting(false);
      if (e.code === 'VERSION_CONFLICT') { const latest = await refresh().catch(() => null);
        const updated = latest?.words?.find(item => item.id === noteDraft?.word.id);
        if (updated) {
          setNoteDraft(old => old && ({...old, word:updated}));
          setError('备注有更新，当前保存的内容为「' + (updated.user_note || '空') + '」。请核对后再保存。');
        } else setError(latest ? `${e.message} 已重新读取当前数据，请确认等级后再操作。` : e.message); }
      else if (['generate', 'generate-split', 'image', 'analysis', 'host-chat'].includes(key) && /unsupported|not support|method.?not.?found|timed? ?out|timeout|disconnect|connection|closed|-32601/i.test(e.message ?? '')) setError('宿主暂未接受此请求，或连接已经中断。任务与输入已保留；可在宿主聊天中继续，或重新连接后重试。');
      else if (/mcp error:\s*-32603|tool call error:[\s\S]*internal error|failed to fetch|networkerror|econnrefused|connection refused|timed? ?out|timeout/i.test(e.message ?? '')) { setDataConnected(false); setError('词库服务暂时不可达，尚未确认的操作没有显示为已保存。输入和当前页面已保留；服务恢复后点“重新连接”再试。'); }
      else setError(e.message || '连接暂时中断，请重试。');
    } finally { gate.current = false; if (mounted.current) setBusy(''); }
  };
  const notify = text => { setNotice(text); setError(''); };
  const restoreSessions = async (prefs, initial) => {
    const missing = [];
    if (prefs.selected_lesson && !current.current.article && !incomingArticle.current) {
      try {
        const saved = await call('get_article', {lesson_id: prefs.selected_lesson});
        if (!incomingArticle.current && !current.current.article) {
          setArticle(saved.article);
          if (initial && prefs.page === 'read') setPage('read');
        }
      } catch { missing.push('上次阅读'); }
    }
    let draft = prefs.conversation_draft;
    if (prefs.conversation_id && !current.current.conversation) {
      try {
        const saved = await call('get_conversation_context', {conversation_id:prefs.conversation_id});
        if (!current.current.conversation) setConversation(saved.conversation);
        draft ??= saved.conversation;
      } catch { missing.push('上次交流'); }
    }
    if (initial && draft) {
      setConversationTopic(draft.topic ?? '');
      setConversationMode(draft.mode ?? 'balanced');
      setCustomOpening(draft.custom_opening ?? '');
      setOpeningVariant(draft.opening_variant ?? 0);
    }
    if (missing.length) setError(missing.join('和') + '未能恢复，可重新连接再试。');
    return !missing.length;
  };
  const restoreWorkspace = async () => {
      const data = await refresh(); const prefs = data.preferences ?? {}; preferences.current = prefs;
      setAppearance(normalizeAppearance(prefs.appearance));
      if ([12, 24, 48].includes(prefs.page_size)) setPageSize(prefs.page_size);
      if (!incomingArticle.current && ['library', 'practice', 'conversation', 'history'].includes(prefs.page)) setPage(prefs.page);
      if (prefs.archive) setArchive(old => ({...old,...prefs.archive}));
      if (prefs.reader_origin === 'history' || prefs.reader_origin === 'library') setReaderOrigin(prefs.reader_origin);
      if (prefs.browse) {
        libraryScroll.current = Math.max(0,Number(prefs.browse.scroll)||0);
        setWordPage(Math.max(1,Number(prefs.browse.page)||1));
        setOnlySelected(Boolean(prefs.browse.selected));
      }
      if (prefs.config) setConfig({ ...defaults, ...prefs.config });
      if (prefs.filters) setFilters(old => ({...old, ...prefs.filters}));
      if (data.active_generation?.status === 'prepared') {
        const {passage,...task} = data.active_generation.generation;
        setGeneration(task);
        if (passage) setStaged({...passage,taskId:task.id});
      }
      if (prefs.split_plan) setSplitPlan(prefs.split_plan);
      await restoreSessions(prefs, true);
      if (incomingArticle.current && !prefs.split_plan) commitArticle(incomingArticle.current);
      setHydrated(true);
  };
  const reconnect = () => run('refresh', async () => {
    if (!hydrated) return restoreWorkspace();
    const data = await refresh();
    if (!await restoreSessions(data.preferences ?? {}, false)) return;
    notify('已重新连接并读取保存数据。');
  });
  const flushPreferences = () => {
      clearTimeout(preferenceTimer.current);
      if (!current.current.ready || !current.current.hydrated) return;
      const { appearance: savedAppearance, ...learningState } = preferences.current;
      preferenceQueue.current = preferenceQueue.current
        .then(() => write('save_preferences', {preferences: learningState}))
        .catch(() => setError(previous => previous || '学习状态暂未同步，词库和文章仍已保存。'));
      try { window.openai?.setWidgetState?.(preferences.current); } catch {}
  };
  const remember = partial => {
    preferences.current = { ...preferences.current, ...partial };
    clearTimeout(preferenceTimer.current);
    preferenceTimer.current = setTimeout(flushPreferences, 900);
  };
  useEffect(() => {
    bridge.onhostcontextchanged = context => { if (context.theme) setHostTheme(context.theme); if (context.displayMode) setDisplayMode(context.displayMode); requestAnimationFrame(() => syncViewport(bridge.getHostContext())); };
    bridge.ontoolresult = result => {
      try {
        const data = unpack(result);
        if (data.review && data.conversation_id === current.current.conversation?.id) { setConversation(old => ({ ...old, review: data.review })); setReviewRequested(old => old === data.review.created_at ? old : false); }
        if (data.captured_word) {
          setWords(items => { const previous = items.find(item => item.id === data.captured_word.id); return previous?.version > data.captured_word.version ? items : [...items.filter(item => item.id !== data.captured_word.id), data.captured_word]; });
          if (data.status !== 'already_recorded') { setUndo(data.undo_event_ids ?? []); notify(`“${data.captured_word.word}”${data.status === 'added' ? '已收进词库' : '已标记需要复习'}。`); }
        }
        if (data.article?.lesson_id) {
          const visible = current.current;
          const value = data.article;
          const otherTask = visible.generation && value.generation_id && visible.generation.id !== value.generation_id;
          const matches = matchesReadingRequest(value, visible.config, visible.manualIds);
          if (visible.splitPlan) {
            addHistory(value);
            if (value.plan_id === visible.splitPlan.id) setNotice('分篇中有文章已保存，全部保存后会确认整组覆盖。');
          } else if (visible.hydrated && (otherTask || (!matches && (visible.generation || ['library','practice'].includes(visible.page))))) {
            addHistory(value);
          } else if (visible.hydrated && visible.generation) {
            finishReading(value);
          } else {
            incomingArticle.current = value;
            commitArticle(value);
          }
        }
        if (data.import_id && data.items) { setPreview(data); setImportOpen(true); setImageWaiting(false); setPage('library'); }
        if (data.word_details) {
          setArticle(old => old?.lesson_id === data.lesson_id ? { ...old, word_map: old.word_map.map(m => m.occurrence_id === data.occurrence_id ? { ...m, ...data.word_details } : m) } : old);
          setOccurrence(old => current.current.article?.lesson_id === data.lesson_id && old?.occurrence_id === data.occurrence_id ? { ...old, ...data.word_details } : old);
          setDetailsPending(old => old?.lesson_id === data.lesson_id && old?.occurrence_id === data.occurrence_id ? null : old);
          setNotice(old => old.startsWith('正在补全词典资料') ? '' : old);
        }
        if (data.analysis) {
          const pending = analysisRequest.current, visible = current.current;
          if (pending && visible.article?.lesson_id === pending.lesson_id && visible.occurrence && sentenceOf(visible.article.article, visible.occurrence) === pending.sentence) { setAnalysis(data.analysis); notify('句子结构已准备好。'); }
          if (pending) call('get_article', { lesson_id: pending.lesson_id }).then(saved => { if (current.current.article?.lesson_id === pending.lesson_id) setArticle(saved.article); }).catch(() => {});
        }
        // Search and import tool results may contain only a subset of the library.
        if (data.saved_count !== undefined) refresh().catch(e => setError(e.message));
        else if (data.words && data.preferences && data.articles) applyWorkspace(data);
        if (data.selection && !data.preferences) acceptSelection(data.selection);
      } catch (e) { setError(e.message); }
    };
    const hostTimeout = setTimeout(() => { if (!current.current.ready) setError('尚未连接到支持交互界面的宿主。请在 ChatGPT 的应用连接中打开 Vocabulary Context。'); }, 12000);
    bridge.connect().then(async () => {
      if (!mounted.current) return;
      clearTimeout(hostTimeout); setReady(true); setHost(bridge.getHostCapabilities() ?? {});
      setDisplayMode(window.openai?.displayMode ?? bridge.getHostContext()?.displayMode ?? 'inline');
      requestAnimationFrame(() => syncViewport(bridge.getHostContext()));
      setHostTheme(bridge.getHostContext()?.theme ?? 'light');
      await restoreWorkspace();
    }).catch(e => { setDataConnected(false); setError(e.message); });
    return () => { mounted.current = false; clearTimeout(hostTimeout); clearTimeout(preferenceTimer.current); clearTimeout(pollTimer.current); };
  }, []);
  // Prepared tasks freeze both the settings and vocabulary; edits start a new request.
  useEffect(() => {
    if (!hydrated) return;
    const changed = generation && !matchesReadingRequest(generation, config, manualIds)
      || splitPlan && !matchesReadingPlan(splitPlan, config, manualIds);
    if (!changed) return;
    clearTimeout(pollTimer.current); watchToken.current++;
    setGeneration(null); setSplitPlan(null); setSplitProgress(0);
    setWaiting(false); setLoad(null);
    setNotice('设置或选词已修改，下次将按当前设置生成新文章。');
  }, [hydrated, config, manualIds, generation, splitPlan]);
  useEffect(() => { if (ready && hydrated) remember({ config, page, filters, selected_lesson: article?.lesson_id ?? preferences.current.selected_lesson ?? null, generation, split_plan: splitPlan, conversation_id: conversation?.id ?? preferences.current.conversation_id ?? null }); }, [ready, hydrated, config, page, filters, article?.lesson_id, generation, splitPlan, conversation?.id]);
  useEffect(() => { if (ready && hydrated) remember({ page_size: pageSize, conversation_draft: { topic: conversationTopic, mode: conversationMode, custom_opening: customOpening, opening_variant: openingVariant } }); }, [ready, hydrated, pageSize, conversationTopic, conversationMode, customOpening, openingVariant]);
  useEffect(() => {
    if (hydrated) remember({archive,reader_origin:readerOrigin,browse:{page:wordPage,selected:onlySelected,scroll:libraryScroll.current}});
  }, [hydrated,archive,readerOrigin,wordPage,onlySelected,page,browseKey]);
  useLayoutEffect(() => {
    if (page === 'library' && hydrated && !filtering) document.querySelector('.word-list')?.scrollTo({top:libraryScroll.current});
  }, [page,hydrated,filtering,visiblePage,browseKey]);
  const turnPage = value => { libraryScroll.current = 0; setWordPage(value); };
  useEffect(() => { shellRef.current?.scrollTo({ top: 0 }); }, [page, displayMode]);
  useEffect(() => { if (conversationStale || conversation?.review) setVoicePrepared(false); }, [conversationStale, conversation?.review]);
  useEffect(() => {
    if (!ready || page !== 'conversation' || !conversation?.id) return;
    let active = true, pending = false;
    const conversationId = conversation.id;
    const sync = async () => {
      if (pending) return;
      pending = true;
      try { const saved = await call('get_conversation_context', { conversation_id: conversationId }); if (active) { setConversation(saved.conversation); if (saved.conversation.review) setReviewRequested(old => old === saved.conversation.review.created_at ? old : false); } }
      catch (e) { if (active) setError(e.message); }
      finally { pending = false; }
    };
    sync(); const timer = setInterval(sync, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [ready, page, conversation?.id]);
  useEffect(() => { if (!ready) return; const resize = () => syncViewport(bridge.getHostContext()); window.addEventListener('resize', resize); return () => window.removeEventListener('resize', resize); }, [ready]);
  useEffect(() => {
    const update = event => {
      const globals = event.detail?.globals;
      if (globals?.displayMode) setDisplayMode(globals.displayMode);
      if (globals?.theme) setHostTheme(globals.theme);
      requestAnimationFrame(() => syncViewport({ ...bridge.getHostContext(), ...(globals?.displayMode ? { displayMode: globals.displayMode } : {}) }));
    };
    window.addEventListener('openai:set_globals', update);
    return () => window.removeEventListener('openai:set_globals', update);
  }, []);
  const expandWorkspace = async () => {
    if (expanding) return;
    setExpanding(true);
    try {
      const mode = await requestPresentation(bridge, displayMode === 'fullscreen' ? 'inline' : 'fullscreen');
      setDisplayMode(mode);
      requestAnimationFrame(() => syncViewport({ ...bridge.getHostContext(), displayMode: mode }));
      if (mode === 'inline' && displayMode !== 'fullscreen') setNotice('当前客户端未开放全屏，可在卡片内上下滑动查看完整词库。');
    } catch {
      setNotice('当前客户端暂未打开全屏，可在卡片内上下滑动查看完整词库。');
      syncViewport(bridge.getHostContext());
    } finally { setExpanding(false); }
  };
  useEffect(() => {
    if (!hydrated || !advanced) { setSubset(null); return; }
    let active = true;
    const {time, forgotten} = filters;
    call('list_words', {time, forgotten}).then(result => {
      if (active) setSubset({time, forgotten, source: words, ids: new Set(result.words.map(w => w.id))});
    }).catch(error => {
      if (active) { setFilters(old => ({...old, time:'all', forgotten:false})); setError('时间或遗忘筛选失败，已取消这两项筛选。' + error.message); }
    });
    return () => { active = false; };
  }, [hydrated, advanced, filters.time, filters.forgotten, words]);
  useEffect(() => {
    if (!hydrated) return;
    const from = previousPage.current;
    previousPage.current = page;
    if (from && from !== page) flushPreferences();
    if (!from || page !== 'library') return;
    let active = true;
    call('list_words').then(result => { if (active) setWords(result.words ?? []); }).catch(e => setError(e.message));
    return () => { active = false; };
  }, [ready, hydrated, page]);
  useLayoutEffect(() => {
    const pane = readingRef.current;
    if (page !== 'read' || !pane || !article) return;
    const saved = preferences.current.positions?.[article.lesson_id];
    const max = pane.scrollHeight - pane.clientHeight;
    pane.scrollTop = saved && saved.max !== max ? Math.round(saved.fraction * max) : preferences.current.scrolls?.[article.lesson_id] ?? 0;
    if (previewPosition.current?.id === article.generation_id && article.generation_id && previewPosition.current.text===article.article) {
      pane.scrollTop=Math.round(previewPosition.current.fraction*max);
      previewPosition.current=null;
      trackReading({currentTarget:pane});
    } else if (!saved) trackReading({currentTarget:pane});
    else setReadingPosition(saved.percent);
    if (occurrence) wordTrigger.current = document.getElementById('definition-' + occurrence.occurrence_id);
  }, [page, article?.lesson_id]);
  useEffect(() => {
    if (page !== 'library') libraryTask.current = null;
  }, [page]);
  const trackReading = event => {
    const pane = event.currentTarget;
    const max = pane.scrollHeight - pane.clientHeight;
    const fraction = max > 0 ? Math.min(1,Math.max(0,pane.scrollTop / max)) : 0;
    const percent = Math.round(fraction * 100);
    setReadingPosition(percent);
    remember({
      positions:{...preferences.current.positions,[article.lesson_id]:{percent,fraction,max}},
      scrolls:{...preferences.current.scrolls,[article.lesson_id]:pane.scrollTop}
    });
  };
  useEffect(() => {
    const close = e => { if (e.key === 'Escape') { if (occurrence && page === 'read') closeDefinition(); else if (importOpen) { setImportOpen(false); document.getElementById('import-opener')?.focus(); } } };
    document.addEventListener('keydown', close); return () => document.removeEventListener('keydown', close);
  }, [page, occurrence, importOpen]);
  useEffect(() => {
    if (!importOpen) return;
    const dialog = document.querySelector('.import-modal');
    if (dialog && !dialog.contains(document.activeElement)) (dialog.querySelector('textarea, button') ?? dialog).focus({ preventScroll: true });
  }, [importOpen]);
  useEffect(() => {
    if (!ready || invalidRange || !selection?.id || !sameIds(manualIds, selection.words.map(word => word.id))) { setLoad(null); return; }
    setLoad(null);
    let active = true;
    const timer = setTimeout(() => call('assess_load', { selection_id: selection.id, config }).then(value => { if (active) setLoad(value); }).catch(() => {}), 250);
    return () => { active = false; clearTimeout(timer); };
  // Only selection and word-count limits affect the load. Typing a topic must
  // not restart the check or replace the split button under the user's finger.
  }, [ready, selection, config.length, config.min_words, config.max_words, invalidRange, manualIds]);
  const closeDefinition = () => { setOccurrence(null); wordTrigger.current?.focus({ preventScroll: true }); };
  const editWord = (word, changes) => run(`word-${word.id}`, async () => { const result = await write('update_familiarity', { word_id: word.id, expected_version: word.version, ...changes }); const replace = list => list.map(item => item.id === result.word.id ? result.word : item); setWords(replace); setNoteDraft(null); if (result.event_id) setUndo([result.event_id]); notify('已保存。'); });
  const undoChange = () => run('undo', async () => { for (const eventId of [...undo].reverse()) { await write('undo_event', { event_id: eventId }); setUndo(ids => ids.filter(id => id !== eventId)); } await refresh(); notify('已撤销对应操作。'); });
  const saveImport = async data => {
    const items = data.items.map(({id, word, user_note, level, included}) => ({id, word, user_note, level, included}));
    const result = await write('confirm_import', {import_id:data.import_id, items});
    setUndo(result.undo_event_ids ?? []);
    setPreview(null);
    setImportText('');
    setImportOpen(false);
    clearFilters();
    turnPage(1);
    document.querySelector('.word-list')?.scrollTo({top:0});
    try { await refresh(); }
    catch { setError(`已保存 ${result.saved_count} 个词，列表刷新失败，请重新连接，无需重复导入。`); return; }
    notify(data.existing_count || data.items.some(item => item.uncertain)
      ? `已保存 ${result.saved_count} 个词。`
      : `已保存 ${result.saved_count} 个新词，勾选就能开始练习。`);
  };
  const stageText = () => run('import', async () => {
    const data = await write('add_words', { text: importText, source: importText.includes('\n') ? 'PASTE' : 'MANUAL' });
    if (data.items.some(item => item.existing || item.uncertain)) { setPreview(data); return; }
    try { await saveImport(data); }
    catch (error) { setPreview(data); throw error; }
  });
  const confirmImport = () => run('confirm', () => saveImport(preview));
  const uploadImage = async e => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
    await run('image', async () => {
      if (!window.openai?.uploadFile || !window.openai?.getFileDownloadUrl) throw new Error('此宿主尚未提供图片上传接口。请在 ChatGPT 聊天中附上图片并说“识别这些词，交给 Vocabulary Context 确认”。识别后会回到确认界面。');
      const uploaded = await window.openai.uploadFile(file); const fileId = uploaded.fileId ?? uploaded.file_id;
      if (!fileId) throw new Error('宿主未返回图片标识，请直接在聊天中附图。');
      await window.openai.setWidgetState?.({ modelContent: { image_import_pending: true, file_id: fileId }, privateContent: preferences.current, imageIds: [fileId] });
      const downloaded = await window.openai.getFileDownloadUrl({ fileId }); const url = downloaded.downloadUrl ?? downloaded.download_url;
      if (!url) throw new Error('宿主未返回可识别的图片地址，请直接在聊天中附图。');
      setImageWaiting(true);
      const result = await bridge.sendMessage({ role: 'user', content: [{ type: 'text', text: `请使用你当前的视觉能力识别这张图片中的英语单词及中文笔记：${url}。图片文件标识：${fileId}。识别后调用 Vocabulary Context 的 import_words_from_image，传 recognized_items（每项 word、user_note、uncertain）及唯一 request_id。不调用付费模型 API，不直接保存；让用户在插件确认。` }] });
      if (result.isError) throw new Error('宿主未接受图片识别请求，请在聊天中附图后重试。');
      notify('已请求 ChatGPT 识别图片。识别结果将先进入确认。');
    });
  };
  const suggestSession = kind => run('suggest-words', async () => {
    await syncSelection();
    if (kind === 'today') { const result = await call('list_words', { time: 'today' }); updateSession(ids => [...ids, ...result.words.map(word => word.id)]); await syncSelection(); }
    else { const result = await write('select_target_words', { mode: 'mixed', include_today: false, manual_ids: desiredIds.current, auto_count: 4 }); acceptSelection(result.selection, true); if (result.warning) notify(result.warning); }
  });
  const sendPractice = async (kind, id, message) => {
    setUnsent(null);
    try {
      const result = await bridge.sendMessage(message);
      if (result?.isError) setUnsent({kind, id, text: message.content[0].text});
      return result ?? {};
    } catch (error) {
      setUnsent({kind, id, text: message.content[0].text});
      throw error;
    }
  };
  const pollGeneration = async (id, started = Date.now(), token = watchToken.current, knownPassage) => {
    try {
      const data = await call('get_generation', { generation_id: id, poll:true, known_passage_id:knownPassage });
      if (token !== watchToken.current) return;
      if (data.generation?.passage) {
        const passage=data.generation.passage;
        setStaged(old=>old?.passage_id===passage.passage_id ? old : {...passage,taskId:id});
      }
      if (data.article && data.status === 'saved') { finishReading(data.article); return; }
      if (Date.now() - started > 180000) { setWaiting(false); notify('ChatGPT 还未返回保存后的文章。配置和任务已保留，可查看宿主聊天或继续检查。'); return; }
      pollTimer.current = setTimeout(() => pollGeneration(id, started, token, data.generation?.passage?.passage_id ?? knownPassage), 3000);
    } catch (e) { if (token !== watchToken.current) return; setWaiting(false); setError(`暂时无法检查文章状态：${e.message}。任务已保留。`); }
  };
  const generate = () => run('generate', async () => {
    if (page === 'library' && (invalidRange || !config.topic.trim())) { setQuick('reading'); return; }
    if (invalidRange) return;
    if (!config.topic.trim()) { requestAnimationFrame(() => document.getElementById('reading-topic')?.focus()); return; }
    const selected = await syncSelection();
    const reusable = matchesReadingRequest(generation, config, selected?.words.map(word => word.id) ?? []) ? generation : null;
    if (reusable) {
      const existing = await call('get_generation', {generation_id: reusable.id});
      if (existing.status === 'saved') { commitArticle(existing.article); return; }
    }
    if (!reusable && !selected?.words.length) throw new Error('在词库勾选想练习的词，就可以开始阅读。');
    if (!reusable) { const assessment = await call('assess_load', { selection_id: selected.id, config }); setLoad(assessment); if (assessment.high) { setPage('practice'); return; } }
    const task = reusable ?? (await write('prepare_article', { selection_id: selected.id, config })).generation;
    libraryTask.current = page === 'library' ? task.id : null;
    setGeneration(task); setWaiting(true); setNotice('ChatGPT 正在准备文章与逐处释义。配置和目标词已保留。');
    const sent = await sendPractice('reading', task.id, { role: 'user', content: [{ type: 'text', text: `请现在为 Vocabulary Context 完成文章任务 ${task.id}。使用当前宿主模型与现有订阅，不使用 API。先调用 get_generation（generation_id=${task.id}），若已保存则直接返回已保存结果，否则遵守 generation.instructions，根据冻结目标词和配置写真实考研英语文章。已有 generation.passage 时沿用正文与 passage_id，用 tokenize_article(article,generation_id) 获取索引。新稿用 stage_passage 暂存并预检篇幅、漏词和重复句。修好正文后按返回索引为全部实义词和每处目标词写精准中文语境释义，优先使用紧凑词条，直接调用内置完整校验的 save_article（generation_id=${task.id}，draft 仅含 passage_id、word_map、syntax_features、quality_checks，唯一 request_id）。若无 stage_passage 工具则沿用 tokenize_article(article) 和完整稿保存流程。校验失败按错误修复再保存。save_article 成功后界面会自动显示文章，不要重复调用 get_article 刷新界面。不要只返回写作提示或宣称已完成；自然使用保留的今日词与手动必选词。任务配置：${JSON.stringify(task.config)}；目标词：${task.words.map(w => w.word).join(', ')}。` }] });
    if (sent.isError) { setWaiting(false); throw new Error('宿主未接受生成请求；任务已保留。请在宿主聊天中让 Vocabulary Context 继续此任务。'); }
    clearTimeout(pollTimer.current); watchToken.current++; pollGeneration(task.id);
  });
  const continueGeneration = () => run('continue-generation', async () => { setWaiting(true); clearTimeout(pollTimer.current); watchToken.current++; await pollGeneration(generation.id); });
  const pollSplit = async (plan, started = Date.now(), token = watchToken.current) => {
    try {
      const results = await Promise.all(plan.parts.map(part => call('get_generation', { generation_id: part.id })));
      if (token !== watchToken.current) return;
      const saved = results.filter(result => result.status === 'saved' && result.article);
      setSplitProgress(saved.length);
      if (saved.length === plan.parts.length) {
        setSplitPlan(null); setWaiting(false); finishReading(saved[0].article);
        const history = await call('list_articles'); setArticles(history.articles);
        setNotice(`整组目标词已分为 ${plan.parts.length} 篇并全部保存。其余文章可在历史文章中打开。`); return;
      }
      if (Date.now() - started > 180000) { setWaiting(false); notify(`已有 ${saved.length} / ${plan.parts.length} 篇保存；其余任务已保留，可继续检查。`); return; }
      pollTimer.current = setTimeout(() => pollSplit(plan, started, token), 4000);
    } catch (error) { if (token !== watchToken.current) return; setWaiting(false); setError(`分篇保存状态暂时不可达：${error.message}。整组任务已保留。`); }
  };
  const generateSplit = () => run('generate-split', async () => {
    const selected = await syncSelection();
    if (!config.topic.trim()) throw new Error('请先输入阅读主题。');
    const reusable = matchesReadingPlan(splitPlan, config, selected?.words.map(word => word.id) ?? []) ? splitPlan : null;
    if (!reusable && !selected?.words.length) throw new Error('先在词库勾选想练习的词。');
    const plan = reusable ?? (await write('prepare_split_articles', { selection_id: selected.id, config })).plan;
    setSplitPlan(plan); setGeneration(null); setWaiting(true); setSplitProgress(0);
    const groups = plan.parts.map((part, index) => `第${index + 1}篇 generation_id=${part.id}，主题=${part.config.topic}，篇幅=${part.config.min_words}–${part.config.max_words}词，冻结目标词：${part.words.map(word => word.word).join(', ')}。写作说明：${part.instructions}`).join('\n');
    const result = await sendPractice('split', plan.id, { role: 'user', content: [{ type: 'text', text: `请使用当前宿主订阅模型为 Vocabulary Context 完成已准备的分篇计划 ${plan.id}，不使用付费 API。先调用 get_generation 检查每个任务，已经 saved 的跳过，仅继续 prepared 的任务。按以下冻结分组分别写自然考研阅读文章，保留整组所有今日词与手动词。每篇遵守 generation.instructions，用 stage_passage 暂存并预检正文，为全部实义词及每处目标词提供紧凑语境释义，直接调用带完整校验的 save_article（对应 generation_id、draft、唯一 request_id）。逐篇实际保存，不能把一篇成功说成整组完成，全部保存后才报告整组覆盖。\n${groups}` }] });
    if (result.isError) { setWaiting(false); throw new Error('宿主未接受分篇请求；整组冻结任务已保留，可继续请求。'); }
    notify(`已请求 ChatGPT 准备 ${plan.parts.length} 篇文章；全部实际保存后才确认整组完成。`);
    clearTimeout(pollTimer.current); watchToken.current++; pollSplit(plan);
  });
  const source = occurrence && (byId.get(occurrence.word_id) ?? words.find(word => word.word === normalize(occurrence.lemma)));
  const addReadingWord = () => run('add-reading-word', async () => {
    const lemma = normalize(occurrence.lemma);
    const data = await write('add_words',{text:lemma.includes(' ') ? lemma + '：短语' : lemma,source:'MANUAL'});
    const item = data.items[0];
    if (item?.existing) { await refresh(); notify('这个词已在词库，原备注与熟练度已保留。'); return; }
    if (data.items.length !== 1 || item.uncertain || item.word !== lemma) throw new Error('原形需要核对，请在词库录入。');
    const result = await write('confirm_import',{import_id:data.import_id,items:[{
      id:item.id, word:lemma, included:true, level:item.level, user_note:occurrence.contextual_meaning
    }]});
    setWords(old => [result.words[0],...old.filter(word => word.id !== result.words[0].id)]);
    setUndo(result.undo_event_ids ?? []);
    notify('已把 ' + lemma + ' 和本句释义加入词库。');
  });
  const feedback = value => run('feedback', async () => { const result = await write('record_word_feedback', { lesson_id: article.lesson_id, occurrence_id: occurrence.occurrence_id, feedback: value, expected_version: source?.version }); if (result.word) setWords(list => list.map(item => item.id === result.word.id ? result.word : item)); if (result.event_id) setUndo([result.event_id]); notify(result.word ? `“${result.word.word}”已保存为 ${levels[result.word.familiarity_level]}。` : (result.suggestion ?? '已记录反馈；此词未加入词库。')); });
  const saveConversation = async selected => {
    setVoicePrepared(false); setReviewRequested(false);
    const result = await write('prepare_conversation', { ...(selected ? { selection_id: selected.id } : {}), topic: effectiveTopic, mode: conversationMode, opening_variant: openingVariant, custom_opening: customOpening.trim() });
    setConversation(result.conversation); return result.conversation;
  };
  const openConversation = topic => {
    if (topic.trim() !== effectiveTopic) { setCustomOpening(''); setOpeningVariant(0); }
    setConversationTopic(topic.trim());
    setPage('conversation');
  };
  useEffect(() => {
    if (page !== 'conversation') return;
    if (voicePrepared) document.querySelector('.voice-ready')?.scrollIntoView({block:'nearest'});
  }, [voicePrepared, page]);
  useEffect(() => {
    if (page === 'conversation' && reviewRequested) showReview();
  }, [reviewRequested]);
  useEffect(() => {
    if (page === 'practice' && (waiting || generation || splitPlan || (load?.high && !document.activeElement?.matches('input,textarea')))) {
      document.querySelector('.practice-grid .pending-task, .practice-grid .load-warning')?.scrollIntoView({block:'nearest'});
    }
  }, [waiting, load?.high, page, generation?.id, splitPlan?.id]);
  useEffect(() => {
    if (unsent && current.current.page === 'library') {
      setPage(unsent.kind === 'chat' ? 'conversation' : 'practice');
    } else if (unsent) document.querySelector('.message-recovery')?.scrollIntoView({block:'nearest'});
  }, [unsent]);
  const startConversation = () => run('host-chat', async () => {
    libraryTask.current = null;
    setVoicePrepared(false);
    const selected = await syncSelection();
    const unchanged = conversation && !conversation.review && !conversationStale && sameIds(conversation.words.map(word => word.id), selected?.words.map(word => word.id) ?? []);
    const active = unchanged ? conversation : await saveConversation(selected);
    const sent = await sendPractice('chat', active.id, { role: 'user', content: [{ type: 'text', text: conversationLaunchMessage(active) }] });
    if (sent?.isError) throw new Error('练习主题未能发送到当前聊天，请重试。');
    setVoicePrepared(true);
    if (current.current.page === 'library') notify('话题已发送，请回到聊天开启语音或输入“开始文字练习”。');
  });
  const togglePracticeWord = word => updateSession(ids => ids.includes(word.id) ? ids.filter(id => id !== word.id) : [...ids, word.id]);
  const reviewConversation = () => run('review-chat', async () => {
    const result = await sendPractice('review', conversation.id, { role: 'user', content: [{ type: 'text', text: `结束本次 Vocabulary Context 英语练习并复盘，conversation_id=${conversation.id}。请使用本聊天已有的真实对话，不要让我粘贴。先 get_conversation_context，按稳定 turn_id 补记尚未记录的实际用户及已送达的 AI 发言（record_conversation_usage，区分 actor，不重复整段提交）；重新读取已记录发言，分析我没掌握的词义、语法、表达及理解问题，给出真实用户原句、改法、中文解释和下次练习建议，调用 save_conversation_review 保存。没用到的目标词不等于不会，不能从文字推测发音。如果看不到实际语音转写或工具不可用，明确说明缺少什么，不要编造记录或宣称复盘成功。` }] });
    if (result?.isError) throw new Error('宿主未接受复盘请求，请重试；已有交流记录已保留。');
    setReviewRequested(conversation.review?.created_at ?? 'pending'); notify('已请求复盘，分析保存后会显示在这里。');
  });
  const sentenceFor = item => sentenceOf(article.article, item);
  const analyze = () => run('analysis', async () => { const sentence = sentenceFor(occurrence); const cached = article.sentence_analyses?.find(item => item.sentence === sentence)?.analysis ?? article.syntax_features?.find(item => item.sentence === sentence); if (cached) { setAnalysis(cached); return; } analysisRequest.current = { lesson_id: article.lesson_id, sentence }; const result = await bridge.sendMessage({ role: 'user', content: [{ type: 'text', text: `请使用当前宿主模型分析 Vocabulary Context 已保存文章 ${article.lesson_id} 的此句：“${sentence}”。说明主干、从句、修饰、非谓语或插入语；不使用 API。完成后调用 save_sentence_analysis，lesson_id=${article.lesson_id}，sentence 原文，analysis 结构化结果，唯一 request_id。` }] }); if (result.isError) throw new Error('宿主未接受句子分析请求。'); notify('已请求 ChatGPT 分析此句。'); });
  useEffect(() => {
    if (page === 'read') document.querySelector('.definition-panel')?.scrollTo({top:0});
  }, [page, occurrence?.occurrence_id, article?.lesson_id]);
  const jumpToWord = wordId => {
    const target = article.word_map.find(item => item.word_id === wordId);
    jumpToOccurrence(target);
  };
  const sameWord = useMemo(() => occurrence && article ? article.word_map.filter(item => normalize(item.lemma) === normalize(occurrence.lemma)) : [], [article, occurrence?.lemma]);
  const wordIndex = sameWord.findIndex(item => item.occurrence_id === occurrence?.occurrence_id);
  const jumpToOccurrence = target => {
    if (!target) return;
    const element = document.getElementById('definition-' + target.occurrence_id);
    if (!element) return;
    element.scrollIntoView({block:'center'});
    element.focus({preventScroll:true});
    wordTrigger.current = element;
    setOccurrence(target);
    setAnalysis(null);
  };
  const prose = useMemo(() => {
    if (!article || page !== 'read') return null;
    const text = article.article, map = [...(article.word_map ?? [])].sort((a, b) => a.start - b.start); const chunks = []; let offset = 0;
    for (const item of map) { if (item.start < offset || text.slice(item.start, item.end) !== item.surface_form) continue; chunks.push(text.slice(offset, item.start)); chunks.push(<span id={'definition-' + item.occurrence_id} key={item.occurrence_id ?? item.start} role="button" tabIndex={0} className={`word ${item.target ? 'target-word' : ''} ${occurrence?.occurrence_id === item.occurrence_id ? 'active-word' : ''}`} aria-label={`查看 ${item.surface_form} 在此处的释义`} onClick={e => { if (window.getSelection()?.toString()) return; wordTrigger.current = e.currentTarget; setOccurrence(item); setAnalysis(null); }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); wordTrigger.current = e.currentTarget; setOccurrence(item); setAnalysis(null); } }}>{item.surface_form}</span>); offset = item.end; }
    chunks.push(text.slice(offset)); return chunks;
  }, [page,article,occurrence?.occurrence_id]);
  const enrichDefinition = () => run('word-details', async () => {
    const target = { lesson_id: article.lesson_id, occurrence_id: occurrence.occurrence_id };
    setDetailsPending(target);
    try {
      const sent = await bridge.sendMessage({ role: 'user', content: [{ type: 'text', text: '请使用当前宿主模型补全 Vocabulary Context 的词典卡片，不调用付费 API。先 get_article(' + JSON.stringify({ lesson_id: target.lesson_id }) + ')，找到 occurrence_id=' + target.occurrence_id + '，结合原句提供准确 IPA 音标 phonetic、2–4 个常见义项 definitions（part_of_speech 使用 n./v./adj./adv. 等缩写，meaning 中文）、related_words 同根词（word/meaning，不确定或没有则空数组）、synonyms 近义词（word/meaning，说明区别）和 example（sentence 英文、translation 中文）。不要编造词根。调用 save_word_details，lesson_id=' + target.lesson_id + '，occurrence_id=' + target.occurrence_id + '，details 为上述字段，唯一 request_id。' }] });
      if (sent.isError) throw new Error('宿主未接受词典补全请求，请重试。');
      notify('正在补全词典资料，完成后会保存在这篇文章中。');
      // Reload also supports hosts that do not deliver a tool-result notification.
      let completed = false;
      for (const delay of [4000, 10000, 20000, 40000, 70000, 110000]) detailsTimers.current.push(setTimeout(async () => {
        if (completed) return;
        try { const saved = await call('get_article', { lesson_id: target.lesson_id }); const item = saved.article.word_map.find(m => m.occurrence_id === target.occurrence_id);
          if (item?.phonetic && item?.example) { completed = true; if (current.current.article?.lesson_id === target.lesson_id) { setArticle(saved.article); setOccurrence(old => old?.occurrence_id === target.occurrence_id ? item : old); } setDetailsPending(old => old?.occurrence_id === target.occurrence_id ? null : old); setNotice(old => old.startsWith('正在补全词典资料') ? '' : old); }
        } catch {}
      }, delay));
      detailsTimers.current.push(setTimeout(() => setDetailsPending(old => old?.occurrence_id === target.occurrence_id ? null : old), 120000));
    } catch (e) { setDetailsPending(null); throw e; }
  });
  const enrichArticlePhonetics = () => run('article-phonetics', async () => {
    const lessonId = article.lesson_id;
    const result = await bridge.sendMessage({ role: 'user', content: [{ type: 'text', text: `请为已保存的 Vocabulary Context 文章补全缺失的音标。先调用 get_article，lesson_id=${lessonId}；逐个根据实际单词形式、词性和上下文确定准确 IPA，按 occurrence_id 调用 save_article_phonetics 分批保存 items（每项 occurrence_id、phonetic），每批使用不同 request_id。只处理 phonetic 缺失的词，不改已有音标或其他内容；不确定的发音留空并说明。保存后重新读取文章并报告仍缺少的数量。使用当前宿主模型，不调用付费 API。` }] });
    if (result.isError) throw new Error('宿主未接受音标补全请求，请重试。');
    notify('已请求补全音标；完成后重新打开文章查看。');
  });
  const disabled = !ready || !hydrated || Boolean(busy);
  const saveSettings = () => run('settings', async () => {
    const value = normalizeAppearance(settingsDraft);
    await write('save_preferences', { preferences: { appearance: value } });
    preferences.current = { ...preferences.current, appearance: value };
    setAppearance(value); setSettingsOpen(false); notify('设置已保存。');
  });
  const hasFilters = onlySelected || filters.query || filters.time !== 'all' || filters.levels.length > 0 || filters.forgotten;
  const clearFilters = () => { setOnlySelected(false); setCompactFiltersOpen(false); setFilters({ time: 'all', query: '', levels: [], forgotten: false }); };
  const openHistory = lesson_id => run('open-article', async () => {
    const result = await call('get_article', {lesson_id});
    setArticle(result.article);
    setOccurrence(null);
    setAnalysis(null);
    setReaderOrigin('history');
    setPage('read');
  });
  const recoverMessage = unsent && (
    (unsent.kind === 'reading' && generation?.id === unsent.id) ||
    (unsent.kind === 'split' && splitPlan?.id === unsent.id) ||
    (unsent.kind === 'chat' && !conversationStale && conversation?.id === unsent.id) ||
    (unsent.kind === 'review' && conversation?.id === unsent.id)
  ) && <details className="message-recovery">
    <summary>未确认发送，查看手动继续方法</summary>
    <p>先检查当前聊天。若没有收到请求，可复制下面的内容发到同一聊天，继续原任务。</p>
    <textarea readOnly aria-label="待发送的练习请求" rows={4} value={unsent.text} onFocus={event => event.target.select()} />
  </details>;
  const topicOptions = [...new Set([...articles.map(item => item.topic).filter(topic => topic?.length <= 32), '人工智能与教育', '城市与环保', '大学生活'])].filter(Boolean).slice(0, 3);
  const selectionRetry = selectionError && <button className="quiet selection-retry" disabled={disabled || selectionSaving}
    onClick={() => syncSelection().catch(() => {})}>重试同步选词</button>;
  const livePractice = Boolean(conversation && voicePrepared && !conversationStale && !conversation.review);
  const chatDraft = {topic:conversationTopic,mode:conversationMode,opening_variant:openingVariant,custom_opening:customOpening};
  const applyChat = value => {
    setConversationTopic(value.topic);
    setConversationMode(value.mode);
    setOpeningVariant(value.opening_variant);
    setCustomOpening(value.custom_opening);
  };
  const applyQuick = (draft, start) => {
    if (quick === 'reading') setConfig(draft);
    else applyChat(draft);
    if (start) setLaunch(quick);
    setQuick(null);
  };
  useEffect(() => {
    if (!launch) return;
    setLaunch(null);
    if (launch === 'reading') generate();
    else startConversation();
  }, [launch]);
  const articleHints = useMemo(() => {
    const hints = new Map();
    for (const entry of article?.word_map ?? []) {
      const key = normalize(entry.lemma);
      if (!hints.has(key)) hints.set(key, '上次阅读 · '+entry.contextual_meaning);
    }
    return hints;
  }, [article]);
  const hintFor = word => wordNote(word) || articleHints.get(normalize(word.word)) || '';
  const panelProps = {
    words, picked:sessionWords, selectedIds, note:hintFor, disabled, toggle:togglePracticeWord,
    saving:selectionSaving, retry:selectionRetry, openLibrary:() => setPage('library')
  };
  const reviewAction = <button className={livePractice ? 'primary' : undefined}
    disabled={disabled || Boolean(reviewRequested)} onClick={reviewConversation}>
    {reviewRequested ? '等待分析保存…' : '结束并复盘'}
  </button>;
  function showReview() { document.querySelector('.conversation-review')?.scrollIntoView({block:'start'}); }
  const closePreview = () => {
    const pane=earlyPane.current;
    if (pane && previewText) {
      const fraction=pane.scrollTop/Math.max(1,pane.scrollHeight-pane.clientHeight);
      if (article?.generation_id===previewText.taskId && article.article===previewText.article && readingRef.current) {
        const reader=readingRef.current;
        reader.scrollTop=fraction*(reader.scrollHeight-reader.clientHeight);
      } else previewPosition.current={id:previewText.taskId,text:previewText.article,fraction};
    }
    setPreviewText(null);
  };
  const early = staged && staged.taskId===generation?.id ? staged : null;
  const focused = focusPage === page && displayMode === 'fullscreen';
  const focusButton = <button className="quiet focus-toggle" aria-pressed={focused} onClick={() => setFocusPage(focused ? null : page)}>
    {focused ? '退出专注' : {read:'专注阅读', library:'专注选词', conversation:'专注交流'}[page]}
  </button>;
  const statusNotice = (error || notice) && <div className={`status-bar ${error ? 'error' : ''}`} role={error ? 'alert' : 'status'}><span>{error || notice}</span><div>{error && <button className="quiet" disabled={!ready || Boolean(busy)} onClick={reconnect}>重新连接</button>}{undo.length > 0 && <button className="quiet" disabled={disabled} onClick={undoChange}>撤销上次操作</button>}<button className="icon-button" aria-label="收起提示" disabled={!hydrated} onClick={() => { setError(''); setNotice(''); }}>×</button></div></div>;
  return <main ref={shellRef} className="app-shell" data-display-mode={displayMode} data-focused={focused}>
    <section className="compact-host-launcher" aria-label="词库预览">
      <div><p className="eyebrow">VOCABULARY CONTEXT</p><h1>我的词库</h1><p className="muted small">{dataConnected ? `${words.length} 个单词${manualIds.length ? ` · 已选 ${manualIds.length} 个` : ''}` : '正在连接词库…'}</p></div>
      <button className="primary" disabled={expanding} aria-label="展开学习界面" onClick={expandWorkspace}>{expanding ? '正在展开…' : '展开词库'} <span aria-hidden="true">↗</span></button>
      <small className="compact-host-hint">展开后选词、阅读或交流，也可向下滑动浏览。</small>
    </section>
    <header className="app-header"><div className="brand"><span className="brand-mark" aria-hidden="true">v<span>c</span></span><div><strong>Elis<span className="brand-divider">/</span><span className="brand-subtitle">英语学习</span></strong><span>让词汇回到语境</span></div></div><div className="header-actions">{undo.length > 0 && !notice && !error && <button className="quiet undo-shortcut" aria-label="撤销上次操作" title="撤销上次操作" disabled={disabled} onClick={undoChange}>↶</button>}<button className="quiet expand-button" disabled={expanding} aria-label={displayMode === 'fullscreen' ? '收起学习界面' : '展开学习界面'} onClick={expandWorkspace}>{expanding ? '正在展开…' : displayMode === 'fullscreen' ? '收起' : '展开'}</button><button className="quiet settings-opener" aria-label="学习设置" disabled={!hydrated || Boolean(busy)} onClick={() => { setSettingsDraft(appearance); setError(''); setSettingsOpen(true); }}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3" fill="var(--surface)"/><circle cx="15" cy="17" r="3" fill="var(--surface)"/></svg><span>设置</span></button><span className="connection"><i className={dataConnected ? 'online' : ''} />{dataConnected ? '词库已连接' : error.includes('词库服务暂时不可达') ? '词库暂不可达' : ready ? '宿主已连接' : '连接中'}</span></div></header>
    <nav className="navigation" aria-label="学习任务">{[['library', '词库'], ['practice', '阅读'], ['conversation', '英语交流'], ['history', '历史文章']].map(([key, text]) => <button key={key} aria-current={page === key || key === 'practice' && page === 'read' ? 'page' : undefined} className={page === key || key === 'practice' && page === 'read' ? 'current' : ''} onClick={() => setPage(key)}><Icon name={key}/><span>{text}</span></button>)}<button className="compact-expand-opener" disabled={expanding} aria-label={displayMode === 'fullscreen' ? '收起学习界面' : '展开学习界面'} onClick={expandWorkspace}>{displayMode === 'fullscreen' ? '收起' : '展开'}</button><button className="compact-settings-opener" aria-label="学习设置" disabled={!hydrated || Boolean(busy)} onClick={() => { setSettingsDraft(appearance); setError(''); setSettingsOpen(true); }}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></svg></button></nav>
    <div className="status-slot">{statusNotice}</div>
    {page === 'library' && <section className="workspace library-workspace direct-library">
      <div className="library-main">
        <div className="section-heading library-heading"><div><p className="eyebrow">YOUR WORD LIBRARY</p><h1><span className="library-title">选择练习单词</span><span className="wide-only">我的词库</span> <span className="muted-count">{words.length}</span>{hasFilters && !filtering && <span className="wide-only match-count">筛选出 {matchingWords.length} 词</span>}</h1><p className="library-description">把认识的词，变成会用的词。</p></div>{article && <button className="quiet wide-only library-resume" title={article.title} onClick={() => { setReaderOrigin('library'); setPage('read'); }}>继续阅读</button>}{focusButton}<button id="import-opener" className="primary" disabled={disabled} onClick={() => { setImportOpen(true); setError(''); }}>＋ 录入新词</button></div>
        <div className="library-toolbar"><label className="search-field"><Icon name="search" size={18}/><span className="sr-only">搜索词库</span><input type="search" placeholder="搜索单词或笔记" value={filters.query} onChange={e => setFilters({ ...filters, query: e.target.value })} /></label><button className="quiet compact-filter-toggle" aria-label="展开筛选" aria-expanded={compactFiltersOpen} onClick={() => setCompactFiltersOpen(value => !value)}>{compactFiltersOpen ? '收起' : hasFilters ? '筛选 · 已启用' : '筛选'}</button>
        <div data-levels={filters.levels.length > 0} data-time={filters.time !== 'all'} className={`filters ${compactFiltersOpen ? 'compact-open' : ''}`}><SelectMenu label="加入时间" value={filters.time} onChange={time => setFilters({ ...filters, time })} options={[{ value: 'all', label: '全部时间' }, { value: 'today', label: '今天' }, { value: 'yesterday', label: '昨天' }, { value: '7days', label: '近 7 天' }, { value: 'earlier', label: '更早' }]} /><FloatingDetails className="filter-details" panelClass="level-options" label={<>熟练度{filters.levels.length ? ` · ${filters.levels.length} 档` : ''}</>}>{levels.map((text, i) => <label key={i}><input type="checkbox" checked={filters.levels.includes(i)} onChange={e => setFilters({ ...filters, levels: e.target.checked ? [...filters.levels, i] : filters.levels.filter(x => x !== i) })} /><LevelGlyph value={i} /><span>{text}</span></label>)}</FloatingDetails><label className="check-label forgotten-filter"><input type="checkbox" checked={filters.forgotten} onChange={e => setFilters({ ...filters, forgotten: e.target.checked })} />反复遗忘</label></div></div>
        <div className="library-browse-controls">
        <div className="library-selection-tools"><label className="check-label"><input type="checkbox" aria-label="勾选本页单词" disabled={disabled || !pageWords.length} checked={pageWords.length > 0 && pageWords.every(word => selectedIds.has(word.id))} ref={node => { if (node) node.indeterminate = pageWords.some(word => selectedIds.has(word.id)) && !pageWords.every(word => selectedIds.has(word.id)); }} onChange={event => updateSession(ids => event.target.checked ? [...new Set([...ids, ...pageWords.map(word => word.id)])] : ids.filter(id => !pageWords.some(word => word.id === id)))} />全选本页</label><button className="quiet selected-filter" aria-label="只看已选单词" title="只看已选单词" aria-pressed={onlySelected} onClick={() => setOnlySelected(value => !value)}><span className="selected-total">已选 {manualIds.length} 词 ⌄</span><span className="wide-only">只看已选</span></button><FloatingDetails className="session-suggestions" panelClass="row-menu" closeOnAction label="帮我选"><button disabled={disabled} onClick={() => suggestSession('today')}>选中今天的词</button><button disabled={disabled} onClick={() => suggestSession('review')}>补充 4 个复习词</button></FloatingDetails>{manualIds.length > 0 && <button className="quiet clear-session" disabled={disabled} onClick={() => updateSession([])}>清空勾选</button>}{hasFilters && <button className="quiet reset-filters" onClick={clearFilters}>清除筛选</button>}</div>
        {matchingWords.length > 0 && <nav className="pagination" aria-label="词库分页">
          <span className="page-count">共 {matchingWords.length} 词 · {((visiblePage - 1) * pageSize) + 1}–{Math.min(visiblePage * pageSize, matchingWords.length)}</span>
          <label><span className="sr-only">每页词数</span><select aria-label="每页词数" value={pageSize} onChange={e => setPageSize(Number(e.target.value))}>{[12, 24, 48].map(n => <option key={n} value={n}>每页 {n} 词</option>)}</select></label>
          <div className="page-buttons">
            <button aria-label="上一页" disabled={visiblePage === 1} onClick={() => turnPage(visiblePage - 1)}>‹ 上一页</button>
            <span aria-live="polite">{visiblePage} / {totalPages}</span>
            <button className="primary" aria-label="下一页" disabled={visiblePage === totalPages} onClick={() => turnPage(visiblePage + 1)}>下一页 ›</button>
          </div>
        </nav>}
        </div>
        {!hydrated || filtering ? <p className="muted" role="status">{filtering ? '正在筛选…' : error ? '连接后即可查看词库。' : '正在读取词库…'}</p> : !matchingWords.length ? <Empty title={words.length ? onlySelected && !manualIds.length ? '还没选择练习词' : '暂时没有匹配的词' : '从今天的几个词开始'} action={!words.length ? <button className="primary" disabled={disabled} onClick={() => setImportOpen(true)}>录入新词</button> : <button className="quiet" onClick={clearFilters}>显示全部单词</button>}>{words.length ? '换一个筛选条件，或搜索其他词。' : '粘贴单词，或让 ChatGPT 识别单词本照片。保存后就能勾选练习。'}</Empty> : <div className="word-list" onScroll={event => {
          libraryScroll.current = event.currentTarget.scrollTop;
          remember({browse:{page:visiblePage,selected:onlySelected,scroll:libraryScroll.current}});
        }}>{pageWords.map(word => { const caption = wordCaption(word) || hintFor(word); return <div className={`word-row ${selectedIds.has(word.id) ? 'is-selected' : ''} ${word.paused ? 'paused' : ''}`} key={word.id}><label className="word-check"><input type="checkbox" checked={selectedIds.has(word.id)} disabled={disabled} onChange={() => togglePracticeWord(word)} /><span><strong>{word.word}</strong>{(caption || word.learning_status === 'needs_review') && <small>{caption}{word.learning_status === 'needs_review' && <b className="conversation-word-badge">对话生词</b>}</small>}</span></label><LevelSelect value={word.familiarity_level} label={`${word.word} 熟练度`} disabled={disabled} onChange={level => editWord(word, { level })} /><FloatingDetails className="row-more" panelClass="row-menu" closeOnAction label={<span aria-label={`${word.word} 更多操作`}>···</span>}><button disabled={disabled} onClick={() => setNoteDraft({word, text: isSeedNote(word.user_note) ? '' : word.user_note || ''})}>编辑备注</button><button disabled={disabled} onClick={() => editWord(word, { paused: !word.paused })}>{word.paused ? '恢复自动选入' : '暂停自动选入'}</button><button className="danger" disabled={disabled} onClick={() => run('remove', async () => { const result = await write('remove_word', { word_id: word.id, expected_version: word.version }); setUndo(result.undo_event_ids ?? []); await refresh(); notify(`已移除 ${word.word}，可撤销。`); })}>移出词库</button></FloatingDetails></div>; })}</div>}
      </div><aside className="session-dock" aria-label="本次练习"><div className="session-heading"><span className="session-symbol"><Icon name="practice" size={22}/></span><div><p className="eyebrow">READY WHEN YOU ARE</p><h2>本次练习 <span className="wide-only picked-count">{manualIds.length} 词</span></h2></div><div className="wide-only picked-tools">{selectionSaving ? <span role="status">同步中…</span> : manualIds.length > 0 && <button className="quiet" disabled={disabled} onClick={() => updateSession([])}>清空勾选</button>}</div></div>
        <div className="session-dock-info"><FloatingDetails className="session-compact-tools" panelClass="row-menu" closeOnAction label={`已选 ${manualIds.length} 词`}><button onClick={() => setOnlySelected(value => !value)}>{onlySelected ? '显示全部单词' : '只看已选单词'}</button><button disabled={disabled} onClick={() => updateSession(ids => [...ids, ...pageWords.map(word => word.id)])}>选中本页</button>{hasFilters && <button onClick={clearFilters}>清除筛选</button>}<button disabled={disabled || !manualIds.length} onClick={() => updateSession([])}>清空勾选</button><button disabled={disabled} onClick={() => suggestSession('today')}>选中今天的词</button><button disabled={disabled} onClick={() => suggestSession('review')}>补充 4 个复习词</button></FloatingDetails><strong>{manualIds.length ? <>已选 <span className="session-count">{manualIds.length}</span> 个词</> : '从几个词开始'}</strong><span>{selectionError || (selectionSaving ? '正在同步选词…' : manualIds.length ? '勾选即生效，直接开始' : '也可以不选词，自由交流')}</span></div>
        <div className="session-word-preview">{sessionWords.length ? <><div className="session-list-heading"><span>已选单词</span><button className="quiet" disabled={disabled} onClick={() => updateSession([])}>清空</button></div><div className="session-word-list">{sessionWords.map(word => <div className="session-word" key={word.id} title={hintFor(word) || word.word}><span><strong>{word.word}</strong>{hintFor(word) && <small>{hintFor(word)}</small>}</span><button className="icon-button" aria-label={`本次不练 ${word.word}`} disabled={disabled} onClick={() => togglePracticeWord(word)}>×</button></div>)}</div></> : <div className="session-empty"><Icon name="check" size={24}/><p>在左侧勾选单词<br/>让它们在下一次阅读中相遇。</p></div>}</div>
        <div className="wide-only practice-options">
          <button aria-label="阅读设置" disabled={disabled} onClick={() => setQuick('reading')}>
            <span>阅读主题</span><strong>{config.topic.trim() || '设置主题'}</strong><Icon name="arrow" size={16}/>
          </button>
          <button aria-label="交流设置" disabled={disabled} onClick={() => setQuick('chat')}>
            <span>交流话题</span><strong>{effectiveTopic}</strong><Icon name="arrow" size={16}/>
          </button>
        </div>
        <div className="session-context"><span>阅读主题</span><strong>{config.topic || '还未设置主题'}</strong><small>{{short:'短篇 · 200–300 词',standard:'标准 · 350–500 词',long:'长篇 · 550–750 词',custom:`自定义 · ${config.min_words ?? 350}–${config.max_words ?? 500} 词`}[config.length]}</small></div>
        <div className="session-dock-actions"><button className="primary" disabled={disabled || !manualIds.length && !waiting && !generation && !splitPlan} onClick={early ? () => setPreviewText(early) : waiting || splitPlan ? () => setPage('practice') : generate}>{early ? '先读正文' : waiting || splitPlan ? '查看写作进度' : generation ? '继续上次写作' : <><Icon name="practice" size={18}/><span>开始阅读</span><Icon name="arrow" size={18}/></>}</button><button className={livePractice ? "conversation-start voice-ready" : "conversation-start"} disabled={disabled} onClick={livePractice ? () => setPage('conversation') : startConversation}><Icon name="conversation" size={18}/><span>{livePractice ? '交流与复盘' : '开始交流'}</span><Icon name="arrow" size={18}/></button></div>
        {selectionRetry}
        <div className="session-dock-settings"><button className="quiet" disabled={disabled} onClick={() => setQuick('reading')}>阅读设置</button><span>·</span><button className="quiet" disabled={disabled} onClick={() => setQuick('chat')}>交流设置</button></div>
      </aside>
    </section>}
    {page === 'practice' && <section className="workspace practice-workspace">
      <div className="practice-grid task-layout">
        <div className="article-configuration task-form">
          <div className="task-heading"><h1>阅读</h1>
            {article && <button className="quiet resume-reading" onClick={() => { setReaderOrigin('practice'); setPage('read'); }}>查看上一篇文章</button>}
            <button className="quiet" onClick={() => openConversation(config.topic)}>改为英语交流 →</button>
          </div>
          {['reading','split'].includes(unsent?.kind) && recoverMessage}
          {early && <button className="primary full-width" onClick={()=>setPreviewText(early)}>先读正文 · {early.word_count} 词</button>}
          {splitPlan && <div className="pending-task" role="status"><p>分篇计划：已保存 {splitProgress} / {splitPlan.parts.length} 篇。每篇目标词已冻结，整组完成后再确认覆盖。</p>{!waiting && <><button disabled={disabled} onClick={() => { setWaiting(true); clearTimeout(pollTimer.current); watchToken.current++; pollSplit(splitPlan); }}>继续检查全部文章</button><button className="quiet" disabled={disabled} onClick={generateSplit}>继续请求未完成的分篇</button></>}</div>}{generation && !waiting && <div className="pending-task"><p>有一份尚未返回的文章任务，仍使用准备时的目标词与配置。</p><button disabled={disabled} onClick={continueGeneration}>继续检查保存结果</button><button className="quiet" disabled={disabled} onClick={() => { setGeneration(null); clearTimeout(pollTimer.current); watchToken.current++; notify('已放下等待中的任务；现在可以使用当前配置重新准备。'); }}>放下此任务，使用新配置</button></div>}{waiting && <div className="pending-task" role="status"><span className="loading-dot" />{early ? '正文已就绪，正在生成逐词释义。' : '正在等待 ChatGPT 生成正文与释义，完成后自动显示。'}<button className="quiet" onClick={() => { clearTimeout(pollTimer.current); watchToken.current++; setWaiting(false); }}>暂时停止检查</button></div>}
          <ReadingFields value={config} onChange={setConfig} disabled={disabled} topics={topicOptions} />
          {load?.high && !splitPlan && <div className="load-warning"><strong>这些词需要更多阅读空间</strong><p>按当前熟练度与复现次数，建议至少约 {load.recommended_min_words} 词。今日词和手动词不会被擅自移除。</p><button disabled={disabled || load.recommended_min_words > 2000} onClick={() => setConfig({ ...config, length: 'custom', min_words: load.recommended_min_words, max_words: Math.min(2000, Math.ceil(load.recommended_min_words * 1.25)) })}>增加篇幅</button><button onClick={() => setPage('library')}>调整词组</button><details><summary>拆篇建议</summary><p>{load.groups?.length ? load.groups.map((ids, index) => <span className="split-group" key={index}>第 {index + 1} 篇：{ids.map(id => selection.words.find(word => word.id === id)?.word ?? '').join(' · ')}</span>) : '可在宿主聊天中要求把整组词拆为多篇，每篇列明覆盖的词。'}</p></details></div>}
        </div>
        <PracticePanel {...panelProps} reading>
          <p className="launch-hint">{waiting ? '保存完成后可在历史文章中查看。' : !sessionWords.length ? '请选择练习用词' : !config.topic.trim() ? '请填写阅读主题' : invalidRange ? '请检查自定义篇幅' : load?.high && !splitPlan ? '用词较多，可增加篇幅或分篇。' : '自动保存正文与逐处释义'}</p>
          {load?.high && !splitPlan && !waiting && !generation ? <button className="primary" disabled={disabled || waiting || invalidRange || !config.topic.trim()} onClick={generateSplit}>{busy === 'generate-split' ? '正在分组…' : '分为多篇生成'}</button> : <button className="primary generation-button" disabled={disabled || !sessionWords.length || waiting || Boolean(splitPlan) || Boolean(load?.high) || invalidRange || !config.topic.trim()} onClick={generate}>{waiting ? '等待 ChatGPT 完成文章…' : busy === 'generate' ? '正在准备…' : generation ? '继续完成已准备的文章' : '生成阅读'}</button>}
        </PracticePanel>
      </div>
    </section>}
    {page === 'read' && article && <section className="reader-workspace"><div className="reader-toolbar"><button className="quiet" onClick={() => { setNotice(''); setPage(readerOrigin); }}>← {{history:'历史文章',library:'词库',practice:'阅读设置'}[readerOrigin]}</button>
      <span>{article.word_count} 词 · {readingPosition}%</span>
      {focusButton}<button className="quiet reading-display" disabled={disabled} onClick={() => { setSettingsDraft(appearance); setError(''); setSettingsOpen(true); }}>Aa 排版</button><button className="quiet" onClick={() => { openConversation(article.topic); }}>聊聊这个主题 →</button></div><progress className="reading-progress" aria-label="阅读位置" value={readingPosition} max="100"/><div className={`reader-layout ${occurrence ? 'has-active-definition' : ''}`}><article ref={readingRef} className="article-pane" onScroll={trackReading}><p className="eyebrow">{article.topic}</p><h1>{article.title}</h1><div className="article-meta">{article.word_map?.some(item => !item.phonetic?.trim()) && <button className="quiet" disabled={disabled} onClick={enrichArticlePhonetics}>补全本文缺失音标</button>}{activeAppearance.highlight ? '细线标出本次目标词。' : ''}点击有映射的词，即可查看语境释义。</div><div className="prose">{prose}</div>{article.quality_checks && <details className="reading-notes"><summary>文章写作说明</summary><p>{article.quality_checks.argument_notes}</p><p>{article.quality_checks.naturalness_notes}</p><small>由宿主模型作表达检查，不是考研质量评分。</small></details>}</article><aside className={`definition-panel ${occurrence ? 'has-definition' : ''}`} aria-label="语境释义">{occurrence ? <><div className="definition-heading">
      {sameWord.length > 1 ? <div className="word-positions">
        <button className="quiet" aria-label="上一处用法" disabled={wordIndex <= 0} onClick={() => jumpToOccurrence(sameWord[wordIndex-1])}>‹</button>
        <span aria-live="polite">同词 {wordIndex + 1} / {sameWord.length}</span>
        <button className="quiet" aria-label="下一处用法" disabled={wordIndex < 0 || wordIndex >= sameWord.length-1} onClick={() => jumpToOccurrence(sameWord[wordIndex+1])}>›</button>
      </div> : <strong>语境释义</strong>}<button className="icon-button" aria-label="关闭释义并返回所选词" onClick={closeDefinition}>×</button></div><h2>{occurrence.surface_form}</h2><div className="pronunciation"><span className="pos-badge">{posLabel(occurrence.part_of_speech)}</span><span>{occurrence.phonetic || '音标待补全'}</span></div>{occurrence.lemma.toLowerCase() !== occurrence.surface_form.toLowerCase() && <p className="lemma-note">原形 · {occurrence.lemma}</p>}<div className="contextual-meaning"><span>在这句话中</span><p>{occurrence.contextual_meaning}</p></div><div className="word-hints">
        {occurrence.meaning !== occurrence.contextual_meaning && <p className="general-meaning"><small>常用义</small> {occurrence.meaning}</p>}
        {source && wordNote(source) && ![occurrence.meaning,occurrence.contextual_meaning].includes(wordNote(source)) && <p><small>词库记录</small> {wordNote(source)}</p>}
      </div>{occurrence.collocation && <div className="collocation"><span>搭配</span><p>{occurrence.collocation}</p></div>}<div className="reader-feedback">{source ? <div className="feedback-controls"><p>熟练度 · 当前 Lv.{source.familiarity_level + 1}</p><div>{[['unknown', '再学一次', '保存为 Lv.1'], ['vague', '有点印象', '保存为 Lv.3'], ['known', '能理解', '至少保存为 Lv.4']].map(([key, text, title]) => <button key={key} disabled={disabled} title={title} onClick={() => feedback(key)}>{text}</button>)}</div><small>点选后更新词库等级，可撤销。</small></div> : <button className="primary full-width" disabled={disabled} onClick={addReadingWord}>＋ 加入词库 · {occurrence.lemma}</button>}</div>
      <DictionaryDetails item={occurrence} sentence={sentenceFor(occurrence)} prose={article.article} />{(!occurrence.phonetic || !occurrence.definitions?.length || !occurrence.related_words || !occurrence.synonyms || !occurrence.example) && <button className="enrich-button full-width" disabled={disabled || detailsPending?.occurrence_id === occurrence.occurrence_id} onClick={enrichDefinition}>{detailsPending?.occurrence_id === occurrence.occurrence_id ? '正在补全词典资料…' : '补全音标、词族与例句 ↗'}</button>}<button className="quiet syntax-button" disabled={disabled} onClick={analyze}>{busy === 'analysis' ? '正在请求…' : '查看这一句的结构'}</button>{analysis && <div className="sentence-analysis"><strong>句子结构</strong><Analysis value={analysis} /></div>}</> : <div className="definition-empty">{article.target_words?.length > 0 && <div className="reader-targets"><h2>本文目标词</h2><p>点词跳到它第一次出现的位置。</p>
      <div>{article.target_words.map(word => <button key={word.id} onClick={() => jumpToWord(word.id)}>{word.word}</button>)}</div></div>}<span aria-hidden="true">Aa</span><h2>把意思放回这一句</h2><p>点击正文中的词，释义会在这里切换。</p><small>查阅已经保存的释义，无需等待生成。</small></div>}</aside></div></section>}
    {page === 'conversation' && <section className="workspace conversation-workspace">
      <div className="conversation-grid single-conversation task-layout">
        <div className="conversation-form task-form">
          <div className="task-heading"><h1>英语交流</h1>{focusButton}
            {conversation && <button className="quiet review-link" onClick={showReview}>{reviewRequested ? '查看复盘进度 ↓' : conversation.review ? '查看复盘 ↓' : '聊后复盘 ↓'}</button>}
          </div>
          {unsent?.kind === 'chat' && recoverMessage}
          <ChatFields value={chatDraft} onChange={applyChat} disabled={disabled} />
          {livePractice && <div className="voice-ready" role="status"><strong>练习主题已发送到聊天</strong><p>等 ChatGPT 回复“好，我们开始吧。”后，手动点击语音按钮开始。也可以直接在聊天中输入“开始文字练习”。</p><small>本次主题：{conversation?.topic} · 英语交流。若语音等待你先说话，说一句“开始吧”。</small></div>}
          {conversation && <div className="conversation-review"><div className="task-heading"><h3>聊后复盘</h3><button className="quiet" onClick={() => document.querySelector('.conversation-form .task-heading')?.scrollIntoView({block:'start'})}>返回话题 ↑</button></div>{unsent?.kind === 'review' && recoverMessage}<p className="review-context">本次记录 · {conversation.topic} · {conversation.words.length} 个目标词{conversationStale && '（与当前设置不同）'}</p><p className="muted small">结束练习后由 ChatGPT 自动记录并分析。没有出现复盘时，可点下方按钮，无需粘贴。</p>{!livePractice && reviewAction}{reviewRequested && <button className="quiet" onClick={() => setReviewRequested(false)}>暂时停止等待</button>}{conversation.review ? <><p>{conversation.review.summary}</p>{(conversation.turns?.length ?? 0) > conversation.review.turn_count && <p className="muted small">复盘后又有新发言，可再次复盘。</p>}{conversation.review.strengths.length > 0 && <div><strong>做得好的地方</strong><ul>{conversation.review.strengths.map((text, i) => <li key={i}>{text}</li>)}</ul></div>}{conversation.review.gaps.map((gap, i) => <div className="review-gap" key={i}><strong>{{ vocabulary: '词汇', grammar: '语法', expression: '表达', comprehension: '理解' }[gap.kind]}</strong><blockquote>{gap.quote}</blockquote><p>{gap.correction}</p><p className="muted small">{gap.explanation}</p></div>)}{conversation.review.gaps.length === 0 && <p className="muted small">本次记录没有足够依据标记具体薄弱点。</p>}{conversation.review.next_steps.length > 0 && <div><strong>下次练什么</strong><ul>{conversation.review.next_steps.map((text, i) => <li key={i}>{text}</li>)}</ul></div>}</> : <p className="muted small">等待真实发言与分析结果。仅准备练习不会生成掌握情况。</p>}</div>}
        </div>
        <PracticePanel {...panelProps}>
          <div className="conversation-action">
            {!livePractice && <p className="launch-hint">{sessionWords.length ? '在聊天中继续文字或语音练习' : '自由交流 · 无需选词'}</p>}
            <button className={livePractice ? 'quiet full-width resend' : 'primary full-width'} disabled={disabled} onClick={startConversation}>{busy === 'host-chat' ? '正在发送练习主题…' : conversation?.review ? '开始新一轮交流' : voicePrepared ? '重新发送本次话题' : '开始交流'}</button>
          </div>
          {livePractice ? reviewAction : conversation && !conversationStale && <button className="quiet review-shortcut" onClick={showReview}>
            {reviewRequested ? '查看分析进度' : conversation.review ? '回看本轮复盘' : '前往聊后复盘'} →
          </button>}
        </PracticePanel>
      </div>
    </section>}
    {page === 'history' && <History articles={articles} currentId={article?.lesson_id} positions={preferences.current.positions ?? {}}
      state={archive} update={setArchive} disabled={disabled} open={openHistory}
      refresh={() => run('history',async () => setArticles((await call('list_articles')).articles))}
      create={() => setPage('practice')} reuse={topic => { setConfig({...config,topic}); setPage('practice'); }}/>}
    {previewText && <Dialog labelId="early-title" className="settings-modal early-reader" onClose={closePreview}>
      <div className="task-heading"><h2 id="early-title">正文预览 · {previewText.word_count} 词</h2>
        <button className="quiet" onClick={closePreview}>关闭预览</button></div>
      <article ref={earlyPane} className="article-pane"><h1>{previewText.title}</h1><div className="prose">{previewText.article}</div></article>
      <div className="early-status">{article?.generation_id===previewText.taskId ? <button className="primary" onClick={closePreview}>释义已就绪，进入查词阅读</button>
        : <small>预览稿暂时不能查词，完整校验通过后才会保存。</small>}</div>
    </Dialog>}
    {noteDraft && <Dialog labelId="note-title" className="import-modal note-editor" onClose={() => { if (!busy) setNoteDraft(null); }}>
      <h2 id="note-title">编辑备注 · {noteDraft.word.word}</h2>
      <textarea aria-label="单词备注" autoFocus maxLength={2000} rows={4} value={noteDraft.text} onChange={event => setNoteDraft({...noteDraft, text:event.target.value})} />
      {error && <p role="alert">{error}</p>}
      <div className="note-actions"><button disabled={disabled} onClick={() => setNoteDraft(null)}>取消</button>
      <button className="primary" disabled={disabled} onClick={() => editWord(noteDraft.word, {user_note:noteDraft.text.trim()})}>保存备注</button></div>
    </Dialog>}
    {importOpen && <Dialog className="import-modal" labelId="import-title" returnFocus="#import-opener" onClose={() => { if (!busy) setImportOpen(false); }}><div className="section-heading"><div><p className="eyebrow">NEW WORDS</p><h2 id="import-title">{preview ? '核对重复词或识别结果' : '录入新词'}</h2></div><button className="icon-button" aria-label="关闭单词导入" disabled={Boolean(busy)} onClick={() => setImportOpen(false)}>×</button></div>{error.includes('词库服务暂时不可达') && <div className="modal-reconnect" role="status"><span>词库暂不可达</span><button className="quiet" disabled={disabled} onClick={reconnect}>重新连接词库</button></div>}{preview ? <><div className="import-summary"><strong>{preview.items.length} 个候选词</strong><span>{preview.new_count} 新词 · {preview.existing_count} 已存在{preview.duplicate_count ? ` · 已合并 ${preview.duplicate_count} 个批内重复` : ''}</span></div><div className="import-items">{preview.items.map((item, index) => <div key={item.id} className={`import-row ${item.uncertain ? 'uncertain' : ''}`}><label className="check-label"><input aria-label={`确认加入 ${item.word}`} type="checkbox" checked={item.included} onChange={e => setPreview({ ...preview, items: preview.items.map((x, i) => i === index ? { ...x, included: e.target.checked } : x) })} /></label><div className="import-word-fields"><input aria-label={`编辑候选词 ${index + 1}`} value={item.word} onChange={e => setPreview({ ...preview, items: preview.items.map((x, i) => i === index ? { ...x, word: e.target.value } : x) })} /><input className="note-input" aria-label={`${item.word} 中文笔记`} placeholder="中文笔记（可选）" value={item.user_note ?? ''} onChange={e => setPreview({ ...preview, items: preview.items.map((x, i) => i === index ? { ...x, user_note: e.target.value } : x) })} /><small>{item.uncertain ? '请核对识别结果 · ' : ''}{item.existing ? `已在词库 · Lv.${item.previous_level + 1} → Lv.${item.level + 1}` : '新词'}{item.existing && item.previous_level !== item.level && <button className="restore-level" onClick={() => setPreview({ ...preview, items: preview.items.map((x, i) => i === index ? { ...x, level: x.previous_level } : x) })}>恢复原等级</button>}</small></div><LevelSelect label={`${item.word} 加入后熟练度`} value={item.level} onChange={level => setPreview({ ...preview, items: preview.items.map((x, i) => i === index ? { ...x, level } : x) })} /></div>)}</div><div className="modal-footer"><button className="quiet" disabled={disabled} onClick={() => setPreview(null)}>重新输入</button><button className="primary" disabled={disabled || !preview.items.some(x => x.included && x.word.trim())} onClick={confirmImport}>{busy === 'confirm' ? '正在保存…' : `确认加入 ${preview.items.filter(x => x.included).length} 个词`}</button></div></> : <><p className="muted">单词可用空格、逗号或换行分隔。短语和备注可写成「look up：查阅」，也可粘贴单词和中文释义两列。</p><textarea autoFocus aria-label="输入或粘贴单词" value={importText} onChange={e => setImportText(e.target.value)} rows={7} maxLength={50000} placeholder={'compelling\nretain\ndiminish\nimpose\nconventional'} /><div className="import-image-help"><label className="file-button"><input type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled} onChange={uploadImage} />从图片识别</label><span>{imageWaiting ? '等待宿主识别，结果不会直接保存。' : '也可在 ChatGPT 聊天中附上单词本照片，要求先确认。'}</span></div><div className="modal-footer"><span className="muted small">新词直接保存；重复词会先核对熟练度。</span><button className="primary" disabled={disabled || !importText.trim()} onClick={stageText}>{busy === 'import' ? '正在保存…' : '保存到词库'}</button></div></>}{error && <div className="modal-error" role="alert"><span>{error}</span></div>}</Dialog>}
    <footer className="app-footer"><span>{busy ? '正在保存或同步，请稍候…' : '词库、文章和阅读位置支持跨设备同步。'}</span><small data-ui-version={UI_VERSION}>界面 v{UI_VERSION}</small></footer>
    {quick && <QuickPractice kind={quick} initial={quick === 'reading' ? config : chatDraft} topics={topicOptions}
      count={manualIds.length} disabled={disabled} onApply={applyQuick} onClose={() => setQuick(null)}/>}
    {settingsOpen && <Settings example={page === 'read' ? article : null} value={settingsDraft} onChange={setSettingsDraft} onSave={saveSettings} onClose={() => { if (!busy) { setSettingsOpen(false); setError(''); } }} busy={Boolean(busy)} error={error} />}
  </main>;
}
function posLabel(value = '') {
  const key = value.trim().toLowerCase().replace(/\.$/, '');
  return ({ noun: 'n.', 名词: 'n.', verb: 'v.', 动词: 'v.', adjective: 'adj.', 形容词: 'adj.', adverb: 'adv.', 副词: 'adv.', preposition: 'prep.', 介词: 'prep.', conjunction: 'conj.', 连词: 'conj.', pronoun: 'pron.', 代词: 'pron.', determiner: 'det.', 'past participle': 'v. / 过去分词', 'present participle': 'v. / 现在分词' })[key] ?? value;
}
function DictionaryDetails({ item, sentence, prose }) {
  const offset = item.start - prose.lastIndexOf(sentence,item.start);
  const original = sentence.slice(offset,offset+item.surface_form.length) === item.surface_form
    ? <>{sentence.slice(0,offset)}<mark>{item.surface_form}</mark>{sentence.slice(offset+item.surface_form.length)}</> : sentence;
  return <div className="dictionary-details">
    {item.definitions?.length > 0 && <section className="dictionary-section"><h3>常见义项</h3><ol className="sense-list">{item.definitions.map((sense, i) => <li key={i}><span className="pos-badge">{posLabel(sense.part_of_speech)}</span><span>{sense.meaning}</span></li>)}</ol></section>}
    {[[item.related_words, '同根词', 'word-family'], [item.synonyms, '近义词 · 辨析', 'synonyms']].map(([entries, title, key]) => entries && <section key={key} className="dictionary-section"><h3>{title}</h3>{entries.length ? <div className="related-list">{entries.map((entry, i) => <div key={i}><strong>{entry.word}</strong><span>{entry.meaning}</span></div>)}</div> : <p className="muted small">暂无合适的{key === 'word-family' ? '同根词' : '近义词'}。</p>}</section>)}
    {item.example && <section className="dictionary-section original-sentence"><h3>本文原句</h3><p lang="en">{original}</p></section>}
    <section className="dictionary-section example-card"><h3>{item.example ? '例句' : '本文原句'}</h3><p lang="en">{item.example?.sentence || original}</p>{item.example?.translation && <p className="example-translation">{item.example.translation}</p>}</section>
  </div>;
}
function sourceLabels(sources = []) { return sources.map(source => ({ today: '今日词', manual: '手动必选', auto: '自动补充旧词', TODAY: '今日词', MANUAL: '手动必选', AUTO: '自动补充旧词' })[source] ?? source).join(' · '); }
function Analysis({ value }) { if (typeof value === 'string') return <p>{value}</p>; return <div>{Object.entries(value ?? {}).map(([key, text]) => <p key={key}><span>{({ sentence: '原句', feature: '结构', explanation: '说明', main_clause: '主干', clauses: '从句', modifiers: '修饰', nonfinite: '非谓语', parenthetical: '插入语' })[key] ?? key}</span><br />{typeof text === 'string' ? text : JSON.stringify(text)}</p>)}</div>; }
createRoot(document.getElementById('root')).render(<VocabularyApp />);
