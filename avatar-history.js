import { Canvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { MongoClient } from "mongodb";
import fs from "node:fs";
import path from "node:path";

const fontPath = path.resolve("font.ttf");
if (fs.existsSync(fontPath)) {
  GlobalFonts.registerFromPath(fontPath, "HistoryFont");
}
const FONT = fs.existsSync(fontPath) ? "HistoryFont" : "sans-serif";

const MONGO_URI = process.env.MONGO_URI;
let clientPromise = null;
let collectionCache = null;

async function getCollection() {
  if (collectionCache) return collectionCache;
  if (!MONGO_URI) return null;

  if (!clientPromise) {
    const client = new MongoClient(MONGO_URI);
    clientPromise = client.connect();
  }

  const client = await clientPromise;
  const db = client.db();
  collectionCache = db.collection("avatar_history");
  await collectionCache.createIndex({ userId: 1 }, { unique: true });
  return collectionCache;
}

function normalizeUrl(url) {
  if (typeof url !== "string") return "";
  return url.trim();
}

export async function recordAvatarChange(userId, avatarUrl, timestamp = Date.now()) {
  const cleanUrl = normalizeUrl(avatarUrl);
  if (!userId || !cleanUrl) return;
  const col = await getCollection();
  if (!col) return;

  const doc = await col.findOne({ userId });
  const rawList = Array.isArray(doc?.entries) ? doc.entries : [];

  const cleaned = rawList
    .filter((e) => e && normalizeUrl(e.url) && typeof e.at === "number")
    .sort((a, b) => b.at - a.at);

  if (cleaned[0]?.url === cleanUrl) return;

  const deduped = [{ url: cleanUrl, at: Number(timestamp) || Date.now() }];
  for (const item of cleaned) {
    if (deduped[deduped.length - 1].url !== item.url) {
      deduped.push(item);
    }
    if (deduped.length >= 10) break;
  }

  await col.updateOne(
    { userId },
    { $set: { userId, entries: deduped } },
    { upsert: true }
  );
}

export async function getUserAvatarHistory(userId) {
  const col = await getCollection();
  if (!col) return [];

  const doc = await col.findOne({ userId });
  const rawList = Array.isArray(doc?.entries) ? doc.entries : [];
  return rawList
    .filter((e) => e && normalizeUrl(e.url) && typeof e.at === "number")
    .sort((a, b) => b.at - a.at);
}

export function formatRelativeTr(ms) {
  const diffSec = Math.max(1, Math.floor((Date.now() - ms) / 1000));
  const min = Math.floor(diffSec / 60);
  const hour = Math.floor(min / 60);
  const day = Math.floor(hour / 24);
  const week = Math.floor(day / 7);
  const month = Math.floor(day / 30);

  if (month >= 1) return `${month} ay önce`;
  if (week >= 1) return `${week} hf önce`;
  if (day >= 1) return `${day} gün önce`;
  if (hour >= 1) return `${hour} sa önce`;
  if (min >= 1) return `${min} dk önce`;
  return "Az önce";
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCircleClip(ctx, img, cx, cy, r) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
}

async function safeLoadImage(url, timeoutMs = 4500) {
  const cleanUrl = normalizeUrl(url);
  if (!cleanUrl) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(cleanUrl, { signal: controller.signal });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return await loadImage(buf);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function renderAvatarHistoryCard({
  username,
  userId,
  currentAvatarUrl,
  historyEntries,
}) {
  const W = 1220;
  const H = 560;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#18191c";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#202226";
  roundRect(ctx, 28, 28, W - 56, H - 56, 18);
  ctx.fill();
  ctx.strokeStyle = "#31343b";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#f3f4f6";
  ctx.font = `600 26px ${FONT}`;
  ctx.textAlign = "left";
  ctx.fillText("Avatar Geçmişi", 64, 82);

  const curCx = 195;
  const curCy = 290;
  const curR = 92;

  ctx.fillStyle = "#5865f2";
  roundRect(ctx, curCx - 74, 130, 148, 38, 10);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 18px ${FONT}`;
  ctx.textAlign = "center";
  ctx.fillText("GÜNCEL PP", curCx, 155);

  const glow = ctx.createRadialGradient(
    curCx,
    curCy,
    curR - 8,
    curCx,
    curCy,
    curR + 22
  );
  glow.addColorStop(0, "rgba(124, 58, 237, 0.55)");
  glow.addColorStop(1, "rgba(124, 58, 237, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(curCx, curCy, curR + 22, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = 5;
  ctx.strokeStyle = "#8b5cf6";
  ctx.beginPath();
  ctx.arc(curCx, curCy, curR + 5, 0, Math.PI * 2);
  ctx.stroke();

  const curImg = await safeLoadImage(currentAvatarUrl);
  if (curImg) {
    drawCircleClip(ctx, curImg, curCx, curCy, curR);
  } else {
    ctx.fillStyle = "#2f3136";
    ctx.beginPath();
    ctx.arc(curCx, curCy, curR, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#16a34a";
  ctx.beginPath();
  ctx.arc(curCx + 68, curCy + 64, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#202226";
  ctx.stroke();

  ctx.fillStyle = "#d1d5db";
  ctx.font = `500 22px ${FONT}`;
  ctx.textAlign = "center";
  ctx.fillText("Şu anki profil resmi", curCx, 434);

  const cleanCurrent = normalizeUrl(currentAvatarUrl);
  const filteredHistory = (Array.isArray(historyEntries) ? historyEntries : [])
    .filter((e) => e && normalizeUrl(e.url) && e.url !== cleanCurrent)
    .sort((a, b) => (b.at || 0) - (a.at || 0));

  const items = filteredHistory.slice(0, 5);
  const startX = 415;
  const gap = 156;
  const r = 46;
  const cy = 290;

  for (let i = 0; i < 5; i++) {
    const cx = startX + i * gap;
    const prevX = i === 0 ? curCx + curR + 10 : startX + (i - 1) * gap + r + 8;
    const lineEndX = cx - r - 8;

    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = "#4b5563";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(prevX, cy);
    ctx.lineTo(lineEndX, cy);
    ctx.stroke();
    ctx.restore();

    const entry = items[i];
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#3f444e";
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
    ctx.stroke();

    const img = entry ? await safeLoadImage(entry.url) : null;
    if (img) {
      drawCircleClip(ctx, img, cx, cy, r);
    } else {
      ctx.fillStyle = "#26282d";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#6b7280";
      ctx.font = `600 22px ${FONT}`;
      ctx.textAlign = "center";
      ctx.fillText(entry ? "!" : "—", cx, cy - 4);
    }

    ctx.fillStyle = "rgba(17, 24, 39, 0.88)";
    roundRect(ctx, cx - 26, cy + 16, 52, 28, 8);
    ctx.fill();
    ctx.fillStyle = "#f9fafb";
    ctx.font = `700 17px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(`#${i + 1}`, cx, cy + 36);

    ctx.fillStyle = "#9ca3af";
    ctx.font = `500 19px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(
      entry?.at ? formatRelativeTr(entry.at) : "Kayıt yok",
      cx,
      415,
      gap - 14
    );
  }

  ctx.fillStyle = "#9ca3af";
  ctx.font = `500 19px ${FONT}`;
  ctx.textAlign = "left";
  const timeStr = new Date().toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  ctx.fillText(
    `Avatar Geçmişi · ${username} (${userId}) · Bugün, ${timeStr}`,
    64,
    502
  );

  return canvas.toBuffer("image/png");
}
