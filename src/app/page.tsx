"use client";

import { useState, useRef, useEffect } from "react";

type Message = { role: "user" | "ai"; content: string };
type Tab = "chat" | "image";
type ChatSession = { id: string; title: string; messages: Message[]; model: string; createdAt: number };

/** Extract the first HTML document or html code block from a message */
function extractHtml(content: string): string | null {
  let html: string | null = null;

  // full HTML doc already present
  const fullDoc = content.match(/<html[\s\S]*<\/html>/i);
  if (fullDoc) html = fullDoc[0];

  // ```html ... ``` fenced block
  if (!html) {
    const fenced = content.match(/```html?\s*([\s\S]*?)```/i);
    if (fenced) html = fenced[1].trim();
  }

  if (!html) return null;

  // Wrap bare fragments in a full document so iframe renders correctly
  if (!/<html[\s>]/i.test(html)) {
    html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;font-family:sans-serif;}</style></head><body>${html}</body></html>`;
  }

  return html;
}

/** Render message content with fenced code blocks styled */
function MessageContent({ content }: { content: string }) {
  const parts = content.split(/(```[\s\S]*?```)/g);
  return (
    <>
      {parts.map((part, i) => {
        const codeMatch = part.match(/```(\w*)\s*([\s\S]*?)```/);
        if (codeMatch) {
          const lang = codeMatch[1];
          const code = codeMatch[2].trim();
          return (
            <div key={i} className="my-2 rounded-xl overflow-hidden border" style={{ borderColor: "var(--border)" }}>
              {lang && <div className="px-3 py-1 text-xs font-mono" style={{ background: "var(--border)", color: "var(--muted)" }}>{lang}</div>}
              <pre className="p-3 text-xs overflow-x-auto font-mono leading-relaxed" style={{ background: "var(--sidebar)", color: "var(--foreground)" }}><code>{code}</code></pre>
            </div>
          );
        }
        return <span key={i} className="whitespace-pre-wrap">{part}</span>;
      })}
    </>
  );
}

const MODELS = [
  { id: "llama-3.3-70b-versatile",  label: "Llama 3.3 70B",    tag: "Best",     desc: "Best all-rounder for chat & writing" },
  { id: "llama-3.1-8b-instant",     label: "Llama 3.1 8B",     tag: "Fastest",  desc: "Fastest replies, simple questions" },
  { id: "openai/gpt-oss-120b",      label: "GPT OSS 120B",     tag: "Coding",   desc: "Best for code, logic & complex tasks" },
  { id: "openai/gpt-oss-20b",       label: "GPT OSS 20B",      tag: "Balanced", desc: "Fast coding help & reasoning" },
];

const SUGGESTIONS = [
  "Explain quantum entanglement simply",
  "Write a short poem about the ocean",
  "What's the best way to learn a new language?",
  "Give me a creative startup idea",
];

export default function Home() {
  const [tab, setTab] = useState<Tab>("chat");
  const [dark, setDark] = useState(false);
  const [model, setModel] = useState(MODELS[0].id);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);

  // Chat history
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  // Load sessions from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem("mrgleb_sessions");
      if (saved) setSessions(JSON.parse(saved));
    } catch {}
  }, []);

  // Persist sessions to localStorage whenever they change
  useEffect(() => {
    if (sessions.length > 0) localStorage.setItem("mrgleb_sessions", JSON.stringify(sessions));
  }, [sessions]);

  // Apply dark class to <html> so body bg also changes
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  // Chat state
  const [messages, setMessages] = useState<Message[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Sync active session messages whenever messages change
  useEffect(() => {
    if (!activeSessionId || messages.length === 0) return;
    setSessions((prev) =>
      prev.map((s) => s.id === activeSessionId ? { ...s, messages } : s)
    );
  }, [messages, activeSessionId]);

  // Image state
  const [imagePrompt, setImagePrompt] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, chatLoading]);

  function newChat() {
    setMessages([]);
    setActiveSessionId(null);
    setPreviewHtml(null);
  }

  function loadSession(session: ChatSession) {
    setMessages(session.messages);
    setActiveSessionId(session.id);
    setModel(session.model);
    setPreviewHtml(null);
  }

  function deleteSession(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (next.length === 0) localStorage.removeItem("mrgleb_sessions");
      else localStorage.setItem("mrgleb_sessions", JSON.stringify(next));
      return next;
    });
    if (activeSessionId === id) newChat();
  }

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    const prompt = chatInput.trim();
    if (!prompt || chatLoading) return;
    // Create a new session if this is a fresh conversation
    if (messages.length === 0) {
      const sessionId = Date.now().toString();
      const newSession: ChatSession = { id: sessionId, title: prompt.slice(0, 50), messages: [], model, createdAt: Date.now() };
      setSessions((prev) => [newSession, ...prev]);
      setActiveSessionId(sessionId);
    }
    setMessages((m) => [...m, { role: "user", content: prompt }]);
    setChatInput("");
    setChatLoading(true);
    // Add an empty AI message we'll stream into
    setMessages((m) => [...m, { role: "ai", content: "" }]);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, model }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        setMessages((m) => {
          const copy = [...m];
          copy[copy.length - 1] = { role: "ai", content: data.error ?? "Error." };
          return copy;
        });
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let rafId: number | null = null;
      const flush = () => {
        const captured = buffer;
        buffer = "";
        rafId = null;
        setMessages((m) => {
          const copy = [...m];
          copy[copy.length - 1] = { role: "ai", content: copy[copy.length - 1].content + captured };
          return copy;
        });
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done) { if (buffer) flush(); break; }
        buffer += decoder.decode(value, { stream: true });
        if (!rafId) rafId = requestAnimationFrame(flush);
      }
    } catch {
      setMessages((m) => {
        const copy = [...m];
        copy[copy.length - 1] = { role: "ai", content: "Error connecting to the chat API." };
        return copy;
      });
    } finally {
      setChatLoading(false);
    }
  }

  async function generateImage(e: React.FormEvent) {
    e.preventDefault();
    const prompt = imagePrompt.trim();
    if (!prompt || imageLoading) return;
    setImageLoading(true);
    setImageUrl(null);
    setImageError(null);
    try {
      const res = await fetch("/api/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      const data = await res.json();
      if (data.error) setImageError(data.error);
      else setImageUrl(data.image);
    } catch {
      setImageError("Error connecting to the image API.");
    } finally {
      setImageLoading(false);
    }
  }

  return (
    <div className="flex h-screen overflow-hidden" style={{ background: "var(--background)", color: "var(--foreground)", fontFamily: "var(--font-geist-sans)" }}>

      {/* Sidebar */}
      <aside className="hidden md:flex flex-col w-64 shrink-0 border-r overflow-hidden" style={{ background: "var(--sidebar)", borderColor: "var(--border)" }}>
        {/* Logo + New Chat */}
        <div className="flex items-center justify-between px-4 pt-5 pb-3 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold" style={{ background: "var(--accent)" }}>G</div>
            <span className="font-semibold text-sm tracking-tight">Mr. Gleb AI</span>
          </div>
          <button onClick={newChat} title="New chat"
            className="w-7 h-7 rounded-lg flex items-center justify-center transition-all hover:opacity-80"
            style={{ background: "var(--accent)", color: "#fff" }}>
            <svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14"/></svg>
          </button>
        </div>

        {/* Nav */}
        <nav className="flex flex-col gap-1 px-3 pb-3 shrink-0">
          <button onClick={() => setTab("chat")}
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-all text-left"
            style={tab === "chat" ? { background: "var(--accent)", color: "#fff" } : { color: "var(--muted)" }}>
            <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" /></svg>
            Chat
          </button>
          <button onClick={() => setTab("image")}
            className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-all text-left"
            style={tab === "image" ? { background: "var(--accent)", color: "#fff" } : { color: "var(--muted)" }}>
            <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="3" width="18" height="18" rx="3" /><path strokeLinecap="round" d="M3 16l5-5 4 4 3-3 6 6" /></svg>
            Image
          </button>
        </nav>

        {/* Chat history */}
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden border-t" style={{ borderColor: "var(--border)" }}>
          <p className="px-5 pt-3 pb-1 text-xs font-semibold uppercase tracking-widest shrink-0" style={{ color: "var(--muted)" }}>History</p>
          {sessions.length === 0 ? (
            <p className="px-5 py-2 text-xs" style={{ color: "var(--muted)" }}>No conversations yet</p>
          ) : (
            <div className="flex-1 overflow-y-auto px-3 pb-3 flex flex-col gap-0.5">
              {sessions.map((s) => (
                <div key={s.id}
                  onClick={() => { loadSession(s); setTab("chat"); }}
                  className="group flex items-center gap-2 w-full text-left px-3 py-2 rounded-xl text-xs transition-all cursor-pointer"
                  style={activeSessionId === s.id
                    ? { background: "var(--accent)", color: "#fff" }
                    : { color: "var(--foreground)" }}>
                  <svg width="11" height="11" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" className="shrink-0"><path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" /></svg>
                  <span className="flex-1 truncate">{s.title}</span>
                  <span onClick={(e) => deleteSession(s.id, e)}
                    className="shrink-0 opacity-0 group-hover:opacity-50 hover:!opacity-100 transition-opacity">
                    ✕
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Model + footer */}
        <div className="shrink-0 px-4 py-3 border-t" style={{ borderColor: "var(--border)" }}>
          <p className="text-xs font-semibold uppercase tracking-widest mb-1.5" style={{ color: "var(--muted)" }}>Model</p>
          <select value={model} onChange={(e) => setModel(e.target.value)}
            className="w-full text-xs rounded-lg px-2 py-1.5 outline-none cursor-pointer border"
            style={{ background: "var(--bubble-ai)", color: "var(--foreground)", borderColor: "var(--border)" }}>
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>{m.label} — {m.desc}</option>
            ))}
          </select>
          <p className="text-xs mt-2" style={{ color: "var(--muted)" }}>Groq · Stable Diffusion</p>
        </div>
      </aside>

      {/* Main */}
      <div className="flex flex-col flex-1 min-w-0">

        {/* Top bar */}
        <header className="flex items-center justify-between px-6 py-4 border-b shrink-0" style={{ borderColor: "var(--border)" }}>
          <div className="flex items-center gap-3">
            {/* Mobile tabs */}
            <div className="flex md:hidden gap-1 p-1 rounded-xl" style={{ background: "var(--sidebar)" }}>
              <button onClick={() => setTab("chat")} className="px-4 py-1.5 rounded-lg text-sm font-medium transition-all" style={tab === "chat" ? { background: "var(--accent)", color: "#fff" } : { color: "var(--muted)" }}>Chat</button>
              <button onClick={() => setTab("image")} className="px-4 py-1.5 rounded-lg text-sm font-medium transition-all" style={tab === "image" ? { background: "var(--accent)", color: "#fff" } : { color: "var(--muted)" }}>Image</button>
            </div>
            <h1 className="hidden md:block text-sm font-medium truncate max-w-xs" style={{ color: "var(--muted)" }}>
              {tab === "chat"
                ? (activeSessionId ? sessions.find((s) => s.id === activeSessionId)?.title ?? "Chat" : "New conversation")
                : "Image generation"}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full shrink-0" style={{ background: "#4ade80" }} />
              {/* Model dropdown — always visible */}
              <select
                value={model}
                onChange={(e) => { setModel(e.target.value); setMessages([]); }}
                className="text-xs font-medium rounded-lg px-2 py-1.5 outline-none cursor-pointer border"
                style={{ background: "var(--sidebar)", color: "var(--foreground)", borderColor: "var(--border)" }}
              >
                {MODELS.map((m) => (
                  <option key={m.id} value={m.id}>{m.label} — {m.desc}</option>
                ))}
              </select>
            </div>
            <button
              onClick={() => setDark((d) => !d)}
              className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
              style={{ background: "var(--sidebar)", color: "var(--muted)" }}
              title={dark ? "Switch to light" : "Switch to dark"}
            >
              {dark ? (
                <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5"/><path strokeLinecap="round" d="M12 2v2M12 20v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M2 12h2M20 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>
              ) : (
                <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" d="M21 12.79A9 9 0 1111.21 3a7 7 0 109.79 9.79z"/></svg>
              )}
            </button>
          </div>
        </header>

        {/* Chat panel */}
        {tab === "chat" && (
          <div className="flex flex-col flex-1 min-h-0">
            {/* Messages + preview row */}
            <div className="relative flex flex-1 min-h-0 overflow-hidden">
              {/* Messages scroll area */}
              <div className="flex-1 overflow-y-auto px-6 py-6 flex flex-col gap-6 min-w-0">
                {/* Empty state */}
                {messages.length === 0 && (
                  <div className="flex flex-col items-center justify-center flex-1 gap-8 py-16">
                    <div>
                      <div className="w-16 h-16 rounded-2xl flex items-center justify-center text-white text-2xl font-bold mx-auto mb-4" style={{ background: "var(--accent)" }}>G</div>
                      <h2 className="text-2xl font-semibold text-center tracking-tight">How can I help you?</h2>
                      <p className="text-sm text-center mt-2" style={{ color: "var(--muted)" }}>Ask anything — powered by Groq cloud.</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-lg">
                      {SUGGESTIONS.map((s) => (
                        <button key={s} onClick={() => setChatInput(s)}
                          className="text-left px-4 py-3 rounded-2xl text-sm border transition-all hover:shadow-sm"
                          style={{ borderColor: "var(--border)", background: "var(--bubble-ai)", color: "var(--foreground)" }}>
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Messages */}
                {messages.map((m, i) => {
                  const html = m.role === "ai" ? extractHtml(m.content) : null;
                  return (
                    <div key={i} className={`flex gap-3 ${m.role === "user" ? "flex-row-reverse" : "flex-row"}`}>
                      <div className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-xs font-bold"
                        style={m.role === "user" ? { background: "var(--foreground)", color: "var(--background)" } : { background: "var(--accent)", color: "#fff" }}>
                        {m.role === "user" ? "You" : "G"}
                      </div>
                      <div className="max-w-[80%] flex flex-col gap-2">
                        <div className="px-4 py-3 rounded-2xl text-sm leading-relaxed shadow-sm"
                          style={m.role === "user"
                            ? { background: "var(--bubble-user)", color: "var(--background)", borderRadius: "1rem 0.25rem 1rem 1rem" }
                            : { background: "var(--bubble-ai)", color: "var(--foreground)", border: "1px solid var(--border)", borderRadius: "0.25rem 1rem 1rem 1rem" }}>
                          {m.role === "ai" ? <MessageContent content={m.content} /> : m.content}
                        </div>
                        {html && (
                          <button
                            onClick={() => setPreviewHtml(previewHtml === html ? null : html)}
                            className="self-start flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all"
                            style={previewHtml === html
                              ? { background: "var(--accent)", color: "#fff", borderColor: "transparent" }
                              : { background: "var(--bubble-ai)", color: "var(--accent)", borderColor: "var(--accent)" }}>
                            <svg width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"/></svg>
                            {previewHtml === html ? "Hide Preview" : "Live Preview"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Thinking dots */}
                {chatLoading && messages[messages.length - 1]?.content === "" && (
                  <div className="flex gap-3">
                    <div className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-xs font-bold text-white" style={{ background: "var(--accent)" }}>G</div>
                    <div className="px-4 py-3 rounded-2xl text-sm border" style={{ background: "var(--bubble-ai)", borderColor: "var(--border)", borderRadius: "0.25rem 1rem 1rem 1rem" }}>
                      <span className="flex gap-1 items-center" style={{ color: "var(--muted)" }}>
                        <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: "var(--muted)", animationDelay: "0ms" }} />
                        <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: "var(--muted)", animationDelay: "150ms" }} />
                        <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: "var(--muted)", animationDelay: "300ms" }} />
                      </span>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Live preview — full overlay */}
              {previewHtml && (
                <div className="absolute inset-0 z-10 flex flex-col" style={{ background: "#fff" }}>
                  {/* Toolbar */}
                  <div className="flex items-center gap-3 px-4 py-2 shrink-0 border-b" style={{ background: "var(--sidebar)", borderColor: "var(--border)" }}>
                    <button
                      onClick={() => setPreviewHtml(null)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all hover:opacity-80"
                      style={{ background: "var(--bubble-ai)", borderColor: "var(--border)", color: "var(--foreground)" }}
                    >
                      <svg width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/></svg>
                      Back to chat
                    </button>
                    <span className="text-xs font-semibold" style={{ color: "var(--muted)" }}>Live Preview</span>
                  </div>
                  <iframe key={previewHtml} srcDoc={previewHtml} sandbox="allow-scripts"
                    className="flex-1 w-full" style={{ border: "none" }} title="Live Preview" />
                </div>
              )}
            </div>

            {/* Input bar */}
            <div className="px-6 pb-6 pt-2 shrink-0">
              <form onSubmit={sendChat} className="flex items-end gap-3 p-3 rounded-2xl border shadow-sm"
                style={{ background: "var(--bubble-ai)", borderColor: "var(--border)" }}>
                <textarea
                  className="flex-1 resize-none bg-transparent text-sm outline-none leading-relaxed placeholder:text-gray-400"
                  style={{ color: "var(--foreground)" }}
                  placeholder="Message Mr. Gleb AI…"
                  rows={1}
                  value={chatInput}
                  onChange={(e) => {
                    setChatInput(e.target.value);
                    e.target.style.height = "auto";
                    e.target.style.height = Math.min(e.target.scrollHeight, 160) + "px";
                  }}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(e as unknown as React.FormEvent); } }}
                  disabled={chatLoading}
                />
                <button type="submit" disabled={chatLoading || !chatInput.trim()}
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-all disabled:opacity-30"
                  style={{ background: "var(--accent)", color: "#fff" }}>
                  <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M12 5l7 7-7 7" /></svg>
                </button>
              </form>
              <p className="text-center text-xs mt-2" style={{ color: "var(--muted)" }}>Shift + Enter for new line</p>
            </div>
          </div>
        )}

        {/* Image panel */}
        {tab === "image" && (
          <div className="flex flex-col flex-1 min-h-0 px-6 py-6 gap-4">
            <form onSubmit={generateImage} className="flex gap-3">
              <input
                className="flex-1 px-4 py-3 rounded-2xl border text-sm outline-none transition-all"
                style={{ background: "var(--bubble-ai)", borderColor: "var(--border)", color: "var(--foreground)" }}
                placeholder="Describe the image you want to create…"
                value={imagePrompt}
                onChange={(e) => setImagePrompt(e.target.value)}
                disabled={imageLoading}
              />
              <button
                type="submit"
                disabled={imageLoading || !imagePrompt.trim()}
                className="px-5 py-3 rounded-2xl text-sm font-medium transition-all disabled:opacity-40"
                style={{ background: "var(--accent)", color: "#fff" }}
              >
                {imageLoading ? "Generating…" : "Generate"}
              </button>
            </form>

            <div
              className="flex-1 rounded-3xl border flex items-center justify-center overflow-hidden"
              style={{ background: "var(--sidebar)", borderColor: "var(--border)", minHeight: 320 }}
            >
              {imageLoading && (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-10 h-10 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: "var(--accent)", borderTopColor: "transparent" }} />
                  <p className="text-sm" style={{ color: "var(--muted)" }}>Painting your vision… (~30s)</p>
                </div>
              )}
              {imageError && (
                <div className="px-8 py-6 rounded-2xl border text-center" style={{ borderColor: "#fca5a5", background: "#fff1f2", color: "#b91c1c" }}>
                  <p className="text-sm">{imageError}</p>
                </div>
              )}
              {imageUrl && !imageLoading && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imageUrl} alt="Generated" className="w-full h-full object-contain rounded-3xl" />
              )}
              {!imageLoading && !imageUrl && !imageError && (
                <div className="flex flex-col items-center gap-3" style={{ color: "var(--muted)" }}>
                  <svg width="40" height="40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.2"><rect x="3" y="3" width="18" height="18" rx="3" /><path strokeLinecap="round" d="M3 16l5-5 4 4 3-3 6 6" /></svg>
                  <p className="text-sm">Your image will appear here</p>
                </div>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}


