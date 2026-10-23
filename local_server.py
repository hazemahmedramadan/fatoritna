"""Local web host and private Ollama bridge for Qassimaha."""
from __future__ import annotations

import json
import mimetypes
import os
import re
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
HOST = "0.0.0.0"
PORT = int(os.environ.get("PORT", "8765"))
GEMINI_MODEL = "gemini-3.5-flash-lite"
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "").strip()
MAX_BODY = 26 * 1024 * 1024

SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "quantity": {"type": ["integer", "null"]},
                    "unit_price": {"type": ["number", "null"]},
                    "line_total": {"type": ["number", "null"]},
                },
                "required": ["name", "quantity", "unit_price", "line_total"],
            },
        },
        "tax_rate": {"type": ["number", "null"]},
        "tax_amount": {"type": ["number", "null"]},
        "discount_rate": {"type": ["number", "null"]},
        "discount_amount": {"type": ["number", "null"]},
        "delivery_amount": {"type": ["number", "null"]},
        "service_amount": {"type": ["number", "null"]},
        "printed_total": {"type": ["number", "null"]},
    },
    "required": ["items", "tax_rate", "tax_amount", "discount_rate", "discount_amount", "delivery_amount", "service_amount", "printed_total"],
}
GEMINI_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "items": {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
            "name": {"type": "STRING"},
            "quantity": {"type": "INTEGER", "nullable": True},
            "unit_price": {"type": "NUMBER", "nullable": True},
            "line_total": {"type": "NUMBER", "nullable": True},
        }, "required": ["name", "quantity", "unit_price", "line_total"]}},
        "tax_rate": {"type": "NUMBER", "nullable": True},
        "tax_amount": {"type": "NUMBER", "nullable": True},
        "discount_rate": {"type": "NUMBER", "nullable": True},
        "discount_amount": {"type": "NUMBER", "nullable": True},
        "delivery_amount": {"type": "NUMBER", "nullable": True},
        "service_amount": {"type": "NUMBER", "nullable": True},
        "printed_total": {"type": "NUMBER", "nullable": True},
    },
    "required": ["items", "tax_rate", "tax_amount", "discount_rate", "discount_amount", "delivery_amount", "service_amount", "printed_total"],
}

PROMPT = """اقرأ صورة فاتورة المطعم بصريًا وأخرج البيانات كـ JSON مطابق للمخطط.
اقرأ الجدول من عناوين الأعمدة نفسها؛ ميّز بدقة بين اسم الصنف، الكمية، سعر القطعة، وإجمالي السطر. لا تعتبر الإجمالي النهائي أو الصافي صنفًا. قد يكون ترتيب الأعمدة من اليمين لليسار. الأرقام قد تكون عربية أو إنجليزية.
لكل صنف أعد الاسم كما يظهر، والكمية الصحيحة، وسعر القطعة، وإجمالي السطر. إذا كان أحد الحقول غير واضح فأعد null ولا تخمّن. اجمع الأصناف المتكررة فقط إذا كان الاسم والسعر واضحين.
اقرأ نسبة الضريبة ومبلغها إن ظهرا، والخصم إن وجد: أعد نسبة الخصم في discount_rate أو مبلغ الخصم في discount_amount، واستخدم null للحقل غير الموجود. اقرأ مبلغ التوصيل والخدمة كلٌّ على حدة. أعد الإجمالي المطبوع للفاتورة إن أمكن. لا تخلط الإجمالي المطبوع بإجمالي سطر صنف.
العملة جنيه مصري إن كان الرمز ظاهرًا، وإلا لا تستنتج عملة. أعد JSON فقط."""


def number_or_none(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if result >= 0 else None


def normalize_receipt(data, model_name=GEMINI_MODEL):
    if not isinstance(data, dict):
        raise RuntimeError("النموذج لم يرجع بيانات فاتورة صالحة.")
    if isinstance(data.get("items"), list):
        pass
    else:
        raise RuntimeError("النموذج لم يجد جدول أصناف واضحًا.")
    items = []
    warnings = []
    for index, row in enumerate(data.get("items") or [], start=1):
        name = re.sub(r"\s+", " ", str(row.get("name") or "")).strip()
        qty_raw = row.get("quantity")
        qty = int(qty_raw) if isinstance(qty_raw, (int, float)) and not isinstance(qty_raw, bool) and qty_raw > 0 else None
        unit = number_or_none(row.get("unit_price"))
        line_total = number_or_none(row.get("line_total"))
        if not name or not qty or (unit is None and line_total is None):
            warnings.append(f"الصنف {index}: الاسم أو الكمية أو السعر غير واضح، راجعه من الصورة.")
            continue
        if unit is None:
            unit = round(line_total / qty, 2)
        expected = round(unit * qty, 2)
        if line_total is not None and abs(expected - line_total) > 0.05:
            warnings.append(f"{name}: إجمالي السطر المطبوع ({line_total:.2f}) لا يساوي الكمية × سعر القطعة ({expected:.2f}). راجع السطر.")
        items.append({"name": name, "qty": qty, "price": round(unit, 2), "line_total": line_total})

    tax_rate = number_or_none(data.get("tax_rate"))
    tax_amount = number_or_none(data.get("tax_amount"))
    discount_rate = number_or_none(data.get("discount_rate"))
    discount_amount = number_or_none(data.get("discount_amount"))
    delivery = number_or_none(data.get("delivery_amount")) or 0
    service = number_or_none(data.get("service_amount")) or 0
    printed_total = number_or_none(data.get("printed_total"))
    item_total = round(sum(item["qty"] * item["price"] for item in items), 2)
    if tax_rate is not None and tax_rate > 100:
        warnings.append("نسبة الضريبة المستخرجة أكبر من 100٪؛ لم نعتمدها.")
        tax_rate = None
    if discount_rate is not None and discount_rate > 100:
        warnings.append("نسبة الخصم المستخرجة أكبر من 100٪؛ لم نعتمدها.")
        discount_rate = None
    effective_discount = item_total * discount_rate / 100 if discount_rate is not None and discount_rate > 0 else (discount_amount or 0)
    if effective_discount > item_total:
        warnings.append("الخصم المستخرج أكبر من قيمة الأصناف؛ تم احتسابه بحد أقصى قيمة الأصناف.")
        effective_discount = item_total
    if printed_total is not None:
        taxable_total = max(0, item_total - effective_discount)
        effective_tax = tax_amount if tax_amount is not None else (taxable_total * tax_rate / 100 if tax_rate is not None else 0)
        calculated = round(taxable_total + effective_tax + delivery + service, 2)
        if abs(calculated - printed_total) > max(1.0, printed_total * 0.01):
            warnings.append(f"مجموع الأصناف والرسوم ({calculated:.2f}) مختلف عن الإجمالي المطبوع ({printed_total:.2f}). راجع الأصناف والضريبة والرسوم.")
    return {"items": items, "tax_rate": tax_rate, "tax_amount": tax_amount,
            "discount_rate": discount_rate, "discount_amount": discount_amount,
            "delivery": round(delivery, 2), "service": round(service, 2), "printed_total": printed_total,
            "warnings": warnings, "model": model_name}


def extract_receipt(image_b64: str, mime_type: str):
    if not GEMINI_API_KEY:
        raise RuntimeError("مفتاح Gemini غير مضبوط. أضف GEMINI_API_KEY في PowerShell ثم أعد تشغيل الخادم.")
    payload = {
            "contents": [{"parts": [{"text": PROMPT}, {"inline_data": {"mime_type": mime_type, "data": image_b64}}]}],
            "generationConfig": {"temperature": 0, "responseMimeType": "application/json", "responseSchema": GEMINI_SCHEMA},
    }
    last_error = None
    # Start with the cost-efficient Flash-Lite model built for document extraction.
    models = (GEMINI_MODEL, "gemini-3.1-flash-lite", "gemini-2.5-flash-lite")
    is_vercel = bool(os.environ.get("VERCEL"))
    for model_name in models:
        for attempt in range(1 if is_vercel else 2):
            request = urllib.request.Request(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent",
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY}, method="POST")
            try:
                with urllib.request.urlopen(request, timeout=11 if is_vercel else 40) as response:
                    result = json.loads(response.read().decode("utf-8"))
                data = json.loads(result["candidates"][0]["content"]["parts"][0]["text"])
                return normalize_receipt(data, model_name)
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode("utf-8", errors="replace")[:500]
                last_error = RuntimeError(f"Gemini أعاد خطأ {exc.code}: {detail}")
                if exc.code not in (408, 429, 500, 502, 503, 504):
                    raise last_error from exc
            except (urllib.error.URLError, TimeoutError) as exc:
                reason = getattr(exc, "reason", exc)
                raise RuntimeError(f"تعذر الاتصال بخدمة Gemini. تحقق من الإنترنت أو إعدادات الشبكة. التفاصيل: {reason}") from exc
            except (TypeError, json.JSONDecodeError, KeyError, IndexError) as exc:
                raise RuntimeError("Gemini لم يرجع بيانات JSON صالحة. جرّب صورة أوضح.") from exc
            if attempt == 0 and not is_vercel:
                time.sleep(1.5)
    raise RuntimeError(f"لم يستجب أيٌّ من نماذج Gemini الأربعة. جرّب مرة أخرى بعد دقيقة. آخر خطأ: {last_error}")


class Handler(BaseHTTPRequestHandler):
    server_version = "QassimahaLocal/1.0"

    def send_json(self, status, value):
        body = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/health":
            self.send_json(200, {"provider": "Gemini", "model": GEMINI_MODEL, "configured": bool(GEMINI_API_KEY)})
            return

        files = {"/": "index.html", "/index.html": "index.html", "/app.js": "app.js", "/style.css": "style.css", "/README_AR.md": "README_AR.md"}
        filename = files.get(path)
        if not filename:
            self.send_error(404)
            return
        target = ROOT / filename
        if not target.is_file():
            self.send_error(404)
            return
        body = target.read_bytes()
        content_type = "text/markdown" if filename.endswith(".md") else mimetypes.guess_type(filename)[0] or "application/octet-stream"
        if content_type.startswith("text/") or "javascript" in content_type:
            content_type += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if urlparse(self.path).path != "/api/extract":
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > MAX_BODY:
                self.send_json(413, {"error": "حجم الصورة كبير جدًا. اختار صورة أصغر من 18 ميجابايت."})
                return
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            image = str(body.get("image") or "")
            mime_type = str(body.get("mime_type") or "image/jpeg")
            if mime_type not in {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"}:
                self.send_json(400, {"error": "صيغة الصورة غير مدعومة."})
                return
            if not image or len(image) > MAX_BODY * 2:
                self.send_json(400, {"error": "الصورة غير موجودة أو حجمها كبير جدًا."})
                return
            self.send_json(200, extract_receipt(image, mime_type))
        except RuntimeError as exc:
            self.send_json(503, {"error": str(exc)})
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
            self.send_json(400, {"error": "تعذر قراءة الطلب. جرّب رفع الصورة مرة أخرى."})
        except Exception as exc:
            self.send_json(500, {"error": f"حدث خطأ محلي أثناء التحليل: {exc}"})

    def log_message(self, fmt, *args):
        print(f"[{self.log_date_time_string()}] {self.address_string()} {fmt % args}")


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"فاتورتنا يستمع على المنفذ {PORT}")
    print(f"المزود: Gemini {GEMINI_MODEL}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nتم إيقاف قسّمها.")
    finally:
        server.server_close()
