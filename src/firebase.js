// RailCord — Firebase 初期化
// GitHub Pages には環境変数がないため、設定はここに直接書く。
// firebaseConfig はウェブアプリに埋め込んで公開する前提の設定。
import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
} from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyC-yf30oUnM--7worRSMu8GzSJeoSIskwY",
  authDomain: "railcord.firebaseapp.com",
  projectId: "railcord",
  storageBucket: "railcord.firebasestorage.app",
  messagingSenderId: "625577090009",
  appId: "1:625577090009:web:8418e0c13e87b7f32517c8",
};

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app);
export const auth = getAuth(app);

// ログイン方法は Google と メールアドレス＋パスワード の2つ（2026-12-14決定）。
// 匿名ログインは使わない。
const googleProvider = new GoogleAuthProvider();

export function loginWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export function registerWithEmail(email, password) {
  return createUserWithEmailAndPassword(auth, email, password);
}

export function loginWithEmail(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

export function logout() {
  return signOut(auth);
}

export function watchAuth(callback) {
  return onAuthStateChanged(auth, callback);
}
