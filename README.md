# اگزکت

بازی ورق اگزکت به صورت میز چندنفره، با چت همان میز. نسخه اول برای بازی ۴ نفره آماده شده و جدول تعداد بازیکن در موتور کامل است.

## اجرا

در PowerShell:

```powershell
.\start.ps1
```

بعد این آدرس را باز کنید:

- صفحه بازی: http://localhost:5173
- سرور: http://localhost:3001

در صفحه اول نام را بنویسید و میز بسازید. تعداد نفرات ۳ تا ۸، ۱۰، ۱۲ یا ۱۳ است. برای تست تکی، میز بسازید و «پر کردن با ربات» را بزنید.

## تست قوانین

```powershell
$env:PATH = "$PWD\.tools\node-v26.15.1-win-x64;$env:PATH"
npm test
npm run simulate
```

## انتشار روی Render

1. یک مخزن GitHub بسازید و این پروژه را آنجا بگذارید.
2. در [Render](https://render.com) با GitHub وارد شوید.
3. New → Web Service → همان مخزن را انتخاب کنید.
4. Plan را Free بگذارید.
5. Build Command: `npm install && npm run build`
6. Start Command: `npm start`
7. بعد از ساخت، لینک `https://....onrender.com` را برای بقیه بفرستید.

## تلگرام

1. در تلگرام `@BotFather` را باز کنید و `/newbot` بفرستید.
2. توکن را در فایل `.env` یا متغیر `BOT_TOKEN` روی سرور بگذارید. توکن را در گیت نگذارید.
3. `/newapp` بفرستید، ربات را انتخاب کنید، و آدرس مینی‌اپ را بگذارید:
   `https://exact-production-62dbd379.up.railway.app`
4. نام کوتاه مینی‌اپ را `play` بگذارید.
5. با `/setdomain` دامنه را بدون `https://` ثبت کنید:
   `exact-production-62dbd379.up.railway.app`
6. سرور را با `BOT_TOKEN` اجرا کنید. ربات دکمه «بازی» را می‌سازد و مینی‌اپ را باز می‌کند.

لینک دعوت میز بعد از وصل شدن ربات این شکلی می‌شود:

`https://t.me/نام‌ربات/play?startapp=کد‌میز`
