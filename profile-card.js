import { Canvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { UserFlags } from "discord.js";
import fs from "node:fs";
import path from "node:path";

const fontPath = path.resolve("font.ttf");
if (fs.existsSync(fontPath)) {
  GlobalFonts.registerFromPath(fontPath, "ProfileFont");
}
const FONT = fs.existsSync(fontPath) ? "ProfileFont" : "sans-serif";

const BADGE_MAP = [
  { flag: UserFlags.Staff, label: "Discord Staff", file: "staff.png", color: "#5865f2" },
  { flag: UserFlags.Partner, label: "Partner", file: "partner.png", color: "#5865f2" },
  { flag: UserFlags.Hypesquad, label: "HypeSquad", file: "hypesquad.png", color: "#f47fff" },
  { flag: UserFlags.BugHunterLevel1, label: "Bug Hunter", file: "bughunter-1.png", color: "#3ba55c" },
  { flag: UserFlags.BugHunterLevel2, label: "Bug Hunter+", file: "bughunter-2.png", color: "#faa61a" },
  { flag: UserFlags.CertifiedModerator, label: "Moderatör", file: "moderator.png", color: "#5865f2" },
  { flag: UserFlags.HypeSquadOnlineHouse1, label: "Bravery", file: "bravery.png", color: "#9c84ef" },
  { flag: UserFlags.HypeSquadOnlineHouse2, label: "Brilliance", file: "brilliance.png", color: "#f47fff" },
  { flag: UserFlags.HypeSquadOnlineHouse3, label: "Balance", file: "balance.png", color: "#45ddc0" },
  { flag: UserFlags.PremiumEarlySupporter, label: "Erken Destekçi", file: "early-supporter.png", color: "#f47fff" },
  { flag: UserFlags.VerifiedDeveloper, label: "Doğrulanmış Dev", file: "verified-dev.png", color: "#5865f2" },
  { flag: UserFlags.ActiveDeveloper, label: "Aktif Dev", file: "active-dev.png", color: "#248046" },
];

function getAccountAgeTr(createdTimestamp) {
  const diffDays = Math.max(1, Math.floor((Date.now() - createdTimestamp) / 86400000));
  const years = Math.floor(diffDays / 365);
  const months = Math.floor((diffDays % 365) / 30);
  if (years > 0) return `${years} yıl ${months} ay`;
  if (months > 0) return `${months} ay`;
  return `${diffDays} gün`;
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

async function safeLoadImage(url, timeoutMs = 6000) {
  if (!url) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return await loadImage(buf);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function renderProfileCard({ user, member }) {
  const freshUser = await user.client.users.fetch(user.id, { force: true });

  const W = 1200;
  const H = 620;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  // Dış arka plan
  ctx.fillStyle = "#18191c";
  ctx.fillRect(0, 0, W, H);

  // Kart gövdesi
  ctx.fillStyle = "#202226";
  roundRect(ctx, 32, 32, W - 64, H - 64, 24);
  ctx.fill();

  // Üst banner
  const bannerUrl = freshUser.bannerURL({ size: 1024, extension: "png" });
  const bannerImg = await safeLoadImage(bannerUrl);
  ctx.save();
  roundRect(ctx, 32, 32, W - 64, 210, 24);
  ctx.clip();
  if (bannerImg) {
    ctx.drawImage(bannerImg, 32, 32, W - 64, 210);
  } else {
    ctx.fillStyle = freshUser.hexAccentColor || "#5865f2";
    ctx.fillRect(32, 32, W - 64, 210);
  }
  ctx.restore();

  // Avatar (sunucu özel PP varsa onu, yoksa global PP'yi al)
  const avatarUrl =
    member?.displayAvatarURL({ size: 512, extension: "png" }) ||
    freshUser.displayAvatarURL({ size: 512, extension: "png" });
  const avatarImg = await safeLoadImage(avatarUrl);

  const avCx = 175;
  const avCy = 245;
  const avR = 88;

  ctx.fillStyle = "#202226";
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR + 10, 0, Math.PI * 2);
  ctx.fill();

  if (avatarImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(avCx, avCy, avR, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(avatarImg, avCx - avR, avCy - avR, avR * 2, avR * 2);
    ctx.restore();
  }

  // Kullanıcı adı ve ID
  ctx.fillStyle = "#f9fafb";
  ctx.font = `700 38px ${FONT}`;
  ctx.fillText(freshUser.globalName || freshUser.username, 295, 305);

  ctx.fillStyle = "#9ca3af";
  ctx.font = `500 22px ${FONT}`;
  ctx.fillText(`@${freshUser.username} · ID: ${freshUser.id}`, 295, 342);

  // Hesap yaşı & Boost kutusu
  const ageText = getAccountAgeTr(freshUser.createdTimestamp);
  const isBoosting = Boolean(member?.premiumSince);

  ctx.fillStyle = "#2b2d31";
  roundRect(ctx, 72, 385, 510, 150, 16);
  ctx.fill();

  ctx.fillStyle = "#d1d5db";
  ctx.font = `600 22px ${FONT}`;
  ctx.fillText("Hesap Bilgisi", 98, 425);

  ctx.fillStyle = "#9ca3af";
  ctx.font = `500 20px ${FONT}`;
  ctx.fillText(`Hesap Yaşı: ${ageText}`, 98, 466);
  ctx.fillText(
    `Sunucu Boost: ${isBoosting ? "Aktif" : "Yok"}`,
    98,
    504
  );

  // Rozet kutusu
  ctx.fillStyle = "#2b2d31";
  roundRect(ctx, 612, 385, 516, 150, 16);
  ctx.fill();

  ctx.fillStyle = "#d1d5db";
  ctx.font = `600 22px ${FONT}`;
  ctx.fillText("Rozetler", 638, 425);

  const flags = freshUser.flags;
  const activeBadges = BADGE_MAP.filter((b) => flags?.has(b.flag));

  if (activeBadges.length === 0) {
    ctx.fillStyle = "#9ca3af";
    ctx.font = `500 20px ${FONT}`;
    ctx.fillText("API'de görünen rozet yok", 638, 475);
  } else {
    let bx = 638;
    const by = 452;
    for (const badge of activeBadges.slice(0, 6)) {
      const iconPath = path.resolve("assets/badges", badge.file);
      if (fs.existsSync(iconPath)) {
        const icon = await loadImage(iconPath);
        ctx.drawImage(icon, bx, by, 34, 34);
        bx += 44;
      } else {
        ctx.fillStyle = badge.color;
        roundRect(ctx, bx, by, 128, 34, 8);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = `600 15px ${FONT}`;
        ctx.fillText(badge.label, bx + 10, by + 22);
        bx += 138;
      }
    }
  }

  return canvas.toBuffer("image/png");
}
