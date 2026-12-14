import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  collection, doc, onSnapshot, query, where, orderBy, limit,
  setDoc, addDoc, updateDoc, deleteDoc, getDoc, getDocs,
  serverTimestamp, runTransaction, arrayUnion, arrayRemove, increment, writeBatch,
} from "firebase/firestore";
import { updateProfile } from "firebase/auth";
import {
  Home, Search, Bell, Mail, Bookmark, User, AudioLines, LogOut, TrainFront,
  ImagePlus, BarChart3, X, Heart, Repeat2, MessageCircle, Share, BadgeCheck,
  ArrowLeft, MoreHorizontal, Trash2, Send, Check, CalendarDays, Feather, Camera,
} from "lucide-react";
import {
  db, auth, loginWithGoogle, registerWithEmail, loginWithEmail, logout, watchAuth,
} from "./firebase.js";

// RailCord — 鉄道ファンのX風SNS
// データ: users / posts / notifications / dmConversations / dmMessages
// 旧Discord用コレクション（servers/channels/messages等）は読まない・消さない。

function tsMillis(v) {
  if (!v) return 0;
  if (typeof v === "number") return v;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (v.seconds) return v.seconds * 1000;
  return 0;
}
function relTime(item) {
  const ms = tsMillis(item?.createdAt) || item?.clientCreatedAt || 0;
  if (!ms) return "";
  const diff = Date.now() - ms;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "いま";
  if (min < 60) return `${min}分前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}時間前`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}日前`;
  return new Date(ms).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" });
}
function fmtDate(v) {
  const ms = tsMillis(v);
  if (!ms) return "";
  return new Date(ms).toLocaleDateString("ja-JP", { year: "numeric", month: "long" });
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
function sanitizeHandle(raw) {
  const s = String(raw || "").toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/_+/g, "_").replace(/^_+|_+$/g, "").slice(0, 15);
  return s || "railfan";
}
async function uniqueHandle(base, uid) {
  let candidate = sanitizeHandle(base);
  for (let i = 0; i < 8; i++) {
    const snap = await getDocs(query(collection(db, "users"), where("handle", "==", candidate)));
    const taken = snap.docs.some((d) => d.id !== uid);
    if (!taken) return candidate;
    candidate = `${sanitizeHandle(base).slice(0, 10)}_${Math.random().toString(36).slice(2, 6)}`;
  }
  return `${candidate}_${uid.slice(0, 4).toLowerCase()}`;
}
function Avatar({ user, size = "w-10 h-10", text = "text-base" }) {
  const name = user?.displayName || "?";
  if (user?.photoURL) return <img src={user.photoURL} alt="" className={`${size} rounded-full object-cover shrink-0 bg-zinc-800`} />;
  return (
    <div className={`${size} ${text} rounded-full bg-emerald-700 flex items-center justify-center font-bold shrink-0 text-white`}>
      {name.slice(0, 1)}
    </div>
  );
}
function OfficialBadge({ user }) {
  if (user?.role !== "official") return null;
  return <BadgeCheck className="w-[18px] h-[18px] text-emerald-400 fill-emerald-400/20 shrink-0" aria-label="公式" />;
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

// ---- プロフィール画像を中央クロップ＋縮小・圧縮して data URL にする ----
function compressCroppedImage(file, { width, height, maxLength, label }) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) { reject(new Error("画像ファイルを選んでください。")); return; }
    if (file.size > 20 * 1024 * 1024) { reject(new Error(`${label}の画像が大きすぎます。20MB以下の画像を選んでください。`)); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (!img.width || !img.height) { reject(new Error("画像を読み込めませんでした。")); return; }
      // 目標アスペクト比に合わせて中央を切り取る
      const targetRatio = width / height;
      const srcRatio = img.width / img.height;
      let sw = img.width, sh = img.height, sx = 0, sy = 0;
      if (srcRatio > targetRatio) { sw = Math.round(img.height * targetRatio); sx = Math.round((img.width - sw) / 2); }
      else { sh = Math.round(img.width / targetRatio); sy = Math.round((img.height - sh) / 2); }
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
      for (const q of [0.82, 0.72, 0.6, 0.48, 0.36]) {
        const data = canvas.toDataURL("image/jpeg", q);
        if (data.length <= maxLength) { resolve(data); return; }
      }
      reject(new Error(`${label}の画像が大きすぎます。もっと小さい画像を選んでください。`));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("画像を読み込めませんでした。")); };
    img.src = url;
  });
}
const compressAvatarImage = (file) =>
  compressCroppedImage(file, { width: 400, height: 400, maxLength: 200000, label: "アイコン" });
const compressBannerImage = (file) =>
  compressCroppedImage(file, { width: 1500, height: 500, maxLength: 600000, label: "バナー" });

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
  { id: "melody", label: "発車メロディ風", emoji: "🎵", play() {
      const t = ac().currentTime + 0.05;
      [659.25, 783.99, 880, 783.99, 659.25, 587.33, 659.25].forEach((f, i) => tone(f, t + i * 0.28, 0.32, "triangle", 0.18));
  } },
  { id: "typhon", label: "タイフォン", emoji: "📯", play() {
      const t = ac().currentTime + 0.05;
      tone(370, t, 0.9, "sawtooth", 0.06); tone(466.16, t, 0.9, "sawtooth", 0.06);
  } },
  { id: "joint", label: "ジョイント音", emoji: "🛤️", play() {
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
  { id: "chime", label: "車内チャイム", emoji: "🔔", play() {
      const t = ac().currentTime + 0.05;
      tone(880, t, 0.5, "sine", 0.16); tone(659.25, t + 0.35, 0.7, "sine", 0.16);
  } },
  { id: "crossing", label: "踏切警報音", emoji: "🚧", play() {
      const t = ac().currentTime + 0.05;
      for (let i = 0; i < 6; i++) tone(i % 2 ? 784 : 1046.5, t + i * 0.32, 0.26, "square", 0.045);
  } },
];

function LoginScreen() {
  const [mode, setMode] = useState("login");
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
        const handle = await uniqueHandle(email.trim().split("@")[0], cred.user.uid);
        await setDoc(doc(db, "users", cred.user.uid), {
          displayName: name.trim(), handle, bio: "", photoURL: "", bannerURL: "", role: "member",
          followers: [], following: [], bookmarks: [],
          lastSeen: serverTimestamp(), createdAt: serverTimestamp(),
        }, { merge: true });
      });
    } else {
      await run(() => loginWithEmail(email.trim(), password));
    }
  }
  const inputCls = "w-full rounded-md bg-black border border-zinc-700 px-3 py-3.5 outline-none focus:border-emerald-400 placeholder:text-zinc-500 text-[15px]";
  return (
    <div className="min-h-full bg-black text-white flex flex-col lg:flex-row">
      <div className="flex-1 flex items-center justify-center py-10 lg:py-0">
        <div className="flex flex-col items-center gap-3">
          <TrainFront className="w-24 h-24 lg:w-72 lg:h-72 text-emerald-400" strokeWidth={1.2} />
          <p className="text-zinc-400 text-sm">鉄道ファンのためのSNS</p>
        </div>
      </div>
      <div className="flex-1 flex items-center justify-center px-6 pb-12 lg:pb-0">
        <div className="w-full max-w-[400px]">
          <h1 className="text-4xl lg:text-6xl font-extrabold tracking-tight">すべての鉄道が、ここに。</h1>
          <p className="text-2xl font-bold mt-8 mb-5">今すぐ参加しよう。</p>
          <button disabled={busy} onClick={() => run(loginWithGoogle)}
            className="w-full bg-white text-black font-bold rounded-full py-2.5 hover:bg-zinc-200 disabled:opacity-50">
            Googleで登録 / ログイン
          </button>
          <div className="flex items-center gap-3 my-4 text-zinc-500 text-sm">
            <div className="flex-1 h-px bg-zinc-800" />または<div className="flex-1 h-px bg-zinc-800" />
          </div>
          <form onSubmit={submit} className="space-y-3">
            {mode === "register" && (
              <input className={inputCls} placeholder="表示名（例: おかか）" value={name} onChange={(e) => setName(e.target.value)} />
            )}
            <input className={inputCls} type="email" placeholder="メールアドレス" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <input className={inputCls} type="password" placeholder="パスワード（6文字以上）" value={password} onChange={(e) => setPassword(e.target.value)} required />
            {error && <p className="text-red-300 bg-red-950/60 border border-red-900 rounded-lg px-3 py-2 text-sm">{error}</p>}
            <button disabled={busy} className="w-full bg-emerald-500 hover:bg-emerald-400 text-white font-bold rounded-full py-2.5 disabled:opacity-50">
              {busy ? "処理中…" : mode === "register" ? "アカウントを作成" : "ログイン"}
            </button>
          </form>
          <p className="mt-8 font-bold">アカウントをお持ちの場合</p>
          <button className="mt-3 w-full border border-zinc-700 text-emerald-400 font-bold rounded-full py-2.5 hover:bg-emerald-500/10"
            onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
            {mode === "login" ? "アカウントを作成" : "ログイン"}
          </button>
        </div>
      </div>
    </div>
  );
}

function RichText({ text, onHashtag, onMention }) {
  if (!text) return null;
  const parts = [];
  const re = /(https?:\/\/[^\s]+|#[^\s#@]+|@[A-Za-z0-9_]+)/g;
  let last = 0, m, i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("http")) {
      parts.push(<a key={i++} href={tok} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
        className="text-emerald-400 hover:underline break-all">{tok}</a>);
    } else if (tok.startsWith("#")) {
      parts.push(<button key={i++} onClick={(e) => { e.stopPropagation(); onHashtag?.(tok); }}
        className="text-emerald-400 hover:underline">{tok}</button>);
    } else {
      parts.push(<button key={i++} onClick={(e) => { e.stopPropagation(); onMention?.(tok.slice(1)); }}
        className="text-emerald-400 hover:underline">{tok}</button>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <div className="whitespace-pre-wrap break-words leading-normal text-[15px]">{parts}</div>;
}

function Composer({ me, profile, placeholder = "いまどうしてる？", replyToId = null, autoFocus = false, onPosted, compact = false }) {
  const [text, setText] = useState("");
  const [image, setImage] = useState("");
  const [pollOn, setPollOn] = useState(false);
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);
  const remaining = 280 - text.length;
  const canPost = !busy && remaining >= 0 && (text.trim() || image) &&
    (!pollOn || pollOptions.filter((o) => o.trim()).length >= 2);

  async function pickImage(file) {
    if (!file) return;
    setError("");
    try { setImage(await compressImage(file)); } catch (e) { setError(e.message); }
  }
  async function post() {
    if (!canPost) return;
    setBusy(true); setError("");
    try {
      const poll = pollOn ? {
        options: pollOptions.map((o) => o.trim()).filter(Boolean).map((label) => ({ label, votes: [] })),
      } : null;
      const ref = await addDoc(collection(db, "posts"), {
        authorId: me.uid, text: text.trim(), imageDataUrl: image || "",
        poll, replyToId: replyToId || null,
        likes: [], reposts: [], replyCount: 0,
        createdAt: serverTimestamp(), clientCreatedAt: Date.now(),
      });
      if (replyToId) {
        await updateDoc(doc(db, "posts", replyToId), { replyCount: increment(1) }).catch(() => {});
      }
      // メンション通知は投稿後にベストエフォートで送る
      const handles = [...new Set([...text.matchAll(/@([A-Za-z0-9_]+)/g)].map((x) => x[1].toLowerCase()))];
      for (const h of handles) {
        try {
          const snap = await getDocs(query(collection(db, "users"), where("handle", "==", h)));
          for (const d of snap.docs) {
            if (d.id === me.uid) continue;
            await addDoc(collection(db, "notifications"), {
              toUid: d.id, fromUid: me.uid, type: "mention", postId: ref.id,
              text: text.trim().slice(0, 80), read: false,
              createdAt: serverTimestamp(), clientCreatedAt: Date.now(),
            });
          }
        } catch { /* 通知失敗で投稿を失敗扱いにしない */ }
      }
      setText(""); setImage(""); setPollOn(false); setPollOptions(["", ""]);
      onPosted?.(ref.id);
    } catch (e) {
      setError(`投稿に失敗しました: ${e.message}`);
    } finally { setBusy(false); }
  }
  return (
    <div className={compact ? "" : "px-4 pt-4 pb-3 border-b border-zinc-800"}>
      <div className="flex gap-3">
        <Avatar user={profile} />
        <div className="flex-1 min-w-0">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={compact ? 2 : 3}
            autoFocus={autoFocus} placeholder={placeholder}
            onPaste={(e) => { const f = [...(e.clipboardData?.files || [])][0]; if (f) pickImage(f); }}
            className="w-full bg-transparent outline-none resize-none text-xl placeholder:text-zinc-500 pt-1.5" />
          {image && (
            <div className="relative mt-2">
              <img src={image} alt="" className="rounded-2xl border border-zinc-800 max-h-80 w-full object-cover" />
              <button onClick={() => setImage("")} aria-label="画像を外す"
                className="absolute top-2 right-2 bg-black/70 rounded-full p-1.5 hover:bg-black"><X className="w-4 h-4" /></button>
            </div>
          )}
          {pollOn && (
            <div className="mt-2 border border-zinc-700 rounded-2xl p-3 space-y-2">
              {pollOptions.map((o, i) => (
                <input key={i} value={o} placeholder={`選択肢${i + 1}`}
                  onChange={(e) => setPollOptions(pollOptions.map((x, j) => (j === i ? e.target.value : x)))}
                  className="w-full bg-black border border-zinc-700 rounded-md px-3 py-2.5 outline-none focus:border-emerald-400" />
              ))}
              <div className="flex gap-4 text-sm">
                {pollOptions.length < 4 && (
                  <button className="text-emerald-400 hover:underline" onClick={() => setPollOptions([...pollOptions, ""])}>選択肢を追加</button>
                )}
                <button className="text-red-400 hover:underline" onClick={() => setPollOn(false)}>投票を削除</button>
              </div>
            </div>
          )}
          {error && <p className="text-red-300 text-sm mt-2">{error}</p>}
          <div className="flex items-center gap-1 mt-2 pt-3 border-t border-zinc-800">
            <button onClick={() => fileRef.current?.click()} aria-label="画像を追加" title="画像"
              className="p-2 rounded-full text-emerald-400 hover:bg-emerald-500/10"><ImagePlus className="w-5 h-5" /></button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden"
              onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ""; }} />
            <button onClick={() => setPollOn(!pollOn)} aria-label="投票を作成" title="投票"
              className={`p-2 rounded-full hover:bg-emerald-500/10 ${pollOn ? "text-emerald-300 bg-emerald-500/10" : "text-emerald-400"}`}>
              <BarChart3 className="w-5 h-5" /></button>
            <div className="ml-auto flex items-center gap-3">
              {text.length > 0 && (
                <span className={`text-sm ${remaining < 0 ? "text-red-400 font-bold" : remaining <= 20 ? "text-amber-400" : "text-zinc-500"}`}>{remaining}</span>
              )}
              <button disabled={!canPost} onClick={post}
                className="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-white font-bold rounded-full px-5 py-1.5">
                {busy ? "投稿中…" : replyToId ? "返信" : "ポストする"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function FollowButton({ me, profile, target, onFollow }) {
  if (!target || target.id === me.uid) return null;
  const following = (profile?.following || []).includes(target.id);
  return (
    <button onClick={(e) => { e.stopPropagation(); onFollow(target); }}
      className={following
        ? "border border-zinc-700 text-white font-bold rounded-full px-4 py-1.5 text-sm hover:border-red-500 hover:text-red-400 shrink-0"
        : "bg-white text-black font-bold rounded-full px-4 py-1.5 text-sm hover:bg-zinc-200 shrink-0"}>
      {following ? "フォロー中" : "フォロー"}
    </button>
  );
}

function UserRow({ user, me, profile, onOpen, onFollow }) {
  if (!user) return null;
  return (
    <div className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.03] cursor-pointer" onClick={() => onOpen(user.id)}>
      <Avatar user={user} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1 font-bold truncate">
          <span className="truncate">{user.displayName || "名無し"}</span><OfficialBadge user={user} />
        </div>
        <div className="text-zinc-500 text-sm truncate">@{user.handle || "railfan"}</div>
        {user.bio && <div className="text-sm truncate mt-0.5">{user.bio}</div>}
      </div>
      <FollowButton me={me} profile={profile} target={user} onFollow={onFollow} />
    </div>
  );
}

function PostCard({ post, author, me, profile, usersById, onOpen, onOpenProfile, onHashtag, onMention,
  onLike, onRepost, onBookmark, onDelete, onVote, onShare, detail = false }) {
  const liked = (post.likes || []).includes(me.uid);
  const reposted = (post.reposts || []).includes(me.uid);
  const bookmarked = (profile?.bookmarks || []).includes(post.id);
  const poll = post.poll;
  const pollTotal = poll ? poll.options.reduce((s, o) => s + (o.votes?.length || 0), 0) : 0;
  const myVote = poll ? poll.options.findIndex((o) => (o.votes || []).includes(me.uid)) : -1;
  const act = (fn) => (e) => { e.stopPropagation(); fn?.(); };
  return (
    <article onClick={() => !detail && onOpen?.(post.id)}
      className={`px-4 py-3 border-b border-zinc-800 ${detail ? "" : "hover:bg-white/[0.02] cursor-pointer"}`}>
      <div className="flex gap-3">
        <button onClick={act(() => onOpenProfile?.(post.authorId))} className="shrink-0 self-start">
          <Avatar user={author} size={detail ? "w-12 h-12" : "w-10 h-10"} />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1 text-[15px] min-w-0">
            <button onClick={act(() => onOpenProfile?.(post.authorId))} className="font-bold truncate hover:underline">
              {author?.displayName || "名無し"}
            </button>
            <OfficialBadge user={author} />
            <span className="text-zinc-500 truncate">@{author?.handle || "railfan"}</span>
            <span className="text-zinc-500 shrink-0">· {relTime(post)}</span>
            {post.authorId === me.uid && (
              <button onClick={act(() => onDelete?.(post))} aria-label="投稿を削除" title="削除"
                className="ml-auto p-1.5 -mr-1.5 rounded-full text-zinc-500 hover:text-red-400 hover:bg-red-500/10 shrink-0">
                <Trash2 className="w-4 h-4" /></button>
            )}
          </div>
          {post.replyToId && <div className="text-zinc-500 text-sm">返信先の投稿への返信</div>}
          <RichText text={post.text} onHashtag={onHashtag} onMention={onMention} />
          {post.imageDataUrl && (
            <img src={post.imageDataUrl} alt="" className="mt-3 rounded-2xl border border-zinc-800 max-h-[510px] w-full object-cover" />
          )}
          {poll && (
            <div className="mt-3 space-y-2" onClick={(e) => e.stopPropagation()}>
              {poll.options.map((o, i) => {
                const n = o.votes?.length || 0;
                const pct = pollTotal ? Math.round((n / pollTotal) * 100) : 0;
                return (
                  <button key={i} onClick={() => onVote?.(post, i)}
                    className={`relative w-full text-left border rounded-full px-4 py-2 overflow-hidden ${myVote === i ? "border-emerald-400" : "border-zinc-700 hover:bg-emerald-500/10"}`}>
                    {myVote >= 0 && <span className="absolute inset-y-0 left-0 bg-emerald-500/20" style={{ width: `${pct}%` }} />}
                    <span className="relative flex justify-between gap-2">
                      <span className="flex items-center gap-1.5">{o.label}{myVote === i && <Check className="w-4 h-4 text-emerald-400" />}</span>
                      {myVote >= 0 && <span className="font-bold">{pct}%</span>}
                    </span>
                  </button>
                );
              })}
              <div className="text-zinc-500 text-sm">{pollTotal}票</div>
            </div>
          )}
          <div className="flex items-center justify-between max-w-[425px] mt-2 -ml-2 text-zinc-500 text-[13px]">
            <button onClick={act(() => onOpen?.(post.id))} aria-label="返信" title="返信"
              className="flex items-center gap-1 p-2 rounded-full hover:text-emerald-400 hover:bg-emerald-500/10">
              <MessageCircle className="w-[18px] h-[18px]" />{post.replyCount ? <span>{post.replyCount}</span> : null}
            </button>
            <button onClick={act(() => onRepost?.(post))} aria-label="リポスト" title="リポスト"
              className={`flex items-center gap-1 p-2 rounded-full hover:bg-emerald-500/10 ${reposted ? "text-emerald-400" : "hover:text-emerald-400"}`}>
              <Repeat2 className="w-[19px] h-[19px]" />{(post.reposts?.length) ? <span>{post.reposts.length}</span> : null}
            </button>
            <button onClick={act(() => onLike?.(post))} aria-label="いいね" title="いいね"
              className={`flex items-center gap-1 p-2 rounded-full hover:bg-pink-500/10 ${liked ? "text-pink-500" : "hover:text-pink-500"}`}>
              <Heart className={`w-[18px] h-[18px] ${liked ? "fill-pink-500" : ""}`} />{(post.likes?.length) ? <span>{post.likes.length}</span> : null}
            </button>
            <button onClick={act(() => onBookmark?.(post))} aria-label="ブックマーク" title="ブックマーク"
              className={`p-2 rounded-full hover:bg-emerald-500/10 ${bookmarked ? "text-emerald-400" : "hover:text-emerald-400"}`}>
              <Bookmark className={`w-[18px] h-[18px] ${bookmarked ? "fill-emerald-400" : ""}`} />
            </button>
            <button onClick={act(() => onShare?.(post))} aria-label="共有" title="共有"
              className="p-2 rounded-full hover:text-emerald-400 hover:bg-emerald-500/10">
              <Share className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function Empty({ title, sub }) {
  return (
    <div className="px-8 py-12 text-center">
      <p className="text-2xl font-extrabold">{title}</p>
      {sub && <p className="text-zinc-500 mt-2 text-[15px]">{sub}</p>}
    </div>
  );
}
function Header({ title, sub, onBack, children }) {
  return (
    <div className="sticky top-0 z-20 bg-black/65 backdrop-blur-md border-b border-zinc-800">
      <div className="flex items-center gap-4 px-4 h-[53px]">
        {onBack && (
          <button onClick={onBack} aria-label="戻る" className="p-2 -ml-2 rounded-full hover:bg-white/10">
            <ArrowLeft className="w-5 h-5" /></button>
        )}
        <div className="min-w-0">
          <h2 className="font-extrabold text-xl leading-tight truncate">{title}</h2>
          {sub && <p className="text-zinc-500 text-[13px] leading-tight truncate">{sub}</p>}
        </div>
        <div className="ml-auto">{children}</div>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined=確認中
  const [profile, setProfile] = useState(null);
  const [users, setUsers] = useState([]);
  const [posts, setPosts] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [dmMessages, setDmMessages] = useState([]);
  const [view, setView] = useState({ type: "home" });
  const [homeTab, setHomeTab] = useState("recommend");
  const [searchQ, setSearchQ] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [tick, setTick] = useState(Date.now());

  useEffect(() => watchAuth((u) => setUser(u || null)), []);
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { setDrawerOpen(false); }, [view]);
  async function confirmLogout() {
    if (!window.confirm("ログアウトしますか？")) return;
    setDrawerOpen(false);
    try { await logout(); } catch (e) { setError(`ログアウトに失敗しました: ${e.message}`); }
  }
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // プロフィール作成（不足フィールドだけ補う）・購読・lastSeen
  useEffect(() => {
    if (!user) { setProfile(null); return; }
    let unsub = () => {};
    (async () => {
      try {
        const ref = doc(db, "users", user.uid);
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          const handle = await uniqueHandle(user.email?.split("@")[0] || user.uid.slice(0, 8), user.uid);
          await setDoc(ref, {
            displayName: user.displayName || (user.email ? user.email.split("@")[0] : "名無し"),
            handle, bio: "", photoURL: user.photoURL || "", bannerURL: "", role: "member",
            followers: [], following: [], bookmarks: [],
            lastSeen: serverTimestamp(), createdAt: serverTimestamp(),
          });
        } else {
          const d = snap.data();
          const patch = { lastSeen: serverTimestamp() };
          if (!d.handle) patch.handle = await uniqueHandle(user.email?.split("@")[0] || user.uid.slice(0, 8), user.uid);
          if (d.bio === undefined) patch.bio = "";
          if (!Array.isArray(d.followers)) patch.followers = [];
          if (!Array.isArray(d.following)) patch.following = [];
          if (!Array.isArray(d.bookmarks)) patch.bookmarks = [];
          if (!d.displayName && user.displayName) patch.displayName = user.displayName;
          if (d.photoURL === undefined && user.photoURL) patch.photoURL = user.photoURL;
          // role は既存値を絶対に上書きしない
          await updateDoc(ref, patch).catch(() => {});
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

  useEffect(() => {
    if (!user) return;
    const unsubs = [
      onSnapshot(collection(db, "users"),
        (s) => setUsers(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
        (e) => setError(`ユーザーの読み込みに失敗しました: ${e.message}`)),
      onSnapshot(query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(300)),
        (s) => setPosts(s.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (tsMillis(b.createdAt) || b.clientCreatedAt || 0) - (tsMillis(a.createdAt) || a.clientCreatedAt || 0))),
        (e) => setError(`タイムラインの読み込みに失敗しました: ${e.message}`)),
      onSnapshot(query(collection(db, "notifications"), where("toUid", "==", user.uid)),
        (s) => setNotifications(s.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (tsMillis(b.createdAt) || b.clientCreatedAt || 0) - (tsMillis(a.createdAt) || a.clientCreatedAt || 0))),
        () => {}),
      onSnapshot(query(collection(db, "dmMessages"), where("participants", "array-contains", user.uid)),
        (s) => setDmMessages(s.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (tsMillis(a.createdAt) || a.clientCreatedAt || 0) - (tsMillis(b.createdAt) || b.clientCreatedAt || 0))),
        () => {}),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

  const usersById = useMemo(() => Object.fromEntries(users.map((u) => [u.id, u])), [users]);
  const unread = notifications.filter((n) => !n.read).length;
  const trends = useMemo(() => {
    const counts = {};
    for (const p of posts) {
      for (const m of String(p.text || "").matchAll(/#[^\s#@]+/g)) counts[m[0]] = (counts[m[0]] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [posts]);
  const recommended = useMemo(() => users
    .filter((u) => u.id !== user?.uid && !(profile?.following || []).includes(u.id))
    .sort((a, b) => (b.followers?.length || 0) - (a.followers?.length || 0)).slice(0, 3),
  [users, user, profile]);

  async function notify(toUid, type, postId, text = "") {
    if (!toUid || toUid === user.uid) return;
    try {
      await addDoc(collection(db, "notifications"), {
        toUid, fromUid: user.uid, type, postId: postId || null,
        text: String(text || "").slice(0, 80), read: false,
        createdAt: serverTimestamp(), clientCreatedAt: Date.now(),
      });
    } catch { /* 通知失敗は本体の操作を失敗にしない */ }
  }
  async function toggleArrayField(post, field, type) {
    let added = false;
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, "posts", post.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const arr = snap.data()[field] || [];
        added = !arr.includes(user.uid);
        tx.update(ref, { [field]: added ? [...arr, user.uid] : arr.filter((x) => x !== user.uid) });
      });
      if (added) notify(post.authorId, type, post.id, post.text);
    } catch (e) { setError(`操作に失敗しました: ${e.message}`); }
  }
  const onLike = (post) => toggleArrayField(post, "likes", "like");
  const onRepost = (post) => toggleArrayField(post, "reposts", "repost");
  async function onBookmark(post) {
    const has = (profile?.bookmarks || []).includes(post.id);
    try {
      await updateDoc(doc(db, "users", user.uid), {
        bookmarks: has ? arrayRemove(post.id) : arrayUnion(post.id),
      });
      setToast(has ? "ブックマークから削除しました" : "ブックマークに追加しました");
    } catch (e) { setError(`ブックマークに失敗しました: ${e.message}`); }
  }
  async function onVote(post, idx) {
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, "posts", post.id);
        const snap = await tx.get(ref);
        if (!snap.exists() || !snap.data().poll) return;
        const options = snap.data().poll.options.map((o, i) => ({
          label: o.label,
          votes: i === idx
            ? [...new Set([...(o.votes || []), user.uid])]
            : (o.votes || []).filter((x) => x !== user.uid),
        }));
        tx.update(ref, { poll: { options } });
      });
    } catch (e) { setError(`投票に失敗しました: ${e.message}`); }
  }
  async function onDelete(post) {
    if (!window.confirm("この投稿を削除しますか？")) return;
    try {
      await deleteDoc(doc(db, "posts", post.id));
      if (post.replyToId) {
        await updateDoc(doc(db, "posts", post.replyToId), { replyCount: increment(-1) }).catch(() => {});
      }
      setToast("投稿を削除しました");
      if (view.type === "post" && view.postId === post.id) setView({ type: "home" });
    } catch (e) { setError(`削除に失敗しました: ${e.message}`); }
  }
  async function onShare(post) {
    const url = window.location.href.split("#")[0];
    const text = `${post.text || ""}\n${url}`;
    try {
      if (navigator.share) { await navigator.share({ text: post.text || "RailCord", url }); return; }
      await navigator.clipboard.writeText(text);
      setToast("投稿をコピーしました");
    } catch { /* 共有キャンセル等は無視 */ }
  }
  async function onFollow(target) {
    const following = (profile?.following || []).includes(target.id);
    try {
      await runTransaction(db, async (tx) => {
        const meRef = doc(db, "users", user.uid);
        const targetRef = doc(db, "users", target.id);
        const [meSnap, targetSnap] = await Promise.all([tx.get(meRef), tx.get(targetRef)]);
        if (!meSnap.exists() || !targetSnap.exists()) return;
        const myFollowing = meSnap.data().following || [];
        const theirFollowers = targetSnap.data().followers || [];
        if (following) {
          tx.update(meRef, { following: myFollowing.filter((x) => x !== target.id) });
          tx.update(targetRef, { followers: theirFollowers.filter((x) => x !== user.uid) });
        } else {
          tx.update(meRef, { following: [...new Set([...myFollowing, target.id])] });
          tx.update(targetRef, { followers: [...new Set([...theirFollowers, user.uid])] });
        }
      });
      if (!following) notify(target.id, "follow", null, "");
    } catch (e) { setError(`フォロー操作に失敗しました: ${e.message}`); }
  }
  const goProfile = (uid) => setView({ type: "profile", uid });
  const goPost = (postId) => setView({ type: "post", postId });
  const goSearch = (q) => { setSearchQ(q); setView({ type: "search" }); };
  const goMention = (handle) => {
    const found = users.find((u) => (u.handle || "").toLowerCase() === handle.toLowerCase());
    if (found) goProfile(found.id); else goSearch(`@${handle}`);
  };
  const cardProps = {
    me: user, profile, usersById,
    onOpen: goPost, onOpenProfile: goProfile,
    onHashtag: goSearch, onMention: goMention,
    onLike, onRepost, onBookmark, onDelete, onVote, onShare,
  };
  const renderPost = (post, detail = false) => (
    <PostCard key={post.id} post={post} author={usersById[post.authorId]} detail={detail} {...cardProps} />
  );

  if (user === undefined) {
    return <div className="min-h-full bg-black flex items-center justify-center"><TrainFront className="w-14 h-14 text-emerald-400 animate-pulse" /></div>;
  }
  if (!user) return <LoginScreen />;
  const myProfile = profile || { id: user.uid, displayName: user.displayName || "名無し", handle: "railfan", photoURL: user.photoURL || "" };

  const timeline = posts.filter((p) => !p.replyToId);
  const homePosts = homeTab === "following"
    ? timeline.filter((p) => p.authorId === user.uid || (profile?.following || []).includes(p.authorId))
    : timeline;
  const detailPost = view.type === "post" ? posts.find((p) => p.id === view.postId) : null;
  const detailReplies = detailPost
    ? posts.filter((p) => p.replyToId === detailPost.id)
        .sort((a, b) => (tsMillis(a.createdAt) || a.clientCreatedAt || 0) - (tsMillis(b.createdAt) || b.clientCreatedAt || 0))
    : [];
  const bookmarkPosts = posts.filter((p) => (profile?.bookmarks || []).includes(p.id));
  const q = searchQ.trim().toLowerCase();
  const searchPosts = q ? posts.filter((p) => String(p.text || "").toLowerCase().includes(q.replace(/^#/, "#"))) : [];
  const searchUsers = q ? users.filter((u) =>
    (u.displayName || "").toLowerCase().includes(q.replace(/^@/, "")) ||
    (u.handle || "").toLowerCase().includes(q.replace(/^@/, ""))) : [];
  const searchTags = q ? trends.filter(([tag]) => tag.toLowerCase().includes(q)) : trends;

  async function openNotifications() {
    setView({ type: "notifications" });
    const unreadDocs = notifications.filter((n) => !n.read);
    if (!unreadDocs.length) return;
    try {
      const batch = writeBatch(db);
      unreadDocs.forEach((n) => batch.update(doc(db, "notifications", n.id), { read: true }));
      await batch.commit();
    } catch { /* 既読化失敗は表示を止めない */ }
  }

  const navItems = [
    { type: "home", label: "ホーム", icon: Home },
    { type: "search", label: "検索", icon: Search },
    { type: "notifications", label: "通知", icon: Bell, badge: unread },
    { type: "messages", label: "メッセージ", icon: Mail },
    { type: "bookmarks", label: "ブックマーク", icon: Bookmark },
    { type: "spaces", label: "スペース", icon: AudioLines },
    { type: "profile", label: "プロフィール", icon: User },
  ];
  function navTo(item) {
    if (item.type === "notifications") { openNotifications(); return; }
    if (item.type === "profile") { setView({ type: "profile", uid: user.uid }); return; }
    setView({ type: item.type });
  }
  const isActive = (item) => view.type === item.type ||
    (item.type === "home" && view.type === "post") ||
    (item.type === "profile" && view.type === "profile" && view.uid === user.uid);

  let center = null;
  if (view.type === "home") {
    center = (
      <>
        <div className="sticky top-0 z-20 bg-black/65 backdrop-blur-md border-b border-zinc-800">
          <div className="flex">
            {[["recommend", "おすすめ"], ["following", "フォロー中"]].map(([key, label]) => (
              <button key={key} onClick={() => setHomeTab(key)}
                className="flex-1 py-4 hover:bg-white/[0.03] relative">
                <span className={homeTab === key ? "font-extrabold" : "text-zinc-500 font-medium"}>{label}</span>
                {homeTab === key && <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-14 h-1 rounded-full bg-emerald-400" />}
              </button>
            ))}
          </div>
        </div>
        <div className="hidden sm:block">
          <Composer me={user} profile={myProfile} />
        </div>
        {homePosts.length === 0
          ? <Empty title={homeTab === "following" ? "まだ投稿がありません" : "タイムラインはまだ空です"}
              sub={homeTab === "following" ? "気になる鉄道ファンをフォローすると、ここに投稿が表示されます。" : "最初の投稿をして、RailCordを出発させよう。" } />
          : homePosts.map((p) => renderPost(p))}
      </>
    );
  } else if (view.type === "search") {
    center = (
      <>
        <Header title="検索" />
        <div className="px-4 py-3 border-b border-zinc-800">
          <div className="flex items-center gap-3 bg-zinc-900 rounded-full px-4 py-2.5 focus-within:ring-1 ring-emerald-400">
            <Search className="w-5 h-5 text-zinc-500" />
            <input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} autoFocus
              placeholder="検索" className="bg-transparent outline-none flex-1 placeholder:text-zinc-500" />
            {searchQ && <button onClick={() => setSearchQ("")} aria-label="クリア"><X className="w-4 h-4" /></button>}
          </div>
        </div>
        {!q && (
          <>
            <h3 className="font-extrabold text-xl px-4 pt-4 pb-2">トレンド</h3>
            {trends.length === 0 && <Empty title="トレンドはまだありません" sub="#鉄道 のようなハッシュタグ付き投稿が増えると表示されます。" />}
            {trends.map(([tag, n]) => (
              <button key={tag} onClick={() => setSearchQ(tag)} className="w-full text-left px-4 py-3 hover:bg-white/[0.03]">
                <div className="text-zinc-500 text-[13px]">トレンド</div>
                <div className="font-bold">{tag}</div>
                <div className="text-zinc-500 text-[13px]">{n}件のポスト</div>
              </button>
            ))}
          </>
        )}
        {q && (
          <>
            {searchTags.length > 0 && <h3 className="font-extrabold text-lg px-4 pt-4 pb-1">ハッシュタグ</h3>}
            {searchTags.map(([tag, n]) => (
              <button key={tag} onClick={() => setSearchQ(tag)} className="w-full text-left px-4 py-2.5 hover:bg-white/[0.03]">
                <span className="font-bold">{tag}</span> <span className="text-zinc-500 text-sm">{n}件</span>
              </button>
            ))}
            {searchUsers.length > 0 && <h3 className="font-extrabold text-lg px-4 pt-4 pb-1">ユーザー</h3>}
            {searchUsers.map((u) => (
              <UserRow key={u.id} user={u} me={user} profile={profile} onOpen={goProfile} onFollow={onFollow} />
            ))}
            <h3 className="font-extrabold text-lg px-4 pt-4 pb-1">ポスト</h3>
            {searchPosts.length === 0
              ? <Empty title={`「${searchQ}」の検索結果はありません`} sub="別のキーワードで検索してみてください。" />
              : searchPosts.map((p) => renderPost(p))}
          </>
        )}
      </>
    );
  } else if (view.type === "notifications") {
    const label = { like: "あなたのポストをいいねしました", repost: "あなたのポストをリポストしました",
      reply: "あなたのポストに返信しました", follow: "あなたをフォローしました", mention: "あなたにメンションしました" };
    const icon = { like: <Heart className="w-7 h-7 text-pink-500 fill-pink-500" />,
      repost: <Repeat2 className="w-7 h-7 text-emerald-400" />,
      reply: <MessageCircle className="w-7 h-7 text-emerald-400" />,
      follow: <User className="w-7 h-7 text-emerald-400" />,
      mention: <Bell className="w-7 h-7 text-emerald-400" /> };
    center = (
      <>
        <Header title="通知" />
        {notifications.length === 0
          ? <Empty title="まだ通知はありません" sub="いいねやフォローがあると、ここに表示されます。" />
          : notifications.map((n) => {
              const from = usersById[n.fromUid];
              return (
                <button key={n.id}
                  onClick={() => n.postId ? goPost(n.postId) : goProfile(n.fromUid)}
                  className={`w-full text-left px-4 py-3 border-b border-zinc-800 hover:bg-white/[0.02] flex gap-3 ${n.read ? "" : "bg-emerald-500/[0.04]"}`}>
                  <div className="w-8 flex justify-end shrink-0">{icon[n.type] || icon.mention}</div>
                  <div className="min-w-0">
                    <Avatar user={from} size="w-8 h-8" text="text-sm" />
                    <p className="mt-1 text-[15px]">
                      <span className="font-bold">{from?.displayName || "名無し"}</span>
                      <span className="text-zinc-400"> さんが{label[n.type] || "アクションしました"}</span>
                      <span className="text-zinc-500"> · {relTime(n)}</span>
                    </p>
                    {n.text && <p className="text-zinc-500 truncate">{n.text}</p>}
                  </div>
                  {!n.read && <span className="ml-auto w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0 mt-2" />}
                </button>
              );
            })}
      </>
    );
  } else if (view.type === "bookmarks") {
    center = (
      <>
        <Header title="ブックマーク" sub={`@${myProfile.handle || "railfan"}`} />
        {bookmarkPosts.length === 0
          ? <Empty title="ポストを保存しよう" sub="ブックマークした投稿は、ここでいつでも見返せます。" />
          : bookmarkPosts.map((p) => renderPost(p))}
      </>
    );
  } else if (view.type === "post") {
    center = (
      <>
        <Header title="ポスト" onBack={() => setView({ type: "home" })} />
        {!detailPost
          ? <Empty title="投稿が見つかりません" sub="削除されたか、まだ読み込まれていない可能性があります。" />
          : (
            <>
              {renderPost(detailPost, true)}
              <Composer me={user} profile={myProfile} replyToId={detailPost.id}
                placeholder="返信をポスト" compact
                onPosted={(newId) => notify(detailPost.authorId, "reply", newId, "")} />
              <div className="border-t border-zinc-800">
                {detailReplies.length === 0
                  ? <Empty title="まだ返信はありません" sub="最初の返信をしてみよう。" />
                  : detailReplies.map((p) => renderPost(p))}
              </div>
            </>
          )}
      </>
    );
  } else if (view.type === "profile") {
    center = (
      <ProfileView uid={view.uid} me={user} profile={profile} users={users} usersById={usersById}
        posts={posts} renderPost={renderPost} onBack={() => setView({ type: "home" })}
        onFollow={onFollow} onEdit={() => setEditOpen(true)} onLogout={confirmLogout}
        onMessage={(uid) => setView({ type: "messages", dmUid: uid })} />
    );
  } else if (view.type === "messages") {
    center = (
      <DmView me={user} profile={myProfile} users={users} usersById={usersById}
        dmMessages={dmMessages} initialUid={view.dmUid || null}
        onOpenProfile={goProfile} setError={setError} />
    );
  } else if (view.type === "spaces") {
    center = (
      <SpacesView me={user} profile={myProfile} users={users} tick={tick}
        onOpenProfile={goProfile} setError={setError} />
    );
  }

  return (
    <div className="min-h-full bg-black text-white">
      <div className="mx-auto max-w-[1265px] flex justify-center">
        {/* 左ナビ */}
        <header className="hidden sm:flex flex-col w-[72px] lg:w-[275px] shrink-0 h-screen sticky top-0 px-2 lg:px-4 py-1">
          <button onClick={() => setView({ type: "home" })} aria-label="RailCordホーム"
            className="w-12 h-12 rounded-full flex items-center justify-center hover:bg-emerald-500/10 self-center lg:self-start">
            <TrainFront className="w-8 h-8 text-emerald-400" />
          </button>
          <nav className="mt-1 space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              return (
                <button key={item.type} onClick={() => navTo(item)}
                  className="flex items-center gap-5 p-3 rounded-full hover:bg-white/10 w-fit lg:w-auto lg:pr-7">
                  <span className="relative">
                    <Icon className={`w-[26px] h-[26px] ${active ? "stroke-[2.6]" : ""}`} />
                    {item.badge > 0 && (
                      <span className="absolute -top-1.5 -right-2 bg-emerald-500 text-white text-[11px] font-bold rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center">
                        {item.badge > 99 ? "99+" : item.badge}
                      </span>
                    )}
                  </span>
                  <span className={`hidden lg:inline text-xl ${active ? "font-extrabold" : ""}`}>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <button onClick={() => setComposeOpen(true)}
            className="mt-4 bg-emerald-500 hover:bg-emerald-400 text-white font-bold rounded-full h-[52px] w-[52px] lg:w-[90%] self-center lg:self-start flex items-center justify-center text-lg shadow-lg shadow-emerald-500/20">
            <Feather className="w-6 h-6 lg:hidden" />
            <span className="hidden lg:inline">ポストする</span>
          </button>
          <div className="mt-6 mb-3">
            <div className="flex items-center gap-3 p-3 rounded-full hover:bg-white/10">
              <Avatar user={myProfile} />
              <div className="hidden lg:block flex-1 min-w-0 text-left">
                <div className="flex items-center gap-1 font-bold truncate">
                  <span className="truncate">{myProfile.displayName || "名無し"}</span><OfficialBadge user={myProfile} />
                </div>
                <div className="text-zinc-500 text-sm truncate">@{myProfile.handle || "railfan"}</div>
              </div>
              <button onClick={confirmLogout} aria-label="ログアウト" title="ログアウト"
                className="hidden lg:block p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/10">
                <LogOut className="w-5 h-5" /></button>
            </div>
            <button onClick={confirmLogout} aria-label="ログアウト" title="ログアウト"
              className="lg:hidden mx-auto mt-1 p-2.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 flex">
              <LogOut className="w-5 h-5" /></button>
          </div>
        </header>

        {/* 中央カラム */}
        <main className="w-full max-w-[600px] min-w-0 border-x border-zinc-800 min-h-screen pb-20 sm:pb-0">
          {/* スマホ用トップバー */}
          <div className="sm:hidden sticky top-0 z-30 bg-black/65 backdrop-blur-md flex items-center justify-between px-4 h-[53px] border-b border-zinc-800">
            <button onClick={() => setDrawerOpen(true)} aria-label="メニューを開く"><Avatar user={myProfile} size="w-8 h-8" text="text-sm" /></button>
            <TrainFront className="w-7 h-7 text-emerald-400" />
            <button onClick={() => setView({ type: "spaces" })} aria-label="スペース" className="p-2"><AudioLines className="w-6 h-6" /></button>
          </div>
          {error && (
            <div className="m-4 text-red-300 bg-red-950/60 border border-red-900 rounded-xl px-4 py-3 text-sm flex gap-2">
              <span className="flex-1">{error}</span>
              <button onClick={() => setError("")} aria-label="閉じる"><X className="w-4 h-4" /></button>
            </div>
          )}
          {center}
        </main>

        {/* 右サイドバー */}
        <aside className="hidden lg:block w-[350px] shrink-0 h-screen sticky top-0 overflow-y-auto px-6 py-3 space-y-4">
          <div className="flex items-center gap-3 bg-zinc-900 rounded-full px-4 py-2.5 focus-within:ring-1 ring-emerald-400 focus-within:bg-black">
            <Search className="w-5 h-5 text-zinc-500" />
            <input value={view.type === "search" ? searchQ : ""} placeholder="検索"
              onChange={(e) => { setSearchQ(e.target.value); setView({ type: "search" }); }}
              className="bg-transparent outline-none flex-1 placeholder:text-zinc-500" />
          </div>
          <section className="bg-zinc-900/60 rounded-2xl pt-3 overflow-hidden">
            <h3 className="font-extrabold text-xl px-4 pb-2">いまどうしてる？</h3>
            {trends.length === 0 && <p className="px-4 pb-4 text-zinc-500 text-sm">ハッシュタグ付きの投稿が増えると、ここにトレンドが表示されます。</p>}
            {trends.map(([tag, n]) => (
              <button key={tag} onClick={() => goSearch(tag)} className="w-full text-left px-4 py-2.5 hover:bg-white/[0.03]">
                <div className="text-zinc-500 text-[13px]">鉄道 · トレンド</div>
                <div className="font-bold">{tag}</div>
                <div className="text-zinc-500 text-[13px]">{n}件のポスト</div>
              </button>
            ))}
            <div className="pb-2" />
          </section>
          <section className="bg-zinc-900/60 rounded-2xl pt-3 overflow-hidden">
            <h3 className="font-extrabold text-xl px-4 pb-1">おすすめユーザー</h3>
            {recommended.length === 0 && <p className="px-4 pb-4 text-zinc-500 text-sm">おすすめはまだありません。</p>}
            {recommended.map((u) => (
              <UserRow key={u.id} user={u} me={user} profile={profile} onOpen={goProfile} onFollow={onFollow} />
            ))}
            <div className="pb-2" />
          </section>
          <p className="text-zinc-600 text-[13px] px-2">RailCord — 鉄道ファンのSNS</p>
        </aside>
      </div>

      {/* スマホ下部ナビ＋投稿ボタン */}
      <button onClick={() => setComposeOpen(true)} aria-label="ポストする"
        className="sm:hidden fixed bottom-20 right-4 z-40 w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 flex items-center justify-center shadow-xl shadow-emerald-500/30">
        <Feather className="w-6 h-6" />
      </button>
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-black/85 backdrop-blur-md border-t border-zinc-800 flex justify-around py-2">
        {navItems.filter((i) => ["home", "search", "notifications", "messages"].includes(i.type)).map((item) => {
          const Icon = item.icon;
          return (
            <button key={item.type} onClick={() => navTo(item)} aria-label={item.label} className="relative p-2">
              <Icon className={`w-7 h-7 ${isActive(item) ? "stroke-[2.6]" : ""}`} />
              {item.badge > 0 && (
                <span className="absolute top-0 right-0 bg-emerald-500 text-white text-[11px] font-bold rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center">
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* スマホ用ドロワー（トップバーのアバターから開く） */}
      {drawerOpen && (
        <div className="sm:hidden fixed inset-0 z-50">
          <button aria-label="メニューを閉じる" onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-black/60 w-full h-full cursor-default" />
          <div className="absolute inset-y-0 left-0 w-[280px] max-w-[85vw] bg-black border-r border-zinc-800 flex flex-col overflow-y-auto">
            <div className="flex items-start justify-between px-4 pt-4">
              <button onClick={() => { setDrawerOpen(false); goProfile(user.uid); }} aria-label="プロフィール">
                <Avatar user={myProfile} size="w-12 h-12" text="text-lg" />
              </button>
              <button onClick={() => setDrawerOpen(false)} aria-label="閉じる"
                className="p-2 -mr-2 rounded-full hover:bg-white/10"><X className="w-5 h-5" /></button>
            </div>
            <div className="px-4 mt-2">
              <div className="flex items-center gap-1 font-extrabold text-lg min-w-0">
                <span className="truncate">{myProfile.displayName || "名無し"}</span><OfficialBadge user={myProfile} />
              </div>
              <div className="text-zinc-500 text-sm">@{myProfile.handle || "railfan"}</div>
              <div className="flex gap-4 mt-3 text-sm">
                <span><strong>{myProfile.following?.length || 0}</strong> <span className="text-zinc-500">フォロー中</span></span>
                <span><strong>{myProfile.followers?.length || 0}</strong> <span className="text-zinc-500">フォロワー</span></span>
              </div>
            </div>
            <nav className="mt-4 border-t border-zinc-800 py-2">
              {[
                { label: "プロフィール", icon: User, go: () => goProfile(user.uid) },
                { label: "ブックマーク", icon: Bookmark, go: () => setView({ type: "bookmarks" }) },
                { label: "スペース", icon: AudioLines, go: () => setView({ type: "spaces" }) },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button key={item.label} onClick={() => { setDrawerOpen(false); item.go(); }}
                    className="w-full flex items-center gap-5 px-4 py-3.5 text-lg font-bold hover:bg-white/[0.04] text-left">
                    <Icon className="w-6 h-6" />{item.label}
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-zinc-800 py-2">
              <button onClick={confirmLogout}
                className="w-full flex items-center gap-5 px-4 py-3.5 text-lg font-bold text-red-400 hover:bg-red-500/10 text-left">
                <LogOut className="w-6 h-6" />ログアウト
              </button>
            </div>
          </div>
        </div>
      )}

      {composeOpen && (
        <div className="fixed inset-0 z-50 bg-emerald-950/30 flex items-start justify-center p-0 sm:p-4" onClick={() => setComposeOpen(false)}>
          <div className="w-full max-w-[600px] bg-black sm:rounded-2xl border border-zinc-800 mt-0 sm:mt-12 p-2"
            onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setComposeOpen(false)} aria-label="閉じる" className="p-2 rounded-full hover:bg-white/10">
              <X className="w-5 h-5" /></button>
            <Composer me={user} profile={myProfile} autoFocus onPosted={() => { setComposeOpen(false); setView({ type: "home" }); }} />
          </div>
        </div>
      )}
      {editOpen && (
        <EditProfileModal me={user} profile={myProfile} onClose={() => setEditOpen(false)}
          onSaved={() => { setEditOpen(false); setToast("プロフィールを保存しました"); }} />
      )}
      {toast && (
        <div className="fixed bottom-24 sm:bottom-8 left-1/2 -translate-x-1/2 z-50 bg-emerald-500 text-white font-medium rounded-xl px-5 py-3 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}

function ProfileView({ uid, me, profile, users, usersById, posts, renderPost, onBack, onFollow, onEdit, onMessage, onLogout }) {
  const [tab, setTab] = useState("posts");
  const target = usersById[uid] || (uid === me.uid ? profile : null);
  if (!target) {
    return (<><Header title="プロフィール" onBack={onBack} />
      <Empty title="ユーザーが見つかりません" sub="まだ読み込まれていないか、存在しないユーザーです。" /></>);
  }
  const mine = posts.filter((p) => p.authorId === uid);
  const tabPosts = tab === "posts" ? mine.filter((p) => !p.replyToId)
    : tab === "replies" ? mine.filter((p) => p.replyToId)
    : tab === "media" ? mine.filter((p) => p.imageDataUrl)
    : posts.filter((p) => (p.likes || []).includes(uid));
  const postCount = mine.filter((p) => !p.replyToId).length;
  return (
    <>
      <Header title={target.displayName || "名無し"} sub={`${postCount}件のポスト`} onBack={onBack} />
      <div className="relative h-[140px] sm:h-[200px] bg-gradient-to-r from-emerald-900 via-emerald-700 to-teal-600 overflow-hidden">
        {target.bannerURL && (
          <img src={target.bannerURL} alt="" className="absolute inset-0 w-full h-full object-cover" />
        )}
      </div>
      <div className="px-4">
        <div className="flex items-end justify-between -mt-10 sm:-mt-14">
          <div className="rounded-full border-4 border-black">
            <Avatar user={target} size="w-20 h-20 sm:w-32 sm:h-32" text="text-4xl" />
          </div>
          {uid === me.uid ? (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button onClick={onEdit} className="border border-zinc-700 font-bold rounded-full px-2.5 sm:px-4 py-1.5 text-[13px] sm:text-base hover:bg-white/10 whitespace-nowrap">
                プロフィールを編集
              </button>
              <button onClick={onLogout} aria-label="ログアウト" title="ログアウト"
                className="border border-zinc-700 font-bold rounded-full px-2.5 sm:px-4 py-1.5 text-[13px] sm:text-base text-red-400 hover:bg-red-500/10 flex items-center gap-1.5 whitespace-nowrap">
                <LogOut className="w-4 h-4" />ログアウト
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button onClick={() => onMessage(uid)} aria-label="メッセージ" title="メッセージ"
                className="border border-zinc-700 rounded-full p-2 hover:bg-white/10"><Mail className="w-5 h-5" /></button>
              <FollowButton me={me} profile={profile} target={target} onFollow={onFollow} />
            </div>
          )}
        </div>
        <div className="mt-2 flex items-center gap-1">
          <h3 className="font-extrabold text-xl">{target.displayName || "名無し"}</h3>
          <OfficialBadge user={target} />
        </div>
        <div className="text-zinc-500">@{target.handle || "railfan"}</div>
        {target.bio && <p className="mt-3 whitespace-pre-wrap break-words">{target.bio}</p>}
        <div className="flex items-center gap-1.5 text-zinc-500 text-sm mt-3">
          <CalendarDays className="w-4 h-4" />
          <span>{fmtDate(target.createdAt) ? `${fmtDate(target.createdAt)}からRailCordを利用しています` : "RailCordを利用しています"}</span>
        </div>
        <div className="flex gap-5 mt-3 text-sm">
          <span><strong>{target.following?.length || 0}</strong> <span className="text-zinc-500">フォロー中</span></span>
          <span><strong>{target.followers?.length || 0}</strong> <span className="text-zinc-500">フォロワー</span></span>
        </div>
      </div>
      <div className="flex border-b border-zinc-800 mt-4">
        {[["posts", "ポスト"], ["replies", "返信"], ["media", "メディア"], ["likes", "いいね"]].map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)} className="flex-1 py-3.5 hover:bg-white/[0.03] relative">
            <span className={tab === key ? "font-extrabold" : "text-zinc-500 font-medium"}>{label}</span>
            {tab === key && <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-14 h-1 rounded-full bg-emerald-400" />}
          </button>
        ))}
      </div>
      {tabPosts.length === 0
        ? <Empty title="まだ何もありません" sub="投稿が増えると、ここに表示されます。" />
        : tabPosts.map((p) => renderPost(p))}
    </>
  );
}

function EditProfileModal({ me, profile, onClose, onSaved }) {
  const [name, setName] = useState(profile.displayName || "");
  const [handle, setHandle] = useState(profile.handle || "");
  const [bio, setBio] = useState(profile.bio || "");
  const [photo, setPhoto] = useState(profile.photoURL || "");
  const [banner, setBanner] = useState(profile.bannerURL || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [imageBusy, setImageBusy] = useState(""); // "avatar" | "banner" | ""
  const avatarFileRef = useRef(null);
  const bannerFileRef = useRef(null);
  async function pickProfileImage(file, kind) {
    if (!file) return;
    setError(""); setImageBusy(kind);
    try {
      if (kind === "avatar") setPhoto(await compressAvatarImage(file));
      else setBanner(await compressBannerImage(file));
    } catch (e) { setError(e.message); }
    finally { setImageBusy(""); }
  }
  async function save() {
    const h = handle.trim().toLowerCase();
    if (!name.trim()) { setError("表示名を入力してください。"); return; }
    if (!/^[a-z0-9_]{1,15}$/.test(h)) { setError("ハンドルは英数字と_（アンダーバー）で15文字以内にしてください。"); return; }
    setBusy(true); setError("");
    try {
      if (h !== (profile.handle || "")) {
        const snap = await getDocs(query(collection(db, "users"), where("handle", "==", h)));
        if (snap.docs.some((d) => d.id !== me.uid)) {
          setError("このハンドルは既に使われています。別のハンドルにしてください。");
          setBusy(false); return;
        }
      }
      await updateDoc(doc(db, "users", me.uid), {
        displayName: name.trim(), handle: h, bio: bio.trim().slice(0, 160),
        photoURL: photo, bannerURL: banner,
      });
      if (auth.currentUser) updateProfile(auth.currentUser, { displayName: name.trim() }).catch(() => {});
      onSaved();
    } catch (e) { setError(`保存に失敗しました: ${e.message}`); }
    finally { setBusy(false); }
  }
  const inputCls = "w-full bg-black border border-zinc-700 rounded-md px-3 py-3 outline-none focus:border-emerald-400 placeholder:text-zinc-500";
  return (
    <div className="fixed inset-0 z-50 bg-emerald-950/30 flex items-start justify-center sm:p-4" onClick={onClose}>
      <div className="w-full max-w-[600px] bg-black sm:rounded-2xl border border-zinc-800 sm:mt-12 max-h-[95vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-6 px-4 h-[53px]">
          <button onClick={onClose} aria-label="閉じる" className="p-2 -ml-2 rounded-full hover:bg-white/10"><X className="w-5 h-5" /></button>
          <h3 className="font-extrabold text-xl flex-1">プロフィールを編集</h3>
          <button disabled={busy || !!imageBusy} onClick={save}
            className="bg-white text-black font-bold rounded-full px-4 py-1.5 disabled:opacity-50">
            {busy ? "保存中…" : imageBusy ? "画像処理中…" : "保存"}
          </button>
        </div>
        <div className="relative h-[120px] bg-gradient-to-r from-emerald-900 via-emerald-700 to-teal-600 overflow-hidden">
          {banner && <img src={banner} alt="" className="absolute inset-0 w-full h-full object-cover" />}
          <div className="absolute inset-0 bg-black/30 flex items-center justify-center gap-3">
            <button type="button" disabled={!!imageBusy} onClick={() => bannerFileRef.current?.click()}
              aria-label="バナー画像を変更" title="バナー画像を変更"
              className="p-2.5 rounded-full bg-black/60 hover:bg-black/80 disabled:opacity-50">
              <Camera className="w-5 h-5" /></button>
            {banner && (
              <button type="button" disabled={!!imageBusy} onClick={() => setBanner("")}
                aria-label="バナー画像を削除" title="バナー画像を削除"
                className="p-2.5 rounded-full bg-black/60 hover:bg-black/80 disabled:opacity-50">
                <X className="w-5 h-5" /></button>
            )}
          </div>
          <input ref={bannerFileRef} type="file" accept="image/*" className="hidden"
            onChange={(e) => { pickProfileImage(e.target.files?.[0], "banner"); e.target.value = ""; }} />
        </div>
        <div className="px-4 pb-6">
          <div className="-mt-10 mb-4 flex items-end gap-3">
            <div className="relative rounded-full border-4 border-black w-fit">
              <Avatar user={{ ...profile, photoURL: photo }} size="w-20 h-20" text="text-3xl" />
              <button type="button" disabled={!!imageBusy} onClick={() => avatarFileRef.current?.click()}
                aria-label="アイコン画像を変更" title="アイコン画像を変更"
                className="absolute inset-0 rounded-full bg-black/40 hover:bg-black/55 flex items-center justify-center disabled:opacity-50">
                <Camera className="w-6 h-6" /></button>
              <input ref={avatarFileRef} type="file" accept="image/*" className="hidden"
                onChange={(e) => { pickProfileImage(e.target.files?.[0], "avatar"); e.target.value = ""; }} />
            </div>
            {photo && (
              <button type="button" disabled={!!imageBusy} onClick={() => setPhoto("")}
                className="text-sm text-red-400 hover:underline disabled:opacity-50 pb-1">
                アイコンを削除
              </button>
            )}
          </div>
          <p className="text-zinc-500 text-[13px] -mt-1 mb-4">
            アイコンとバナーは中央で切り取って縮小されます。「保存」を押すと反映されます。
          </p>
          <div className="space-y-4">
            <label className="block">
              <span className="text-zinc-500 text-sm">名前</span>
              <input className={inputCls} value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="block">
              <span className="text-zinc-500 text-sm">ハンドル（@なし、英数字と_）</span>
              <input className={inputCls} value={handle} maxLength={15} onChange={(e) => setHandle(e.target.value)} />
            </label>
            <label className="block">
              <span className="text-zinc-500 text-sm">自己紹介（160文字まで）</span>
              <textarea className={`${inputCls} resize-none`} rows={3} value={bio} maxLength={160}
                placeholder="好きな路線・車両を書いてみよう" onChange={(e) => setBio(e.target.value)} />
            </label>
            {error && <p className="text-red-300 bg-red-950/60 border border-red-900 rounded-lg px-3 py-2 text-sm">{error}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function DmView({ me, profile, users, usersById, dmMessages, initialUid, onOpenProfile, setError }) {
  const [selected, setSelected] = useState(initialUid);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef(null);
  useEffect(() => { if (initialUid) setSelected(initialUid); }, [initialUid]);

  const conversations = useMemo(() => {
    const map = {};
    for (const m of dmMessages) {
      const other = (m.participants || []).find((x) => x !== me.uid);
      if (!other) continue;
      if (!map[other] || (tsMillis(m.createdAt) || m.clientCreatedAt || 0) >
          (tsMillis(map[other].createdAt) || map[other].clientCreatedAt || 0)) map[other] = m;
    }
    return Object.entries(map)
      .map(([uid, last]) => ({ uid, last }))
      .sort((a, b) => (tsMillis(b.last.createdAt) || b.last.clientCreatedAt || 0) -
                       (tsMillis(a.last.createdAt) || a.last.clientCreatedAt || 0));
  }, [dmMessages, me.uid]);
  const thread = selected
    ? dmMessages.filter((m) => (m.participants || []).includes(selected))
    : [];
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [thread.length, selected]);

  async function send() {
    const text = draft.trim();
    if (!text || !selected || busy) return;
    setBusy(true);
    const participants = [me.uid, selected].sort();
    const conversationId = participants.join("_");
    try {
      await setDoc(doc(db, "dmConversations", conversationId), {
        participants, lastMessage: text.slice(0, 100),
        updatedAt: serverTimestamp(), clientUpdatedAt: Date.now(),
      }, { merge: true });
      await addDoc(collection(db, "dmMessages"), {
        conversationId, participants, senderId: me.uid, text,
        createdAt: serverTimestamp(), clientCreatedAt: Date.now(),
      });
      setDraft("");
    } catch (e) { setError(`メッセージの送信に失敗しました: ${e.message}`); }
    finally { setBusy(false); }
  }

  if (!selected) {
    const others = users.filter((u) => u.id !== me.uid);
    return (
      <>
        <Header title="メッセージ" />
        {conversations.length > 0 && <h3 className="font-extrabold text-lg px-4 pt-4 pb-1">会話</h3>}
        {conversations.map(({ uid, last }) => {
          const u = usersById[uid];
          return (
            <button key={uid} onClick={() => setSelected(uid)}
              className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/[0.03] text-left">
              <Avatar user={u} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1">
                  <span className="font-bold truncate">{u?.displayName || "名無し"}</span><OfficialBadge user={u} />
                  <span className="text-zinc-500 text-sm truncate">@{u?.handle || "railfan"} · {relTime(last)}</span>
                </div>
                <div className="text-zinc-500 truncate text-[15px]">
                  {last.senderId === me.uid ? "あなた: " : ""}{last.text}
                </div>
              </div>
            </button>
          );
        })}
        <h3 className="font-extrabold text-lg px-4 pt-5 pb-1">新しいメッセージ</h3>
        {others.length === 0
          ? <Empty title="まだ他のユーザーはいません" sub="友達が参加したら、ここからメッセージを送れます。" />
          : others.map((u) => (
              <button key={u.id} onClick={() => setSelected(u.id)}
                className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/[0.03] text-left">
                <Avatar user={u} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1 font-bold truncate">
                    <span className="truncate">{u.displayName || "名無し"}</span><OfficialBadge user={u} />
                  </div>
                  <div className="text-zinc-500 text-sm truncate">@{u.handle || "railfan"}</div>
                </div>
              </button>
            ))}
      </>
    );
  }
  const other = usersById[selected];
  return (
    <div className="flex flex-col min-h-[calc(100vh-53px)] sm:min-h-screen">
      <Header title={other?.displayName || "名無し"} sub={`@${other?.handle || "railfan"}`}
        onBack={() => setSelected(null)} />
      <button onClick={() => onOpenProfile(selected)} className="flex flex-col items-center py-6 px-4 hover:bg-white/[0.02] border-b border-zinc-800">
        <Avatar user={other} size="w-16 h-16" text="text-2xl" />
        <span className="font-extrabold mt-2 flex items-center gap-1">{other?.displayName || "名無し"}<OfficialBadge user={other} /></span>
        <span className="text-zinc-500 text-sm">@{other?.handle || "railfan"}</span>
        {other?.bio && <span className="text-sm mt-1">{other.bio}</span>}
      </button>
      <div className="flex-1 px-4 py-4 space-y-1.5">
        {thread.length === 0 && <Empty title="会話を始めよう" sub="最初のメッセージを送ってみてください。" />}
        {thread.map((m) => {
          const mine = m.senderId === me.uid;
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[75%] px-4 py-2.5 text-[15px] whitespace-pre-wrap break-words ${
                mine ? "bg-emerald-500 text-white rounded-3xl rounded-br-md"
                     : "bg-zinc-800 text-white rounded-3xl rounded-bl-md"}`}>
                {m.text}
                <div className={`text-[11px] mt-1 ${mine ? "text-emerald-100/80" : "text-zinc-500"}`}>{relTime(m)}</div>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>
      <div className="sticky bottom-16 sm:bottom-0 bg-black border-t border-zinc-800 p-3">
        <div className="flex items-center gap-2 bg-zinc-900 rounded-full px-4 py-1">
          <input value={draft} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) send(); }}
            placeholder="新しいメッセージを作成" className="flex-1 bg-transparent outline-none py-2 placeholder:text-zinc-500" />
          <button disabled={!draft.trim() || busy} onClick={send} aria-label="送信"
            className="p-2 rounded-full text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-40">
            <Send className="w-5 h-5" /></button>
        </div>
      </div>
    </div>
  );
}

function SpacesView({ me, profile, users, tick, onOpenProfile, setError }) {
  const [joined, setJoined] = useState(false);
  const [busy, setBusy] = useState(false);
  const present = users.filter((u) =>
    u.inSpace && (tsMillis(u.lastSeen) > tick - 3 * 60000 || u.id === me.uid && joined));
  async function toggleJoin() {
    setBusy(true);
    try {
      await updateDoc(doc(db, "users", me.uid), {
        inSpace: !joined, lastSeen: serverTimestamp(),
      });
      setJoined(!joined);
    } catch (e) { setError(`スペースへの参加に失敗しました: ${e.message}`); }
    finally { setBusy(false); }
  }
  useEffect(() => () => {
    // 画面を離れたら入室表示を消す（ベストエフォート）
    updateDoc(doc(db, "users", me.uid), { inSpace: false }).catch(() => {});
  }, [me.uid]);
  return (
    <>
      <Header title="スペース" sub="鉄道サウンドボード" />
      <div className="px-4 py-5">
        <div className="rounded-3xl bg-gradient-to-br from-emerald-800 via-emerald-900 to-black border border-emerald-800 p-5">
          <div className="flex items-center gap-2 text-emerald-300 font-bold">
            <AudioLines className="w-5 h-5" /> RailCordスペース
          </div>
          <h3 className="text-2xl font-extrabold mt-2">鉄道の音で集まろう</h3>
          <p className="text-zinc-300 text-sm mt-2 leading-relaxed">
            発車メロディやジョイント音を鳴らして楽しむ場所です。
            実際の音声通話ではありません。音は自分の端末だけで再生されます。
          </p>
          <button disabled={busy} onClick={toggleJoin}
            className={`mt-4 font-bold rounded-full px-6 py-2.5 disabled:opacity-50 ${
              joined ? "bg-white text-black hover:bg-zinc-200" : "bg-emerald-500 text-white hover:bg-emerald-400"}`}>
            {busy ? "処理中…" : joined ? "スペースを離れる" : "スペースに参加"}
          </button>
        </div>

        <h3 className="font-extrabold text-lg mt-7 mb-2">参加中（{present.length}人）</h3>
        {present.length === 0
          ? <p className="text-zinc-500 text-sm">まだ誰も参加していません。最初の一人になろう。</p>
          : (
            <div className="grid grid-cols-4 sm:grid-cols-5 gap-4">
              {present.map((u) => (
                <button key={u.id} onClick={() => onOpenProfile(u.id)} className="flex flex-col items-center gap-1.5">
                  <span className="rounded-full ring-2 ring-emerald-400 ring-offset-2 ring-offset-black">
                    <Avatar user={u} size="w-14 h-14" text="text-xl" />
                  </span>
                  <span className="text-[13px] font-bold truncate w-full text-center">{u.displayName || "名無し"}</span>
                  <span className="text-zinc-500 text-[12px] truncate w-full text-center">@{u.handle || "railfan"}</span>
                </button>
              ))}
            </div>
          )}

        <h3 className="font-extrabold text-lg mt-8 mb-3">鉄道サウンドボード</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {SOUNDS.map((s) => (
            <button key={s.id} onClick={() => { try { s.play(); } catch { setError("音を再生できませんでした。ブラウザの設定を確認してください。"); } }}
              className="border border-zinc-800 hover:border-emerald-500 hover:bg-emerald-500/10 rounded-2xl py-5 px-3 font-bold transition-colors">
              <span className="text-2xl block mb-1.5">{s.emoji}</span>{s.label}
            </button>
          ))}
        </div>
        <p className="text-zinc-500 text-sm mt-5 leading-relaxed">
          音量に注意してください。スペースを離れるか別の画面に移ると、参加中表示は消えます。
        </p>
      </div>
    </>
  );
}
