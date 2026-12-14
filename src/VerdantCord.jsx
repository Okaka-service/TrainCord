import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  collection, doc, onSnapshot, query, where, setDoc, addDoc, updateDoc,
  deleteDoc, getDoc, serverTimestamp, runTransaction,
} from "firebase/firestore";
import { updateProfile } from "firebase/auth";
import {
  Hash, MessageSquare, Volume2, Plus, Search, Pin, ImagePlus, BarChart3,
  Send, LogOut, Menu, Users, X, Mic, MicOff, Headphones, Video, MonitorUp,
  Megaphone, TrainFront, Bell, Check,
} from "lucide-react";
import {
  db, auth, loginWithGoogle, registerWithEmail, loginWithEmail, logout, watchAuth,
} from "./firebase.js";

const REACTIONS = ["👍", "❤️", "🚃", "🎉", "👀"];
const DEFAULT_SERVER = { id: "main", name: "RailCord", icon: "🚃" };
const DEFAULT_CHANNELS = [
  { id: "main-general", serverId: "main", name: "雑談", type: "text", topic: "鉄道の雑談はこちら" },
  { id: "main-photo", serverId: "main", name: "鉄道写真", type: "text", topic: "撮り鉄写真をどうぞ" },
  { id: "main-forum", serverId: "main", name: "フォーラム", type: "forum", topic: "テーマごとに語ろう" },
  { id: "main-voice", serverId: "main", name: "ボイス", type: "voice", topic: "擬似ボイス＋サウンドボード" },
];

function tsMillis(v) {
  if (!v) return 0;
  if (typeof v === "number") return v;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (v.seconds) return v.seconds * 1000;
  return 0;
}
function fmtTime(m) {
  const ms = tsMillis(m.createdAt) || m.clientCreatedAt || 0;
  if (!ms) return "";
  return new Date(ms).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
function authErrorJa(e) {
  const c = e?.code || "";
  const map = {
    "auth/invalid-email": "メールアドレスの形式が正しくありません。",
    "auth/missing-password": "パスワードを入力してください。",
    "auth/weak-password": "パスワードは6文字以上にしてください。",
    "auth/email-already-in-use": "このメールアドレスは既に登録されています。ログインに切り替えてください。",
    "auth/invalid-credential": "メールアドレスまたはパスワードが違います。",
    "auth/user-not-found": "このメールアドレスの登録が見つかりません。",
    "auth/wrong-password": "パスワードが違います。",
    "auth/popup-closed-by-user": "Googleログインの画面が閉じられました。もう一度お試しください。",
    "auth/popup-blocked": "ポップアップがブロックされました。ブラウザの設定で許可してください。",
    "auth/unauthorized-domain": "このドメインは承認されていません。Firebaseの承認済みドメインを確認してください。",
    "auth/network-request-failed": "通信に失敗しました。接続を確認してください。",
    "auth/too-many-requests": "試行回数が多すぎます。少し待ってからお試しください。",
    "auth/web-storage-unsupported": "このブラウザでは保存領域が使えません。SafariやChromeで直接開いてお試しください。",
    "auth/missing-initial-state": "ブラウザの保存領域にアクセスできませんでした。SafariやChromeで直接開くか、メアド登録をお試しください。",
  };
  if (/sessionStorage is inaccessible/i.test(e?.message || "")) {
    return "ブラウザの保存領域にアクセスできませんでした。SafariやChromeで直接開いてお試しください。";
  }
  return map[c] || `エラーが発生しました（${c || e?.message || "不明"}）。もう一度お試しください。`;
}
function Avatar({ name, photo, size = "w-9 h-9" }) {
  if (photo) return <img src={photo} alt="" className={`${size} rounded-full object-cover shrink-0`} />;
  return (
    <div className={`${size} rounded-full bg-emerald-700 flex items-center justify-center font-bold shrink-0`}>
      {(name || "?").slice(0, 1)}
    </div>
  );
}

// ---- テキスト装飾: **太字** / ||スポイラー|| ----
function Spoiler({ children }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      onClick={() => setOpen(true)}
      title={open ? "" : "クリックで表示"}
      className={open ? "bg-emerald-900 rounded px-1" : "bg-emerald-950 text-transparent rounded px-1 cursor-pointer select-none"}
    >{children}</span>
  );
}
function renderInline(text, keyPrefix) {
  const parts = [];
  const re = /(\*\*[^*]+\*\*|\|\|[^|]+\|\|)/g;
  let last = 0, m, i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("**")) parts.push(<strong key={`${keyPrefix}-${i++}`}>{tok.slice(2, -2)}</strong>);
    else parts.push(<Spoiler key={`${keyPrefix}-${i++}`}>{tok.slice(2, -2)}</Spoiler>);
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
function FormattedText({ text }) {
  if (!text) return null;
  const blocks = String(text).split(/```/);
  return (
    <div className="whitespace-pre-wrap break-words leading-relaxed">
      {blocks.map((block, bi) => {
        if (bi % 2 === 1) {
          return <pre key={bi} className="bg-black/50 border border-emerald-900 rounded-lg p-3 my-1 overflow-x-auto text-sm">{block.replace(/^\n/, "")}</pre>;
        }
        return block.split("\n").map((line, li) => {
          if (line.startsWith("> ")) {
            return <div key={`${bi}-${li}`} className="border-l-4 border-emerald-600 pl-3 text-emerald-200/80 my-0.5">{renderInline(line.slice(2), `${bi}-${li}`)}</div>;
          }
          return <div key={`${bi}-${li}`}>{line ? renderInline(line, `${bi}-${li}`) : "\u00a0"}</div>;
        });
      })}
    </div>
  );
}

// ---- 画像を縮小・圧縮して data URL にする ----
function compressImage(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) { reject(new Error("画像ファイルを選んでください。")); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const max = 1200;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      let data = canvas.toDataURL("image/jpeg", 0.78);
      if (data.length > 700000) data = canvas.toDataURL("image/jpeg", 0.55);
      if (data.length > 850000) { reject(new Error("画像が大きすぎます。もっと小さい画像を選んでください。")); return; }
      resolve(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("画像を読み込めませんでした。")); };
    img.src = url;
  });
}

// ---- 鉄道サウンドボード（Web Audio API 合成） ----
let audioCtx = null;
function ac() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}
function tone(freq, start, dur, type = "sine", gain = 0.15) {
  const ctx = ac();
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(gain, start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(start); o.stop(start + dur + 0.05);
}
const SOUNDS = [
  { id: "melody", label: "発車メロディ風", play() {
      const t = ac().currentTime + 0.05;
      [659.25, 783.99, 880, 783.99, 659.25, 587.33, 659.25].forEach((f, i) => tone(f, t + i * 0.28, 0.32, "triangle", 0.18));
  } },
  { id: "typhon", label: "タイフォン", play() {
      const t = ac().currentTime + 0.05;
      tone(370, t, 0.9, "sawtooth", 0.06); tone(466.16, t, 0.9, "sawtooth", 0.06);
  } },
  { id: "joint", label: "ジョイント音", play() {
      const ctx = ac(); const t = ctx.currentTime + 0.05;
      [0, 0.16, 0.85, 1.01].forEach((off) => {
        const len = ctx.sampleRate * 0.06;
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
        const src = ctx.createBufferSource(); src.buffer = buf;
        const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 900;
        const g = ctx.createGain(); g.gain.value = 0.5;
        src.connect(f).connect(g).connect(ctx.destination); src.start(t + off);
      });
  } },
  { id: "chime", label: "車内チャイム", play() {
      const t = ac().currentTime + 0.05;
      tone(880, t, 0.5, "sine", 0.16); tone(659.25, t + 0.35, 0.7, "sine", 0.16);
  } },
  { id: "crossing", label: "踏切警報音", play() {
      const t = ac().currentTime + 0.05;
      for (let i = 0; i < 6; i++) tone(i % 2 ? 784 : 1046.5, t + i * 0.32, 0.26, "square", 0.045);
  } },
];

function LoginScreen() {
  const [mode, setMode] = useState("login"); // login | register
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(fn) {
    setError(""); setBusy(true);
    try { await fn(); } catch (e) { setError(authErrorJa(e)); } finally { setBusy(false); }
  }
  async function submit(e) {
    e.preventDefault();
    if (mode === "register") {
      if (!name.trim()) { setError("表示名を入力してください。"); return; }
      await run(async () => {
        const cred = await registerWithEmail(email.trim(), password);
        await updateProfile(cred.user, { displayName: name.trim() });
        await setDoc(doc(db, "users", cred.user.uid), {
          displayName: name.trim(), photoURL: "", role: "member",
          lastSeen: serverTimestamp(), createdAt: serverTimestamp(),
        }, { merge: true });
      });
    } else {
      await run(() => loginWithEmail(email.trim(), password));
    }
  }
  const inputCls = "w-full rounded-lg bg-emerald-950 border border-emerald-800 px-3 py-2.5 outline-none focus:border-emerald-400 placeholder:text-emerald-200/40";
  return (
    <div className="min-h-full flex items-center justify-center p-4 bg-gradient-to-br from-emerald-950 via-[#04100c] to-teal-950">
      <div className="w-full max-w-sm bg-[#07231a] border border-emerald-800 rounded-2xl p-6 shadow-2xl">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-11 h-11 rounded-xl bg-emerald-600 flex items-center justify-center"><TrainFront className="w-6 h-6" /></div>
          <div>
            <h1 className="text-2xl font-bold leading-none">RailCord</h1>
            <p className="text-emerald-200/70 text-sm mt-1">鉄道ファンのコミュニティ</p>
          </div>
        </div>
        <button disabled={busy} onClick={() => run(loginWithGoogle)}
          className="mt-5 w-full bg-white text-gray-800 font-semibold rounded-lg py-2.5 hover:bg-emerald-50 disabled:opacity-50">
          Googleでログイン
        </button>
        <div className="flex items-center gap-3 my-4 text-emerald-200/50 text-xs">
          <div className="flex-1 h-px bg-emerald-800" />またはメールアドレス<div className="flex-1 h-px bg-emerald-800" />
        </div>
        <form onSubmit={submit} className="space-y-3">
          {mode === "register" && (
            <input className={inputCls} placeholder="表示名（例: おかか）" value={name} onChange={(e) => setName(e.target.value)} />
          )}
          <input className={inputCls} type="email" placeholder="メールアドレス" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input className={inputCls} type="password" placeholder="パスワード（6文字以上）" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {error && <p className="text-red-300 bg-red-950/60 border border-red-800 rounded-lg px-3 py-2 text-sm">{error}</p>}
          <button disabled={busy} className="w-full bg-emerald-600 hover:bg-emerald-500 font-semibold rounded-lg py-2.5 disabled:opacity-50">
            {busy ? "処理中…" : mode === "register" ? "登録する" : "ログイン"}
          </button>
        </form>
        <button className="mt-4 text-sm text-emerald-300 hover:underline"
          onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
          {mode === "login" ? "アカウントがない人はこちら（新規登録）" : "既にアカウントがある人はこちら（ログイン）"}
        </button>
      </div>
    </div>
  );
}

function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="w-full max-w-md bg-[#07231a] border border-emerald-800 rounded-2xl p-5 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-lg">{title}</h2>
          <button onClick={onClose} aria-label="閉じる" className="text-emerald-200/70 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
const inputCls = "w-full rounded-lg bg-emerald-950 border border-emerald-800 px-3 py-2.5 outline-none focus:border-emerald-400 placeholder:text-emerald-200/40";
const btnCls = "bg-emerald-600 hover:bg-emerald-500 font-semibold rounded-lg px-4 py-2 disabled:opacity-50";

function PollView({ message, user, onVote }) {
  const poll = message.poll;
  if (!poll) return null;
  const total = poll.options.reduce((s, o) => s + (o.votes?.length || 0), 0);
  return (
    <div className="mt-2 bg-emerald-950/70 border border-emerald-800 rounded-xl p-3 max-w-md">
      <p className="font-bold flex items-center gap-2"><BarChart3 className="w-4 h-4" />{poll.question}</p>
      <div className="mt-2 space-y-2">
        {poll.options.map((o, i) => {
          const n = o.votes?.length || 0;
          const pct = total ? Math.round((n / total) * 100) : 0;
          const mine = o.votes?.includes(user.uid);
          return (
            <button key={i} onClick={() => onVote(message, i)}
              className={`relative w-full text-left rounded-lg border px-3 py-2 overflow-hidden ${mine ? "border-emerald-300" : "border-emerald-800 hover:border-emerald-500"}`}>
              <span className="absolute inset-y-0 left-0 bg-emerald-700/40" style={{ width: `${pct}%` }} />
              <span className="relative flex justify-between gap-2">
                <span>{mine ? "✓ " : ""}{o.text}</span><span className="text-emerald-200/80 text-sm">{n}票・{pct}%</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-emerald-200/60 mt-2">合計 {total}票（1人1票・変更可）</p>
    </div>
  );
}

function MessageItem({ message, user, usersById, onTogglePin, onReact, onVote }) {
  const author = usersById[message.authorId];
  const name = author?.displayName || message.authorName || "不明なユーザー";
  const photo = author?.photoURL || message.authorPhoto || "";
  const isAnnounce = message.type === "announce";
  return (
    <div className={`group flex gap-3 px-4 py-2 hover:bg-white/[0.03] ${isAnnounce ? "bg-amber-400/10 border-l-4 border-amber-400" : ""}`}>
      <Avatar name={name} photo={photo} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="font-semibold">{name}</span>
          {author?.role === "official" && (
            <span className="text-[11px] bg-amber-400 text-amber-950 font-bold rounded px-1.5 py-0.5">公式</span>
          )}
          {isAnnounce && <span className="text-amber-300 text-xs font-bold flex items-center gap-1"><Megaphone className="w-3.5 h-3.5" />公式告知</span>}
          <span className="text-xs text-emerald-200/50">{fmtTime(message)}</span>
          {message.pinned && <span className="text-xs text-emerald-300 flex items-center gap-0.5"><Pin className="w-3 h-3" />ピン留め</span>}
        </div>
        <FormattedText text={message.text} />
        {message.imageDataUrl && (
          <img src={message.imageDataUrl} alt="添付画像" className="mt-2 max-w-sm w-full rounded-xl border border-emerald-900" />
        )}
        <PollView message={message} user={user} onVote={onVote} />
        <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
          {REACTIONS.map((emoji) => {
            const list = message.reactions?.[emoji] || [];
            if (!list.length) return null;
            return (
              <button key={emoji} onClick={() => onReact(message, emoji)}
                className={`text-sm rounded-full px-2 py-0.5 border ${list.includes(user.uid) ? "bg-emerald-700 border-emerald-300" : "bg-emerald-950 border-emerald-800 hover:border-emerald-500"}`}>
                {emoji} {list.length}
              </button>
            );
          })}
          <span className="hidden group-hover:inline-flex items-center gap-1">
            {REACTIONS.map((emoji) => (
              <button key={emoji} title={`${emoji}でリアクション`} onClick={() => onReact(message, emoji)}
                className="text-sm rounded-full w-7 h-7 bg-emerald-950 border border-emerald-800 hover:border-emerald-400">{emoji}</button>
            ))}
            <button title={message.pinned ? "ピン留めを外す" : "ピン留めする"} onClick={() => onTogglePin(message)}
              className="rounded-full w-7 h-7 bg-emerald-950 border border-emerald-800 hover:border-emerald-400 flex items-center justify-center">
              <Pin className="w-3.5 h-3.5" />
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

function ForumView({ channel, user, profile, setError }) {
  const [topics, setTopics] = useState([]);
  const [tag, setTag] = useState("すべて");
  const [selected, setSelected] = useState(null);
  const [comments, setComments] = useState([]);
  const [form, setForm] = useState({ title: "", body: "", tags: "" });
  const [commentText, setCommentText] = useState("");
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    const q = query(collection(db, "forumTopics"), where("channelId", "==", channel.id));
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (b.clientCreatedAt || 0) - (a.clientCreatedAt || 0));
      setTopics(list);
    }, (e) => setError(`フォーラムの読み込みに失敗しました: ${e.message}`));
  }, [channel.id, setError]);

  useEffect(() => {
    if (!selected) { setComments([]); return; }
    const q = query(collection(db, "forumComments"), where("topicId", "==", selected.id));
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (a.clientCreatedAt || 0) - (b.clientCreatedAt || 0));
      setComments(list);
    }, (e) => setError(`コメントの読み込みに失敗しました: ${e.message}`));
  }, [selected, setError]);

  const tags = useMemo(() => ["すべて", ...new Set(topics.flatMap((t) => t.tags || []))], [topics]);
  const shown = tag === "すべて" ? topics : topics.filter((t) => (t.tags || []).includes(tag));

  async function createTopic(e) {
    e.preventDefault();
    if (!form.title.trim() || !form.body.trim()) { setError("タイトルと本文を入力してください。"); return; }
    try {
      await addDoc(collection(db, "forumTopics"), {
        channelId: channel.id, title: form.title.trim(), body: form.body.trim(),
        tags: form.tags.split(/[,、\s]+/).map((s) => s.trim()).filter(Boolean),
        authorId: user.uid, authorName: profile?.displayName || user.displayName || "名無し",
        authorPhoto: profile?.photoURL || user.photoURL || "",
        createdAt: serverTimestamp(), clientCreatedAt: Date.now(),
      });
      setForm({ title: "", body: "", tags: "" }); setShowForm(false);
    } catch (err) { setError(`トピック作成に失敗しました: ${err.message}`); }
  }
  async function addComment(e) {
    e.preventDefault();
    if (!commentText.trim() || !selected) return;
    try {
      await addDoc(collection(db, "forumComments"), {
        topicId: selected.id, channelId: channel.id, text: commentText.trim(),
        authorId: user.uid, authorName: profile?.displayName || user.displayName || "名無し",
        authorPhoto: profile?.photoURL || user.photoURL || "",
        createdAt: serverTimestamp(), clientCreatedAt: Date.now(),
      });
      setCommentText("");
    } catch (err) { setError(`コメント投稿に失敗しました: ${err.message}`); }
  }

  if (selected) {
    const topic = topics.find((t) => t.id === selected.id) || selected;
    return (
      <div className="flex-1 overflow-y-auto p-4">
        <button className="text-emerald-300 hover:underline text-sm" onClick={() => setSelected(null)}>← トピック一覧に戻る</button>
        <h2 className="text-xl font-bold mt-3">{topic.title}</h2>
        <p className="text-sm text-emerald-200/60 mt-1">{topic.authorName}・{fmtTime(topic)}</p>
        <div className="flex gap-1.5 mt-2 flex-wrap">
          {(topic.tags || []).map((t) => <span key={t} className="text-xs bg-emerald-800 rounded-full px-2 py-0.5">#{t}</span>)}
        </div>
        <div className="mt-3 bg-emerald-950/60 border border-emerald-900 rounded-xl p-4"><FormattedText text={topic.body} /></div>
        <h3 className="font-bold mt-6 mb-2">コメント（{comments.length}）</h3>
        <div className="space-y-3">
          {comments.map((c) => (
            <div key={c.id} className="flex gap-3">
              <Avatar name={c.authorName} photo={c.authorPhoto} size="w-8 h-8" />
              <div className="min-w-0">
                <p className="text-sm"><span className="font-semibold">{c.authorName}</span> <span className="text-emerald-200/50 text-xs">{fmtTime(c)}</span></p>
                <FormattedText text={c.text} />
              </div>
            </div>
          ))}
          {!comments.length && <p className="text-emerald-200/60 text-sm">まだコメントはありません。最初の返信をどうぞ。</p>}
        </div>
        <form onSubmit={addComment} className="flex gap-2 mt-4">
          <input className={inputCls} placeholder="コメントを書く" value={commentText} onChange={(e) => setCommentText(e.target.value)} />
          <button className={`${btnCls} shrink-0 flex items-center gap-1`}><Send className="w-4 h-4" />返信</button>
        </form>
      </div>
    );
  }
  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex gap-1.5 flex-wrap">
          {tags.map((t) => (
            <button key={t} onClick={() => setTag(t)}
              className={`text-sm rounded-full px-3 py-1 border ${tag === t ? "bg-emerald-600 border-emerald-300" : "border-emerald-800 hover:border-emerald-500"}`}>{t}</button>
          ))}
        </div>
        <button className={`${btnCls} flex items-center gap-1`} onClick={() => setShowForm(true)}><Plus className="w-4 h-4" />新規トピック</button>
      </div>
      <div className="grid gap-3 mt-4 sm:grid-cols-2">
        {shown.map((t) => (
          <button key={t.id} onClick={() => setSelected(t)} className="text-left bg-emerald-950/60 border border-emerald-900 hover:border-emerald-500 rounded-xl p-4">
            <p className="font-bold">{t.title}</p>
            <p className="text-sm text-emerald-200/70 line-clamp-2 mt-1">{t.body}</p>
            <p className="text-xs text-emerald-200/50 mt-2">{t.authorName}・{fmtTime(t)}</p>
            <div className="flex gap-1.5 mt-2 flex-wrap">
              {(t.tags || []).map((x) => <span key={x} className="text-xs bg-emerald-800 rounded-full px-2 py-0.5">#{x}</span>)}
            </div>
          </button>
        ))}
      </div>
      {!shown.length && <p className="text-emerald-200/60 mt-6">トピックはまだありません。「新規トピック」から作ってみましょう。</p>}
      {showForm && (
        <Modal title="新規トピック" onClose={() => setShowForm(false)}>
          <form onSubmit={createTopic} className="space-y-3">
            <input className={inputCls} placeholder="タイトル" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <textarea className={inputCls} rows={5} placeholder="本文" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
            <input className={inputCls} placeholder="タグ（カンマ区切り。例: 車両, 撮影地）" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} />
            <button className={`${btnCls} w-full`}>作成する</button>
          </form>
        </Modal>
      )}
    </div>
  );
}

function VoiceView({ channel, user, profile, presence, setError }) {
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [streamKind, setStreamKind] = useState("");
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const here = presence.filter((p) => p.channelId === channel.id
    && Date.now() - (p.clientLastSeen || p.clientJoinedAt || 0) < 3 * 60 * 1000);
  const joined = here.some((p) => p.uid === user.uid);
  const myDocId = `${channel.id}_${user.uid}`;

  // プレビュー用 video 要素が差し替わっても stream を付け直す
  useEffect(() => {
    if (streamKind && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [streamKind]);
  // 入室中は生存確認を更新する（タブを閉じた人の表示が残らないように）
  useEffect(() => {
    if (!joined) return;
    const timer = setInterval(() => {
      updateDoc(doc(db, "voicePresence", myDocId), { clientLastSeen: Date.now() }).catch(() => {});
    }, 60000);
    return () => clearInterval(timer);
  }, [joined, myDocId]);

  function stopStream() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null; setStreamKind("");
    if (videoRef.current) videoRef.current.srcObject = null;
  }
  useEffect(() => () => { streamRef.current?.getTracks().forEach((t) => t.stop()); }, []);

  async function join() {
    try {
      await setDoc(doc(db, "voicePresence", myDocId), {
        channelId: channel.id, uid: user.uid,
        displayName: profile?.displayName || user.displayName || "名無し",
        photoURL: profile?.photoURL || user.photoURL || "",
        muted, deafened, joinedAt: serverTimestamp(), clientJoinedAt: Date.now(), clientLastSeen: Date.now(),
      });
    } catch (e) { setError(`ボイス入室に失敗しました: ${e.message}`); }
  }
  async function leave() {
    stopStream();
    try { await deleteDoc(doc(db, "voicePresence", myDocId)); }
    catch (e) { setError(`ボイス退室に失敗しました: ${e.message}`); }
  }
  async function toggle(kind) {
    const nextMuted = kind === "mute" ? !muted : muted;
    const nextDeaf = kind === "deaf" ? !deafened : deafened;
    setMuted(nextMuted); setDeafened(nextDeaf);
    if (joined) {
      try { await updateDoc(doc(db, "voicePresence", myDocId), { muted: nextMuted, deafened: nextDeaf }); }
      catch (e) { setError(`状態の更新に失敗しました: ${e.message}`); }
    }
  }
  async function startPreview(kind) {
    try {
      stopStream();
      const stream = kind === "camera"
        ? await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        : await navigator.mediaDevices.getDisplayMedia({ video: true });
      streamRef.current = stream; setStreamKind(kind);
      if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play().catch(() => {}); }
      stream.getVideoTracks()[0]?.addEventListener("ended", stopStream);
    } catch (e) {
      setError(kind === "camera" ? "カメラを使えませんでした。ブラウザの許可を確認してください。" : "画面共有を開始できませんでした。");
    }
  }

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <p className="text-sm text-emerald-200/70">
        擬似ボイスチャンネルです。入室すると他の人から「入っている」ことが見えます。
        カメラ／画面共有は自分の画面のプレビューだけで、他の人には送信されません（WebRTC未実装）。
      </p>
      <div className="grid gap-3 mt-4 sm:grid-cols-2 lg:grid-cols-3">
        {here.map((p) => (
          <div key={p.id} className="bg-emerald-950/60 border border-emerald-900 rounded-xl p-4 flex items-center gap-3">
            <Avatar name={p.displayName} photo={p.photoURL} size="w-12 h-12" />
            <div className="min-w-0">
              <p className="font-semibold truncate">{p.displayName}{p.uid === user.uid ? "（あなた）" : ""}</p>
              <p className="text-xs text-emerald-200/60 flex items-center gap-2 mt-0.5">
                {p.muted ? <span className="flex items-center gap-1"><MicOff className="w-3.5 h-3.5" />ミュート中</span> : <span className="flex items-center gap-1"><Mic className="w-3.5 h-3.5" />マイクON</span>}
                {p.deafened && <span className="flex items-center gap-1"><Headphones className="w-3.5 h-3.5" />スピーカーミュート</span>}
              </p>
            </div>
          </div>
        ))}
      </div>
      {!here.length && <p className="text-emerald-200/60 mt-4">まだ誰も入っていません。</p>}
      {streamKind && (
        <div className="mt-4 max-w-lg">
          <video ref={videoRef} muted playsInline className="w-full rounded-xl border border-emerald-800 bg-black" />
          <p className="text-xs text-emerald-200/60 mt-1">{streamKind === "camera" ? "カメラ" : "画面共有"}プレビュー（自分だけに表示）</p>
        </div>
      )}
      {!streamKind && <video ref={videoRef} muted playsInline className="hidden" />}
      <div className="flex flex-wrap gap-2 mt-5">
        {!joined
          ? <button className={btnCls} onClick={join}>ボイスに入る</button>
          : <button className="bg-red-700 hover:bg-red-600 font-semibold rounded-lg px-4 py-2" onClick={leave}>退室する</button>}
        <button className="bg-emerald-900 hover:bg-emerald-800 rounded-lg px-3 py-2 flex items-center gap-1.5" onClick={() => toggle("mute")}>
          {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}{muted ? "ミュート解除" : "ミュート"}
        </button>
        <button className="bg-emerald-900 hover:bg-emerald-800 rounded-lg px-3 py-2 flex items-center gap-1.5" onClick={() => toggle("deaf")}>
          <Headphones className="w-4 h-4" />{deafened ? "スピーカーON" : "スピーカーミュート"}
        </button>
        <button className="bg-emerald-900 hover:bg-emerald-800 rounded-lg px-3 py-2 flex items-center gap-1.5" onClick={() => startPreview("camera")}>
          <Video className="w-4 h-4" />カメラプレビュー
        </button>
        <button className="bg-emerald-900 hover:bg-emerald-800 rounded-lg px-3 py-2 flex items-center gap-1.5" onClick={() => startPreview("screen")}>
          <MonitorUp className="w-4 h-4" />画面共有プレビュー
        </button>
        {streamKind && <button className="bg-emerald-900 hover:bg-emerald-800 rounded-lg px-3 py-2" onClick={stopStream}>プレビュー停止</button>}
      </div>
      <h3 className="font-bold mt-8 mb-2 flex items-center gap-2"><Bell className="w-4 h-4" />鉄道サウンドボード</h3>
      <div className="flex flex-wrap gap-2">
        {SOUNDS.map((s) => (
          <button key={s.id} onClick={() => { try { s.play(); } catch { setError("音を再生できませんでした。"); } }}
            className="bg-teal-800 hover:bg-teal-700 rounded-full px-4 py-2 text-sm font-semibold">{s.label}</button>
        ))}
      </div>
      <p className="text-xs text-emerald-200/50 mt-2">音は自分の端末でのみ再生されます。</p>
    </div>
  );
}

export default function VerdantCord() {
  const [user, setUser] = useState(undefined); // undefined=確認中
  const [profile, setProfile] = useState(null);
  const [users, setUsers] = useState([]);
  const [servers, setServers] = useState([]);
  const [channels, setChannels] = useState([]);
  const [messages, setMessages] = useState([]);
  const [presence, setPresence] = useState([]);
  const [serverId, setServerId] = useState("main");
  const [channelId, setChannelId] = useState("main-general");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showChannels, setShowChannels] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [search, setSearch] = useState("");
  const [showPins, setShowPins] = useState(false);
  const [draft, setDraft] = useState("");
  const [pendingImage, setPendingImage] = useState("");
  const [modal, setModal] = useState(""); // server | channel | poll | name
  const [serverForm, setServerForm] = useState({ name: "", icon: "🚃" });
  const [channelForm, setChannelForm] = useState({ name: "", type: "text" });
  const [pollForm, setPollForm] = useState({ question: "", options: ["", ""] });
  const [nameForm, setNameForm] = useState("");
  const fileRef = useRef(null);
  const bottomRef = useRef(null);

  useEffect(() => watchAuth((u) => setUser(u || null)), []);

  // プロフィール作成・購読・lastSeen更新
  useEffect(() => {
    if (!user) { setProfile(null); return; }
    let unsub = () => {};
    (async () => {
      try {
        const ref = doc(db, "users", user.uid);
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          await setDoc(ref, {
            displayName: user.displayName || (user.email ? user.email.split("@")[0] : "名無し"),
            photoURL: user.photoURL || "", role: "member",
            lastSeen: serverTimestamp(), createdAt: serverTimestamp(),
          });
        } else {
          await updateDoc(ref, { lastSeen: serverTimestamp() }).catch(() => {});
        }
        unsub = onSnapshot(ref, (s) => setProfile(s.exists() ? { id: s.id, ...s.data() } : null),
          (e) => setError(`プロフィールの読み込みに失敗しました: ${e.message}`));
      } catch (e) { setError(`プロフィールの準備に失敗しました: ${e.message}`); }
    })();
    const timer = setInterval(() => {
      updateDoc(doc(db, "users", user.uid), { lastSeen: serverTimestamp() }).catch(() => {});
    }, 60000);
    return () => { unsub(); clearInterval(timer); };
  }, [user]);

  // 初期サーバー／チャンネル（固定ID・無ければ作る）
  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const sRef = doc(db, "servers", DEFAULT_SERVER.id);
        if (!(await getDoc(sRef)).exists()) {
          await setDoc(sRef, { name: DEFAULT_SERVER.name, icon: DEFAULT_SERVER.icon, ownerId: user.uid, createdAt: serverTimestamp(), clientCreatedAt: Date.now() });
        }
        for (const ch of DEFAULT_CHANNELS) {
          const cRef = doc(db, "channels", ch.id);
          if (!(await getDoc(cRef)).exists()) {
            await setDoc(cRef, { serverId: ch.serverId, name: ch.name, type: ch.type, topic: ch.topic, createdAt: serverTimestamp(), clientCreatedAt: Date.now() });
          }
        }
      } catch (e) { setError(`初期データの準備に失敗しました: ${e.message}`); }
    })();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const unsubs = [
      onSnapshot(collection(db, "users"), (s) => setUsers(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
        (e) => setError(`メンバー一覧の読み込みに失敗しました: ${e.message}`)),
      onSnapshot(collection(db, "servers"), (s) => {
        const list = s.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (a.clientCreatedAt || 0) - (b.clientCreatedAt || 0));
        setServers(list);
      }, (e) => setError(`サーバー一覧の読み込みに失敗しました: ${e.message}`)),
      onSnapshot(collection(db, "voicePresence"), (s) => setPresence(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
        (e) => setError(`ボイス状態の読み込みに失敗しました: ${e.message}`)),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

  useEffect(() => {
    if (!user || !serverId) return;
    const q = query(collection(db, "channels"), where("serverId", "==", serverId));
    return onSnapshot(q, (s) => {
      const list = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      const order = { text: 0, forum: 1, voice: 2 };
      list.sort((a, b) => (order[a.type] - order[b.type]) || ((a.clientCreatedAt || 0) - (b.clientCreatedAt || 0)));
      setChannels(list);
    }, (e) => setError(`チャンネル一覧の読み込みに失敗しました: ${e.message}`));
  }, [user, serverId]);

  const channel = channels.find((c) => c.id === channelId) || channels[0] || null;
  useEffect(() => {
    if (channels.length && !channels.some((c) => c.id === channelId)) setChannelId(channels[0].id);
  }, [channels, channelId]);

  useEffect(() => {
    if (!user || !channel || channel.type !== "text") { setMessages([]); return; }
    const q = query(collection(db, "messages"), where("channelId", "==", channel.id));
    return onSnapshot(q, (s) => {
      const list = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (a.clientCreatedAt || 0) - (b.clientCreatedAt || 0));
      setMessages(list.slice(-300));
    }, (e) => setError(`メッセージの読み込みに失敗しました: ${e.message}`));
  }, [user, channel?.id, channel?.type]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages.length, channel?.id]);

  const usersById = useMemo(() => Object.fromEntries(users.map((u) => [u.id, u])), [users]);
  const shownMessages = useMemo(() => {
    const kw = search.trim().toLowerCase();
    const base = showPins ? messages.filter((m) => m.pinned) : messages;
    if (!kw) return base;
    return base.filter((m) => (m.text || "").toLowerCase().includes(kw) || (m.poll?.question || "").toLowerCase().includes(kw));
  }, [messages, search, showPins]);

  if (user === undefined) {
    return <div className="h-full flex items-center justify-center text-emerald-200">読み込み中…</div>;
  }
  if (!user) return <LoginScreen />;

  const myName = profile?.displayName || user.displayName || "名無し";
  const isOfficial = profile?.role === "official";

  async function sendMessage(e) {
    e.preventDefault();
    let text = draft.trim();
    if (!text && !pendingImage) return;
    let type = "text";
    if (text.startsWith("/announce")) {
      if (!isOfficial) { setError("公式告知（/announce）は公式アカウントだけが使えます。"); return; }
      text = text.replace(/^\/announce\s*/, "");
      if (!text) { setError("/announce のあとに告知文を書いてください。"); return; }
      type = "announce";
    }
    try {
      await addDoc(collection(db, "messages"), {
        channelId: channel.id, serverId, type, text,
        imageDataUrl: pendingImage || "",
        authorId: user.uid, authorName: myName, authorPhoto: profile?.photoURL || user.photoURL || "",
        reactions: {}, pinned: false, poll: null,
        createdAt: serverTimestamp(), clientCreatedAt: Date.now(),
      });
      setDraft(""); setPendingImage("");
    } catch (err) { setError(`送信に失敗しました: ${err.message}`); }
  }
  async function attachFile(file) {
    try { setPendingImage(await compressImage(file)); }
    catch (err) { setError(err.message); }
  }
  async function createPoll(e) {
    e.preventDefault();
    const options = pollForm.options.map((o) => o.trim()).filter(Boolean);
    if (!pollForm.question.trim() || options.length < 2) { setError("投票の質問と、選択肢を2つ以上入力してください。"); return; }
    try {
      await addDoc(collection(db, "messages"), {
        channelId: channel.id, serverId, type: "poll", text: "", imageDataUrl: "",
        authorId: user.uid, authorName: myName, authorPhoto: profile?.photoURL || user.photoURL || "",
        reactions: {}, pinned: false,
        poll: { question: pollForm.question.trim(), options: options.map((t) => ({ text: t, votes: [] })) },
        createdAt: serverTimestamp(), clientCreatedAt: Date.now(),
      });
      setPollForm({ question: "", options: ["", ""] }); setModal("");
    } catch (err) { setError(`投票の作成に失敗しました: ${err.message}`); }
  }
  async function vote(message, idx) {
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, "messages", message.id);
        const snap = await tx.get(ref);
        if (!snap.exists() || !snap.data().poll) return;
        const poll = snap.data().poll;
        poll.options = poll.options.map((o, i) => ({
          ...o,
          votes: i === idx
            ? (o.votes?.includes(user.uid) ? o.votes : [...(o.votes || []), user.uid])
            : (o.votes || []).filter((v) => v !== user.uid),
        }));
        tx.update(ref, { poll });
      });
    } catch (err) { setError(`投票に失敗しました: ${err.message}`); }
  }
  async function react(message, emoji) {
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, "messages", message.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const reactions = { ...(snap.data().reactions || {}) };
        const list = reactions[emoji] || [];
        reactions[emoji] = list.includes(user.uid) ? list.filter((v) => v !== user.uid) : [...list, user.uid];
        tx.update(ref, { reactions });
      });
    } catch (err) { setError(`リアクションに失敗しました: ${err.message}`); }
  }
  async function togglePin(message) {
    try { await updateDoc(doc(db, "messages", message.id), { pinned: !message.pinned }); }
    catch (err) { setError(`ピン留めの切替に失敗しました: ${err.message}`); }
  }
  async function createServer(e) {
    e.preventDefault();
    if (!serverForm.name.trim()) { setError("サーバー名を入力してください。"); return; }
    try {
      const ref = await addDoc(collection(db, "servers"), {
        name: serverForm.name.trim(), icon: serverForm.icon.trim() || "🚃",
        ownerId: user.uid, createdAt: serverTimestamp(), clientCreatedAt: Date.now(),
      });
      const chRef = await addDoc(collection(db, "channels"), {
        serverId: ref.id, name: "雑談", type: "text", topic: "",
        createdAt: serverTimestamp(), clientCreatedAt: Date.now(),
      });
      setServerId(ref.id); setChannelId(chRef.id);
      setServerForm({ name: "", icon: "🚃" }); setModal("");
    } catch (err) { setError(`サーバー作成に失敗しました: ${err.message}`); }
  }
  async function createChannel(e) {
    e.preventDefault();
    if (!channelForm.name.trim()) { setError("チャンネル名を入力してください。"); return; }
    try {
      const ref = await addDoc(collection(db, "channels"), {
        serverId, name: channelForm.name.trim(), type: channelForm.type, topic: "",
        createdAt: serverTimestamp(), clientCreatedAt: Date.now(),
      });
      setChannelId(ref.id); setChannelForm({ name: "", type: "text" }); setModal("");
    } catch (err) { setError(`チャンネル作成に失敗しました: ${err.message}`); }
  }
  async function changeName(e) {
    e.preventDefault();
    if (!nameForm.trim()) { setError("表示名を入力してください。"); return; }
    try {
      await updateDoc(doc(db, "users", user.uid), { displayName: nameForm.trim() });
      await updateProfile(auth.currentUser, { displayName: nameForm.trim() }).catch(() => {});
      setModal(""); setNotice("表示名を変更しました。");
    } catch (err) { setError(`表示名の変更に失敗しました: ${err.message}`); }
  }
  async function doLogout() {
    try {
      await Promise.all(presence.filter((p) => p.uid === user.uid)
        .map((p) => deleteDoc(doc(db, "voicePresence", p.id)).catch(() => {})));
      await logout();
    } catch (err) { setError(`ログアウトに失敗しました: ${err.message}`); }
  }

  const channelIcon = (t) => t === "voice" ? <Volume2 className="w-4 h-4 shrink-0" />
    : t === "forum" ? <MessageSquare className="w-4 h-4 shrink-0" /> : <Hash className="w-4 h-4 shrink-0" />;
  const now = Date.now();
  const sortedUsers = [...users].sort((a, b) => (tsMillis(b.lastSeen) - tsMillis(a.lastSeen)));

  return (
    <div className="h-full flex bg-[#04100c] text-emerald-50 overflow-hidden">
      {/* サーバーレール */}
      <nav className="w-16 shrink-0 bg-[#02100b] border-r border-emerald-950 flex flex-col items-center py-3 gap-2 overflow-y-auto">
        <div className="w-11 h-11 rounded-2xl bg-emerald-600 flex items-center justify-center mb-1" title="RailCord">
          <TrainFront className="w-6 h-6" />
        </div>
        {servers.map((s) => (
          <button key={s.id} title={s.name}
            onClick={() => { setServerId(s.id); setShowChannels(true); }}
            className={`w-11 h-11 rounded-full text-lg flex items-center justify-center border-2 ${s.id === serverId ? "border-emerald-300 bg-emerald-800 rounded-2xl" : "border-transparent bg-emerald-950 hover:rounded-2xl"}`}>
            {s.icon || "🚃"}
          </button>
        ))}
        <button title="サーバーを追加" onClick={() => setModal("server")}
          className="w-11 h-11 rounded-full bg-emerald-950 hover:bg-emerald-700 flex items-center justify-center">
          <Plus className="w-5 h-5" />
        </button>
      </nav>

      {/* チャンネル一覧 */}
      <aside className={`${showChannels ? "fixed inset-y-0 left-16 z-40 flex" : "hidden"} lg:static lg:flex w-60 shrink-0 flex-col bg-[#062018] border-r border-emerald-950`}>
        <div className="px-4 py-3.5 border-b border-emerald-950 flex items-center justify-between">
          <h1 className="font-bold truncate">{servers.find((s) => s.id === serverId)?.name || "RailCord"}</h1>
          <button className="lg:hidden" aria-label="閉じる" onClick={() => setShowChannels(false)}><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {["text", "forum", "voice"].map((type) => (
            <div key={type}>
              <p className="px-2 pt-3 pb-1 text-[11px] font-bold tracking-wider text-emerald-200/50">
                {type === "text" ? "テキストチャンネル" : type === "forum" ? "フォーラム" : "ボイスチャンネル"}
              </p>
              {channels.filter((c) => c.type === type).map((c) => (
                <div key={c.id}>
                  <button onClick={() => { setChannelId(c.id); setShowChannels(false); setShowPins(false); }}
                    className={`w-full flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left ${channel?.id === c.id ? "bg-emerald-800 text-white" : "text-emerald-100/80 hover:bg-emerald-900/60"}`}>
                    {channelIcon(c.type)}<span className="truncate">{c.name}</span>
                  </button>
                  {c.type === "voice" && presence.filter((p) => p.channelId === c.id
                    && Date.now() - (p.clientLastSeen || p.clientJoinedAt || 0) < 3 * 60 * 1000).map((p) => (
                    <p key={p.id} className="pl-8 py-0.5 text-sm text-emerald-200/70 flex items-center gap-1.5 truncate">
                      <Avatar name={p.displayName} photo={p.photoURL} size="w-5 h-5" />{p.displayName}
                      {p.muted && <MicOff className="w-3.5 h-3.5" />}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          ))}
          {!channels.length && <p className="px-2 py-4 text-sm text-emerald-200/60">チャンネルを読み込み中…</p>}
          <button onClick={() => setModal("channel")}
            className="w-full flex items-center gap-1.5 rounded-lg px-2 py-1.5 mt-3 text-emerald-300 hover:bg-emerald-900/60">
            <Plus className="w-4 h-4" />チャンネルを追加
          </button>
        </div>
        <div className="p-3 bg-[#04170f] flex items-center gap-2">
          <Avatar name={myName} photo={profile?.photoURL || user.photoURL} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold truncate text-sm flex items-center gap-1.5">{myName}
              {isOfficial && <span className="text-[10px] bg-amber-400 text-amber-950 font-bold rounded px-1 py-0.5">公式</span>}
            </p>
            <button className="text-xs text-emerald-300 hover:underline" onClick={() => { setNameForm(myName); setModal("name"); }}>表示名を変更</button>
          </div>
          <button title="ログアウト" onClick={doLogout} className="text-emerald-200/70 hover:text-white"><LogOut className="w-5 h-5" /></button>
        </div>
      </aside>

      {/* メイン */}
      <main className="flex-1 min-w-0 flex flex-col bg-[#0a2a1e]">
        <header className="px-3 py-3 border-b border-emerald-950 flex items-center gap-2 flex-wrap">
          <button className="lg:hidden" aria-label="チャンネル一覧" onClick={() => setShowChannels(true)}><Menu className="w-5 h-5" /></button>
          {channel && channelIcon(channel.type)}
          <h2 className="font-bold">{channel?.name || "チャンネル"}</h2>
          {channel?.topic && <span className="text-sm text-emerald-200/60 truncate hidden sm:inline">{channel.topic}</span>}
          <div className="flex-1" />
          {channel?.type === "text" && (
            <>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-emerald-200/50" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="検索"
                  className="bg-emerald-950 border border-emerald-900 rounded-lg pl-8 pr-3 py-1.5 text-sm outline-none focus:border-emerald-400 w-32 sm:w-44" />
              </div>
              <button onClick={() => setShowPins(!showPins)} title="ピン留め一覧"
                className={`rounded-lg px-2.5 py-1.5 flex items-center gap-1 text-sm border ${showPins ? "bg-emerald-700 border-emerald-300" : "border-emerald-900 hover:border-emerald-500"}`}>
                <Pin className="w-4 h-4" />ピン
              </button>
            </>
          )}
          <button className="xl:hidden rounded-lg px-2.5 py-1.5 border border-emerald-900 hover:border-emerald-500" aria-label="メンバー一覧"
            onClick={() => setShowMembers(true)}><Users className="w-4 h-4" /></button>
        </header>

        {error && (
          <div className="mx-3 mt-3 text-red-200 bg-red-950/70 border border-red-800 rounded-lg px-3 py-2 text-sm flex justify-between gap-2">
            <span>{error}</span>
            <button aria-label="閉じる" onClick={() => setError("")}><X className="w-4 h-4" /></button>
          </div>
        )}
        {notice && (
          <div className="mx-3 mt-3 text-emerald-100 bg-emerald-800/70 border border-emerald-600 rounded-lg px-3 py-2 text-sm flex justify-between gap-2">
            <span className="flex items-center gap-1.5"><Check className="w-4 h-4" />{notice}</span>
            <button aria-label="閉じる" onClick={() => setNotice("")}><X className="w-4 h-4" /></button>
          </div>
        )}

        {!channel && <p className="p-6 text-emerald-200/70">チャンネルを読み込み中です。表示されない場合は、通信状態を確認して再読み込みしてください。</p>}
        {channel?.type === "forum" && <ForumView channel={channel} user={user} profile={profile} setError={setError} />}
        {channel?.type === "voice" && <VoiceView channel={channel} user={user} profile={profile} presence={presence} setError={setError} />}
        {channel?.type === "text" && (
          <>
            <div className="flex-1 overflow-y-auto py-3">
              {showPins && <p className="px-4 pb-2 text-sm text-emerald-300 font-semibold">ピン留めされたメッセージ（{shownMessages.length}件）</p>}
              {shownMessages.map((m) => (
                <MessageItem key={m.id} message={m} user={user} usersById={usersById}
                  onTogglePin={togglePin} onReact={react} onVote={vote} />
              ))}
              {!shownMessages.length && (
                <p className="px-4 py-8 text-emerald-200/60">
                  {search ? `「${search}」に一致するメッセージはありません。` : showPins ? "ピン留めされたメッセージはまだありません。" : "まだメッセージがありません。最初の一言をどうぞ。"}
                </p>
              )}
              <div ref={bottomRef} />
            </div>
            {pendingImage && (
              <div className="px-4 pb-1 flex items-center gap-2">
                <img src={pendingImage} alt="添付予定の画像" className="h-16 rounded-lg border border-emerald-800" />
                <button className="text-sm text-red-300 hover:underline" onClick={() => setPendingImage("")}>添付を取り消す</button>
              </div>
            )}
            <form onSubmit={sendMessage} className="p-3 flex items-end gap-2">
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={(e) => { if (e.target.files?.[0]) attachFile(e.target.files[0]); e.target.value = ""; }} />
              <button type="button" title="画像を添付" onClick={() => fileRef.current?.click()}
                className="rounded-full w-10 h-10 shrink-0 bg-emerald-950 border border-emerald-800 hover:border-emerald-400 flex items-center justify-center">
                <ImagePlus className="w-5 h-5" />
              </button>
              <button type="button" title="投票を作成" onClick={() => setModal("poll")}
                className="rounded-full w-10 h-10 shrink-0 bg-emerald-950 border border-emerald-800 hover:border-emerald-400 flex items-center justify-center">
                <BarChart3 className="w-5 h-5" />
              </button>
              <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={1}
                placeholder={`#${channel.name} にメッセージ（**太字** / ||スポイラー|| / > 引用 / 画像貼り付け可）`}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendMessage(e); } }}
                onPaste={(e) => {
                  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
                  if (item) { e.preventDefault(); attachFile(item.getAsFile()); }
                }}
                className="flex-1 resize-none rounded-xl bg-emerald-950 border border-emerald-800 px-3 py-2.5 outline-none focus:border-emerald-400 placeholder:text-emerald-200/40 max-h-32" />
              <button title="送信" className="rounded-full w-10 h-10 shrink-0 bg-emerald-600 hover:bg-emerald-500 flex items-center justify-center">
                <Send className="w-5 h-5" />
              </button>
            </form>
          </>
        )}
      </main>

      {/* メンバーリスト */}
      <aside className={`${showMembers ? "fixed inset-y-0 right-0 z-40 flex" : "hidden"} xl:static xl:flex w-56 shrink-0 flex-col bg-[#062018] border-l border-emerald-950`}>
        <div className="px-4 py-3.5 border-b border-emerald-950 flex items-center justify-between">
          <h2 className="font-bold text-sm">メンバー（{users.length}）</h2>
          <button className="xl:hidden" aria-label="閉じる" onClick={() => setShowMembers(false)}><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {sortedUsers.map((u) => {
            const online = now - tsMillis(u.lastSeen) < 3 * 60 * 1000;
            return (
              <div key={u.id} className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 ${online ? "" : "opacity-50"}`}>
                <span className="relative shrink-0">
                  <Avatar name={u.displayName} photo={u.photoURL} size="w-8 h-8" />
                  <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#062018] ${online ? "bg-emerald-400" : "bg-gray-500"}`} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{u.displayName || "名無し"}</span>
                  <span className="block text-[11px] text-emerald-200/50">{online ? "オンライン" : "オフライン"}</span>
                </span>
                {u.role === "official" && <span className="ml-auto text-[10px] bg-amber-400 text-amber-950 font-bold rounded px-1.5 py-0.5 shrink-0">公式</span>}
              </div>
            );
          })}
          {!users.length && <p className="px-2 py-4 text-sm text-emerald-200/60">メンバーを読み込み中…</p>}
        </div>
      </aside>

      {modal === "server" && (
        <Modal title="サーバーを追加" onClose={() => setModal("")}>
          <form onSubmit={createServer} className="space-y-3">
            <input className={inputCls} placeholder="サーバー名" value={serverForm.name} onChange={(e) => setServerForm({ ...serverForm, name: e.target.value })} />
            <input className={inputCls} placeholder="アイコン文字（絵文字1つなど）" maxLength={4} value={serverForm.icon} onChange={(e) => setServerForm({ ...serverForm, icon: e.target.value })} />
            <button className={`${btnCls} w-full`}>作成する</button>
          </form>
        </Modal>
      )}
      {modal === "channel" && (
        <Modal title="チャンネルを追加" onClose={() => setModal("")}>
          <form onSubmit={createChannel} className="space-y-3">
            <input className={inputCls} placeholder="チャンネル名" value={channelForm.name} onChange={(e) => setChannelForm({ ...channelForm, name: e.target.value })} />
            <div className="grid grid-cols-3 gap-2">
              {[["text", "テキスト"], ["forum", "フォーラム"], ["voice", "ボイス"]].map(([v, label]) => (
                <button type="button" key={v} onClick={() => setChannelForm({ ...channelForm, type: v })}
                  className={`rounded-lg border px-2 py-2 text-sm ${channelForm.type === v ? "bg-emerald-700 border-emerald-300" : "border-emerald-800 hover:border-emerald-500"}`}>{label}</button>
              ))}
            </div>
            <button className={`${btnCls} w-full`}>作成する</button>
          </form>
        </Modal>
      )}
      {modal === "poll" && (
        <Modal title="投票を作成" onClose={() => setModal("")}>
          <form onSubmit={createPoll} className="space-y-3">
            <input className={inputCls} placeholder="質問（例: 好きな車両は？）" value={pollForm.question}
              onChange={(e) => setPollForm({ ...pollForm, question: e.target.value })} />
            {pollForm.options.map((o, i) => (
              <input key={i} className={inputCls} placeholder={`選択肢${i + 1}`} value={o}
                onChange={(e) => { const options = [...pollForm.options]; options[i] = e.target.value; setPollForm({ ...pollForm, options }); }} />
            ))}
            {pollForm.options.length < 6 && (
              <button type="button" className="text-sm text-emerald-300 hover:underline"
                onClick={() => setPollForm({ ...pollForm, options: [...pollForm.options, ""] })}>＋ 選択肢を追加</button>
            )}
            <button className={`${btnCls} w-full`}>投票を投稿する</button>
          </form>
        </Modal>
      )}
      {modal === "name" && (
        <Modal title="表示名を変更" onClose={() => setModal("")}>
          <form onSubmit={changeName} className="space-y-3">
            <input className={inputCls} placeholder="表示名" value={nameForm} onChange={(e) => setNameForm(e.target.value)} />
            <button className={`${btnCls} w-full`}>変更する</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
