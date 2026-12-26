// Compteur de visites maison, côté site public (lecture : subscribeToVisits
// dans lib/firebase.ts, côté admin).
//
// À part de lib/firebase.ts, qui embarque la connexion Google, le stockage et
// la base en temps réel : chaque visiteur téléchargeait tout ça (près de
// 400 Ko) pour écrire une seule ligne. Ici, la version « lite » de Firestore,
// chargée une fois la page affichée.
import { apresChargement } from "@/lib/apresChargement";

function detectTrafficSource(): string {
  const utm = new URLSearchParams(window.location.search).get("utm_source")?.toLowerCase();
  if (utm) {
    if (utm.includes("instagram")) return "Instagram";
    if (utm.includes("google")) return "Google";
    if (utm.includes("facebook") || utm.includes("fb")) return "Facebook";
    if (utm.includes("linkedin")) return "LinkedIn";
    if (utm.includes("whatsapp")) return "WhatsApp";
    return utm.charAt(0).toUpperCase() + utm.slice(1);
  }
  const ref = document.referrer.toLowerCase();
  if (!ref) return "Direct";
  if (ref.includes("google.")) return "Google";
  if (ref.includes("bing.")) return "Bing";
  if (ref.includes("instagram.")) return "Instagram";
  if (ref.includes("facebook.") || ref.includes("fb.com")) return "Facebook";
  if (ref.includes("linkedin.") || ref.includes("lnkd.in")) return "LinkedIn";
  if (ref.includes("chatgpt.") || ref.includes("openai.")) return "ChatGPT";
  if (ref.includes("whatsapp.")) return "WhatsApp";
  return "Autre";
}

const envoyer = async (path: string, source: string) => {
  try {
    const [{ initializeApp, getApps, getApp }, { getFirestore, collection, addDoc, serverTimestamp }] =
      await Promise.all([import("firebase/app"), import("firebase/firestore/lite")]);
    const app = getApps().length
      ? getApp()
      : initializeApp({
          apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
          authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
          projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
          storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
          messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
          appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
        });
    await addDoc(collection(getFirestore(app), "visits"), { path, source, createdAt: serverTimestamp() });
  } catch (err) {
    console.warn("[logVisit]", err);
  }
};

/** Une visite par page et par session. */
export function logVisit(path: string): void {
  const key = `robi_visited:${path}`;
  if (sessionStorage.getItem(key)) return;
  sessionStorage.setItem(key, "1");
  // Lue tout de suite : l'adresse perd ses utm dès la première navigation.
  const source = detectTrafficSource();
  apresChargement(() => void envoyer(path, source));
}
