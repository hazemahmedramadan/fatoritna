"""Vercel function for extracting receipt items with Gemini."""
from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler

from local_server import extract_receipt


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 4_500_000:
                return self.respond(413, {"error": "الصورة كبيرة على الخطة المجانية. جرّب صورة أصغر من 3 ميجابايت."})
            request = json.loads(self.rfile.read(length).decode("utf-8"))
            image = str(request.get("image") or "")
            mime_type = str(request.get("mime_type") or "image/jpeg")
            if mime_type not in {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"}:
                return self.respond(400, {"error": "صيغة الصورة غير مدعومة."})
            if not image:
                return self.respond(400, {"error": "الصورة غير موجودة."})
            return self.respond(200, extract_receipt(image, mime_type))
        except RuntimeError as exc:
            return self.respond(503, {"error": str(exc)})
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
            return self.respond(400, {"error": "تعذر قراءة الطلب. جرّب رفع الصورة مرة أخرى."})
        except Exception:
            return self.respond(500, {"error": "حدث خطأ أثناء تحليل الفاتورة."})

    def do_GET(self):
        return self.respond(405, {"error": "استخدم POST لتحليل صورة الفاتورة."})

    def respond(self, status, value):
        payload = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)
