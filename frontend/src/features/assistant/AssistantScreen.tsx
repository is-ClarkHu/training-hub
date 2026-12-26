// Assistant tab (SPEC §9 / PLAN-ai-chatrooms). A collapsible left drawer lists the
// user's chatrooms (create / rename / reorder / delete); the main pane is the chat
// for the active room, with a per-room data-permission bar and a "used this turn"
// disclosure under each answer. History loads from the local store (chat_messages,
// synced); new turns go through the backend, which persists them server-side.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  db,
  ensureDefaultChatroom,
  getChatrooms,
  createChatroom,
  renameChatroom,
  reorderChatrooms,
  updateChatroomPerms,
  updateChatroomAi,
  deleteChatroom,
  createChatroomMemory,
} from '../../db'
import type { Chatroom, ChatroomPermCategory } from '../../supabase/types'
import { AI_PROVIDERS, PROVIDER_META, aiPayload, getTaskCfg, hasBackend, payloadForProvider, type AiProvider } from '../../ai/config'
import { useSlowHint } from '../../ai/useSlowHint'
import { useLanguage } from '../../i18n'
import { flushToServer } from '../../sync'
import { askAssistant } from './assistantClient'
import { MemoryPanel } from './MemoryPanel'
import { DataPanel } from './DataPanel'
import './assistant.css'

interface Msg {
  role: 'user' | 'assistant'
  content: string
  sources?: string[]
  suggestedMemory?: string      // AI-proposed memory pending the user's save/dismiss
}

// Permission categories. `level`: 'sensitive' = visual cue; 'high' = high-sensitivity
// (medical) → enabling asks for confirmation. intimacy is deliberately absent —
// hard-isolated, never AI.
const PERM_CATS: { key: ChatroomPermCategory; zh: string; en: string; level?: 'sensitive' | 'high' }[] = [
  { key: 'profile_min', zh: '目标/体重', en: 'Goals' },
  { key: 'training', zh: '训练记录', en: 'Training' },
  { key: 'injuries', zh: '伤病记录', en: 'Injuries', level: 'sensitive' },
  { key: 'basics', zh: '基础资料', en: 'Basics' },
  { key: 'training_env', zh: '训练环境', en: 'Environment' },
  { key: 'supplements', zh: '补剂', en: 'Supplements' },
  { key: 'food', zh: '饮食', en: 'Food' },
  { key: 'notes', zh: '笔记', en: 'Notes' },
  { key: 'medical', zh: '医疗背景', en: 'Medical', level: 'high' },
]

export function AssistantScreen() {
  const { lang } = useLanguage()
  const { t } = useTranslation()
  const [rooms, setRooms] = useState<Chatroom[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  // Open by default only on wide screens. On a phone the rooms list floats over
  // the chat as an overlay drawer (see assistant.css), so it starts closed.
  const [sidebarOpen, setSidebarOpen] = useState(
    () => typeof window === 'undefined' || window.matchMedia('(min-width: 900px)').matches,
  )
  const [permsOpen, setPermsOpen] = useState(false)
  const [rightPanel, setRightPanel] = useState<null | 'memory' | 'data'>(null)
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  // Chat needs the relay (it reads your data + enforces room permissions server-side);
  // without one there's nothing to send to, so say so rather than fail on submit.
  const aiOffline = !hasBackend()
  const waking = useSlowHint(busy)
  const [error, setError] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void ensureDefaultChatroom().then((rs) => {
      setRooms(rs)
      setActiveId((cur) => cur ?? rs[0]?.id ?? null)
    })
  }, [])

  // Chat history for the active room only.
  useEffect(() => {
    if (!activeId) {
      setMessages([])
      return
    }
    void db.chat_messages.toArray().then((rows) => {
      setMessages(
        rows
          .filter((m) => !m.deleted && m.chatroom_id === activeId)
          .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
          .map((m) => ({ role: m.role, content: m.content })),
      )
    })
  }, [activeId])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, busy])

  const activeRoom = rooms.find((r) => r.id === activeId) ?? null
  // Which model this room actually talks to (room override, else the assistant
  // default) — drives the chat avatar so it's clear who's answering.
  const roomProvider = (activeRoom?.provider as AiProvider) || getTaskCfg('assistant').provider
  const bot = PROVIDER_META[roomProvider] ?? PROVIDER_META.deepseek

  // On a phone the rooms list is an overlay — dismiss it once a room is chosen.
  function selectRoom(id: string) {
    setActiveId(id)
    if (window.matchMedia('(max-width: 899px)').matches) setSidebarOpen(false)
  }

  async function refreshRooms(selectId?: string) {
    const rs = await getChatrooms()
    setRooms(rs)
    if (selectId) setActiveId(selectId)
  }

  async function onNewRoom() {
    const name = window.prompt(lang === 'zh' ? '新聊天室名称' : 'New chatroom name')?.trim()
    if (!name) return
    const room = await createChatroom(name)
    await refreshRooms(room.id)
  }

  async function onRenameRoom(room: Chatroom) {
    const name = window.prompt(lang === 'zh' ? '重命名聊天室' : 'Rename chatroom', room.name)?.trim()
    if (!name || name === room.name) return
    await renameChatroom(room.id, name)
    await refreshRooms()
  }

  async function onDeleteRoom(room: Chatroom) {
    const msg =
      lang === 'zh'
        ? `删除聊天室「${room.name}」?\n\n会永久删除该聊天室的消息、摘要和相关记忆,但不会删除你的训练、伤病等原始记录。`
        : `Delete chatroom “${room.name}”?\n\nThis permanently removes its messages, summary and memories — but never your training, injury or other raw records.`
    if (!window.confirm(msg)) return
    await deleteChatroom(room.id)
    const rs = await ensureDefaultChatroom()
    setRooms(rs)
    if (activeId === room.id) setActiveId(rs[0]?.id ?? null)
  }

  async function onMove(room: Chatroom, dir: -1 | 1) {
    const idx = rooms.findIndex((r) => r.id === room.id)
    const swap = idx + dir
    if (idx < 0 || swap < 0 || swap >= rooms.length) return
    const ids = rooms.map((r) => r.id)
    ;[ids[idx], ids[swap]] = [ids[swap], ids[idx]]
    await reorderChatrooms(ids)
    await refreshRooms()
  }

  async function onSetRoomAi(provider: string) {
    if (!activeRoom) return
    if (provider === '') await updateChatroomAi(activeRoom.id, null, null)
    else await updateChatroomAi(activeRoom.id, provider, null) // null model = that provider's tier (Settings → AI)
    await refreshRooms()
  }

  async function onTogglePerm(cat: ChatroomPermCategory) {
    if (!activeRoom) return
    const turningOn = !activeRoom.perms[cat]
    // High-sensitivity (medical): require an explicit confirm to enable.
    if (turningOn && PERM_CATS.find((c) => c.key === cat)?.level === 'high') {
      const ok = window.confirm(
        lang === 'zh'
          ? '允许这个聊天室读取你的医疗背景?这属于高敏感信息,AI 会用它来注意运动安全。'
          : 'Let this room read your medical background? This is highly sensitive; the AI uses it for exercise safety.',
      )
      if (!ok) return
    }
    const next = { ...activeRoom.perms, [cat]: turningOn }
    await updateChatroomPerms(activeRoom.id, next)
    await refreshRooms()
  }

  function dismissSuggestion(i: number) {
    setMessages((ms) => ms.map((m, idx) => (idx === i ? { ...m, suggestedMemory: undefined } : m)))
  }
  async function saveSuggestion(i: number, text: string) {
    if (activeId) await createChatroomMemory(activeId, text, false)
    dismissSuggestion(i)
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const text = input.trim()
    if (!text || busy || !activeId) return
    setInput('')
    setError(null)
    setMessages((m) => [...m, { role: 'user', content: text }])
    setBusy(true)
    const ai = activeRoom?.provider
      ? payloadForProvider(activeRoom.provider as AiProvider, activeRoom.model)
      : aiPayload('assistant')
    try {
      // The backend reads perms + training data from Supabase, so local-only
      // writes (a just-toggled permission, a workout logged offline, this room
      // itself) must reach the server first — otherwise the AI answers against
      // stale data ("I can't see your records" right after you granted them).
      await flushToServer().catch(() => {})
      const { reply, sources, suggestedMemory } = await askAssistant(text, activeId, ai)
      setMessages((m) => [...m, { role: 'assistant', content: reply, sources, suggestedMemory: suggestedMemory || undefined }])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="asst-layout">
      {/* Overlay scrim behind the floating rooms / right panel on phones; hidden
          on desktop where those panels are inline (see assistant.css). */}
      {(sidebarOpen || rightPanel) && (
        <div
          className="asst-overlay-backdrop"
          onClick={() => {
            setSidebarOpen(false)
            setRightPanel(null)
          }}
        />
      )}
      {sidebarOpen && (
        <aside className="asst-rooms">
          <button className="th-btn asst-newroom" type="button" onClick={onNewRoom}>
            {lang === 'zh' ? '+ 新聊天室' : '+ New room'}
          </button>
          <ul className="asst-roomlist">
            {rooms.map((r, i) => (
              <li key={r.id} className={`asst-room ${r.id === activeId ? 'is-active' : ''}`}>
                <button className="asst-room-name" type="button" onClick={() => selectRoom(r.id)}>
                  {r.name}
                </button>
                {r.id === activeId && (
                  <span className="asst-room-actions">
                    <button type="button" title={lang === 'zh' ? '重命名' : 'Rename'} onClick={() => onRenameRoom(r)}>✎</button>
                    <button type="button" title={lang === 'zh' ? '上移' : 'Up'} disabled={i === 0} onClick={() => onMove(r, -1)}>↑</button>
                    <button type="button" title={lang === 'zh' ? '下移' : 'Down'} disabled={i === rooms.length - 1} onClick={() => onMove(r, 1)}>↓</button>
                    <button type="button" title={lang === 'zh' ? '删除' : 'Delete'} onClick={() => onDeleteRoom(r)}>🗑</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </aside>
      )}

      <div className="asst-screen">
        <div className="asst-header">
          <button
            className="asst-drawer-toggle"
            type="button"
            aria-label={lang === 'zh' ? '聊天室列表' : 'Chatrooms'}
            onClick={() => setSidebarOpen((o) => !o)}
          >
            ☰
          </button>
          <span className="asst-roomhead">{activeRoom?.name ?? ''}</span>
          {activeRoom && (
            <select
              className="asst-ai-select"
              value={activeRoom.provider ?? ''}
              onChange={(e) => onSetRoomAi(e.target.value)}
              title={lang === 'zh' ? '本聊天室使用的 AI' : "This room's AI"}
            >
              <option value="">{lang === 'zh' ? '默认 AI' : 'Default AI'}</option>
              {AI_PROVIDERS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          )}
        </div>

        <div className="asst-perms">
          {activeRoom && <button
            type="button"
            className="th-pill asst-perms-toggle"
            aria-expanded={permsOpen}
            onClick={() => setPermsOpen((o) => !o)}
          >
            {t('assistant.perms', { n: PERM_CATS.filter((c) => activeRoom.perms[c.key]).length })} {permsOpen ? '▴' : '▾'}
          </button>}
          <span className="asst-right-tabs">
            <button
              className={`th-pill ${rightPanel === 'memory' ? 'on' : ''}`}
              type="button"
              onClick={() => setRightPanel((p) => (p === 'memory' ? null : 'memory'))}
            >
              {lang === 'zh' ? '记忆' : 'Memory'}
            </button>
            <button
              className={`th-pill ${rightPanel === 'data' ? 'on' : ''}`}
              type="button"
              onClick={() => setRightPanel((p) => (p === 'data' ? null : 'data'))}
            >
              {lang === 'zh' ? '资料' : 'Data'}
            </button>
          </span>
          {activeRoom && permsOpen && <span className="asst-perms-break" />}
          {activeRoom && permsOpen && PERM_CATS.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`th-pill asst-perm ${activeRoom.perms[c.key] ? 'on' : ''} ${c.level ? `lvl-${c.level}` : ''}`}
              aria-pressed={!!activeRoom.perms[c.key]}
              onClick={() => onTogglePerm(c.key)}
            >
              {activeRoom.perms[c.key] ? '✓ ' : ''}
              {lang === 'zh' ? c.zh : c.en}
            </button>
          ))}
        </div>

        <div className="asst-log">
          {messages.length === 0 && (
            <p className="asst-hint">
              {lang === 'zh'
                ? '问我关于你训练数据的问题,例如「我的卧推进步如何?」'
                : 'Ask about your training data, e.g. “How is my bench progressing?”'}
            </p>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`asst-msg ${m.role}`}>
              {m.role === 'assistant' && (
                <span className="asst-avatar" style={{ background: bot.color }} title={bot.label}>{bot.glyph}</span>
              )}
              <span className="asst-bubble">{m.content}</span>
              {m.role === 'assistant' && m.sources && m.sources.length > 0 && (
                <span className="asst-sources">
                  {(lang === 'zh' ? '本次使用:' : 'Used: ') + m.sources.join(' · ')}
                </span>
              )}
              {m.role === 'assistant' && m.suggestedMemory && (
                <span className="asst-suggest">
                  <span className="asst-suggest-text">💡 {m.suggestedMemory}</span>
                  <button type="button" onClick={() => saveSuggestion(i, m.suggestedMemory!)}>
                    {lang === 'zh' ? '存为记忆' : 'Save'}
                  </button>
                  <button type="button" className="asst-suggest-x" onClick={() => dismissSuggestion(i)}>×</button>
                </span>
              )}
            </div>
          ))}
          {busy && (
            <div className="asst-msg assistant">
              <span className="asst-avatar" style={{ background: bot.color }} title={bot.label}>{bot.glyph}</span>
              <span className="asst-bubble asst-typing">…</span>
              {waking && (
                <span className="asst-waking">
                  {lang === 'zh'
                    ? '正在唤醒 AI 服务(闲置后首次提问约需 1 分钟)…'
                    : 'Waking the AI service (the first question after idle takes ~1 min)…'}
                </span>
              )}
            </div>
          )}
          {error && <p className="th-error">{error}</p>}
          <div ref={endRef} />
        </div>

        {aiOffline ? (
          <p className="asst-offline">
            {lang === 'zh'
              ? 'AI 问答在这个线上版本不可用 —— 它需要一个后端服务来读取你的数据并执行聊天室权限。本地运行(localhost)或部署后端后即可使用。'
              : 'AI chat is unavailable in this hosted build — it needs a backend to read your data and enforce room permissions. Run locally, or deploy the relay, to enable it.'}
          </p>
        ) : (
          <form className="asst-form" onSubmit={onSubmit}>
            <input
              className="th-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={lang === 'zh' ? '输入消息…' : 'Type a message…'}
              disabled={busy}
            />
            <button className="th-btn asst-send" type="submit" disabled={busy || !input.trim() || !activeId}>
              {lang === 'zh' ? '发送' : 'Send'}
            </button>
          </form>
        )}
        <p className="asst-disclaimer">
          {lang === 'zh'
            ? 'AI 可能出错,仅供参考。重要的健康、伤病或医疗决定请咨询专业人士。'
            : 'AI can make mistakes — for reference only. Consult a professional for important health, injury or medical decisions.'}
        </p>
      </div>

      {rightPanel === 'memory' && activeRoom && <MemoryPanel room={activeRoom} rooms={rooms} lang={lang} />}
      {rightPanel === 'data' && <DataPanel lang={lang} />}
    </div>
  )
}
