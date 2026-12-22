"use client";

import { formatRupees } from "@/app/data/referralTypes";
import { TICKET_COLORS, TICKET_HEIGHT, TICKET_PATH, TICKET_WIDTH } from "./ticketShape";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });
}

/**
 * Draws the referral ticket as a 1080 × 1350 PNG (Instagram / WhatsApp
 * friendly): dark MANGOSTA background, lime ticket, code and link.
 */
export async function createTicketImage(options: {
  code: string;
  friendDiscount: number;
  link: string;
}): Promise<Blob | null> {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  try {
    await Promise.all([
      document.fonts?.load("900 80px Archivo"),
      document.fonts?.load("500 30px 'JetBrains Mono'"),
    ]);
  } catch {
    // System fonts are fine as a fallback.
  }

  const mark = await loadImage("/images/mark-black.png").catch(() => null);
  const amount = formatRupees(options.friendDiscount);
  const display = "Archivo, 'Arial Black', sans-serif";
  const mono = "'JetBrains Mono', 'Courier New', monospace";

  // Background + lime glow
  ctx.fillStyle = "#0a0a0a";
  ctx.fillRect(0, 0, width, height);
  const glow = ctx.createRadialGradient(width / 2, height * 0.46, 40, width / 2, height * 0.46, width * 0.62);
  glow.addColorStop(0, "rgba(196,255,97,0.24)");
  glow.addColorStop(1, "rgba(196,255,97,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Ticket (drawn in its own 200 × 290 units, scaled up)
  const scale = 3.3;
  ctx.save();
  ctx.translate(width / 2, height * 0.455);
  ctx.rotate((-4 * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.translate(-TICKET_WIDTH / 2, -TICKET_HEIGHT / 2);

  const path = new Path2D(TICKET_PATH);
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 6;
  const paper = ctx.createRadialGradient(76, 80, 10, 76, 80, 240);
  paper.addColorStop(0, "#d9ff94");
  paper.addColorStop(0.55, TICKET_COLORS.paper);
  paper.addColorStop(1, TICKET_COLORS.paperShade);
  ctx.fillStyle = paper;
  ctx.fill(path);
  ctx.restore();

  ctx.save();
  ctx.clip(path);
  ctx.textBaseline = "alphabetic";

  // top row
  ctx.fillStyle = TICKET_COLORS.ink;
  ctx.font = `500 7.2px ${mono}`;
  ctx.textAlign = "left";
  ctx.fillText("MANGOSTA", 18, 26);
  ctx.textAlign = "right";
  ctx.fillText(`${amount} OFF`.toUpperCase(), 182, 26);

  // mongoose mark
  ctx.textAlign = "center";
  if (mark) {
    const markWidth = 150;
    const markHeight = (markWidth * mark.height) / mark.width;
    ctx.drawImage(mark, 100 - markWidth / 2, 106 - markHeight / 2, markWidth, markHeight);
  }

  // tear line
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = "rgba(10,10,10,0.35)";
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(20, 186);
  ctx.lineTo(180, 186);
  ctx.stroke();
  ctx.setLineDash([]);

  // message
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = TICKET_COLORS.inkSoft;
  ctx.font = `500 6.8px ${mono}`;
  ctx.fillText("MANGOSTA TICKET", 100, 205);
  ctx.fillStyle = TICKET_COLORS.ink;
  ctx.font = `900 15.2px ${display}`;
  ctx.fillText(`Hey friend, ${amount} off`, 100, 224);
  ctx.fillText("your first order.", 100, 240);

  // code pill
  ctx.font = `500 8.8px ${mono}`;
  const label = `CODE  ${options.code}`;
  const pillWidth = ctx.measureText(label).width + 18;
  const pillX = 100 - pillWidth / 2;
  ctx.fillStyle = TICKET_COLORS.ink;
  ctx.beginPath();
  ctx.roundRect(pillX, 249, pillWidth, 16, 8);
  ctx.fill();
  ctx.fillStyle = TICKET_COLORS.paper;
  ctx.fillText(label, 100, 260);
  ctx.restore();
  ctx.restore();

  // footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#f5f2ec";
  ctx.font = `900 46px ${display}`;
  ctx.fillText("MANGOSTA", width / 2, height - 150);
  ctx.fillStyle = "#8c8880";
  ctx.font = `500 26px ${mono}`;
  ctx.fillText(`Use code ${options.code} · ${options.link.replace(/^https?:\/\//, "")}`, width / 2, height - 100);

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}
