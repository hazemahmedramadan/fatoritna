# تشغيل فاتورتنا مع Gemini API

## الإعداد الأول

1. من [Google AI Studio](https://aistudio.google.com/app/apikey) أنشئ مفتاح Gemini API.
2. افتح PowerShell في مجلد المشروع وأضف المفتاح للجلسة الحالية:

   ```powershell
   $env:GEMINI_API_KEY = "ضع_مفتاحك_هنا"
   py local_server.py
   ```

3. افتح `http://127.0.0.1:8765` وارفع الفاتورة.

الخادم يبدأ بـ`gemini-3.5-flash-lite` المناسب لاستخراج المستندات والـJSON، ثم يجرب `gemini-3.1-flash-lite` وبعده `gemini-2.5-flash-lite` عند الضغط أو عدم الاستجابة. يعيد المحاولة مرة لكل نموذج قبل الانتقال للتالي. المفتاح يبقى في الخادم ولا يظهر في كود المتصفح. فاتورتنا يستخدم Gemini وحده.

Gemini API له حدود مجانية تختلف حسب النموذج والحساب وقد تتغير. راجع [التسعير والحدود](https://ai.google.dev/gemini-api/docs/pricing) في AI Studio. صورة الفاتورة تُرسل إلى Google لمعالجتها؛ راجع سياسة بيانات الخطة قبل رفع فواتير تحتوي معلومات خاصة.

كل قراءة تحتاج مراجعة: سيعرض الموقع تحذيرات عندما لا تتطابق أسعار القطعة والكمية مع إجمالي السطر أو الإجمالي المطبوع.

## نشر الموقع على Vercel

المشروع يتضمن `vercel.json` ووظيفة `api/extract.py` لتشغيل الواجهة وGemini كوظيفة Vercel. في Vercel اختر **Add New → Project**، استورد مستودع GitHub الخاص، أضف `GEMINI_API_KEY` في **Environment Variables**، ثم اضغط **Deploy**. الخطة Hobby مجانية ضمن حدودها، لكن Gemini له حصة مجانية وحدود منفصلة. طلب الصورة للوظيفة محدود بـ4.5 ميجابايت؛ استخدم صورًا مضغوطة. راجع [حدود وظائف Vercel](https://vercel.com/docs/functions/limitations) و[خطة Hobby](https://vercel.com/docs/plans/hobby).
