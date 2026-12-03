import { put } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { requireAdmin } from "./_lib/auth.js";

// Client already downscales/compresses to ~1.5MB before sending; this is a
// hard server-side ceiling so a modified client can't push large files to
// Blob storage and drive up storage/bandwidth cost.
const MAX_BYTES = 3 * 1024 * 1024;
const DATA_URL_PATTERN = /^data:image\/[a-zA-Z0-9+.-]+;base64,(.+)$/;

// Whitelist of image formats. The type is read from the file's signature, not
// from what the client claims, so SVG or a renamed file can't get through.
export function detectImageType(buffer) {
  const head = buffer.subarray(0, 12).toString("latin1");
  if (head.startsWith("\xFF\xD8\xFF")) return { ext: "jpg", mimeType: "image/jpeg" };
  if (head.startsWith("\x89PNG\r\n\x1A\n")) return { ext: "png", mimeType: "image/png" };
  if (head.startsWith("GIF87a") || head.startsWith("GIF89a")) return { ext: "gif", mimeType: "image/gif" };
  if (head.startsWith("RIFF") && head.slice(8) === "WEBP") return { ext: "webp", mimeType: "image/webp" };
  return null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const { dataUrl } = req.body ?? {};
  const match = typeof dataUrl === "string" ? dataUrl.match(DATA_URL_PATTERN) : null;
  if (!match) {
    return res.status(400).json({ message: "이미지 데이터가 올바르지 않습니다." });
  }

  const buffer = Buffer.from(match[1], "base64");
  if (buffer.length > MAX_BYTES) {
    return res.status(413).json({ message: "이미지 용량이 너무 큽니다 (최대 3MB)." });
  }

  const type = detectImageType(buffer);
  if (!type) {
    return res.status(400).json({ message: "JPG, PNG, GIF, WEBP 이미지만 업로드할 수 있습니다." });
  }

  try {
    const blob = await put(`post-images/${randomUUID()}.${type.ext}`, buffer, {
      access: "public",
      contentType: type.mimeType,
    });
    return res.status(200).json({ url: blob.url });
  } catch (error) {
    console.error("upload-image error:", error);
    return res.status(500).json({ message: "이미지 업로드 중 오류가 발생했습니다." });
  }
}
