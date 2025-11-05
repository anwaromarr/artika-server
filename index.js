// server/index.js
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const admin = require('firebase-admin');

const app = express();
app.use(cors());
app.use(express.json());

// 1) إعداد Firebase Admin
const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || './serviceAccountKey.json';
admin.initializeApp({
  credential: admin.credential.cert(require(serviceAccountPath)),
});
const messaging = admin.messaging();

// تخزين مؤقت للتوكنات (لاحقاً ممكن نخليها Firestore)
const userTokens = new Map();

function purgeInvalidTokens(uid, responses, tokens) {
  const invalid = new Set([
    'messaging/invalid-registration-token',
    'messaging/registration-token-not-registered',
  ]);
  responses.forEach((r, i) => {
    if (!r.success && r.error && invalid.has(r.error.code)) {
      const bad = tokens[i];
      const set = userTokens.get(uid);
      if (set) {
        set.delete(bad);
        if (set.size === 0) userTokens.delete(uid);
      }
      console.log(`🧹 Removed invalid token for ${uid}:`, bad);
    }
  });
}

// ============== REST APIs ==============

// فحص السيرفر
app.get('/', (_, res) => res.send('✅ Artika FCM Server is running'));

// تسجيل التوكن
app.post('/register-token', (req, res) => {
  const { uid, token } = req.body;
  if (!uid || !token)
    return res.status(400).json({ ok: false, error: 'uid and token are required' });

  const set = userTokens.get(uid) || new Set();
  set.add(token);
  userTokens.set(uid, set);

  console.log(`✅ Registered token for ${uid}: ${token}`);
  res.json({ ok: true, tokensCount: set.size });
});

// إرسال لتوكن واحد (اختياري)
app.post('/send-to-token', async (req, res) => {
  try {
    const { token, title, body, data, link } = req.body;
    if (!token || !title || !body)
      return res.status(400).json({ ok: false, error: 'token, title, body are required' });
console.log("token is",token)
console.log("uid is",uid)
    const message = {
      token,
      notification: { title, body },
      data: data || {},
      webpush: { fcmOptions: link ? { link } : undefined },
      apns: { payload: { aps: { sound: 'default' } } },
      android: { priority: 'high', notification: { defaultSound: true } },
    };

    const id = await messaging.send(message);
    console.log(`📨 Sent notification to single token: ${id}`);
    res.json({ ok: true, messageId: id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// إرسال لمستخدم (عدة أجهزة)
app.post('/send-to-user', async (req, res) => {
  try {
    const { uid, title, body, data, link } = req.body;
    if (!uid || !title || !body)
      return res.status(400).json({ ok: false, error: 'uid, title, body are required' });

    const tokensSet = userTokens.get(uid);
    if (!tokensSet || tokensSet.size === 0)
      return res.status(404).json({ ok: false, error: 'No tokens for this uid' });

    const tokens = [...tokensSet];
    const result = await messaging.sendEachForMulticast({
      tokens,
      notification: { title, body },
      data: data || {},
      webpush: { fcmOptions: link ? { link } : undefined },
      apns: { payload: { aps: { sound: 'default' } } },
      android: { priority: 'high', notification: { defaultSound: true } },
    });

    purgeInvalidTokens(uid, result.responses, tokens);

    console.log(`📩 Notification sent to ${uid}: ${result.successCount} success, ${result.failureCount} failed`);
    res.json({
      ok: true,
      successCount: result.successCount,
      failureCount: result.failureCount,
    });
  } catch (err) {
    console.error("❌ Error sending notification:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 🧪 مسار اختبار سريع لإرسال إشعار إلى مستخدم معين
app.get('/test-notify/:uid', async (req, res) => {
  const { uid } = req.params;
  const tokensSet = userTokens.get(uid);
  if (!tokensSet || tokensSet.size === 0)
    return res.status(404).json({ ok: false, msg: `No tokens for ${uid}` });

  try {
    const result = await messaging.sendEachForMulticast({
      tokens: [...tokensSet],
      notification: {
        title: '🚀 إشعار تجريبي',
        body: `مرحباً ${uid}! هذا اختبار من سيرفر Artika`,
      },
    });
    res.json({ ok: true, result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: err.message });
  }
});
// 🔹 اختبار بسيط للإشعارات من المتصفح
app.get('/test-notify/:uid', async (req, res) => {
  const { uid } = req.params;
  const tokensSet = userTokens.get(uid);
  if (!tokensSet || tokensSet.size === 0)
    return res.status(404).json({ ok: false, error: 'No tokens found for this user' });

  const tokens = [...tokensSet];
  const message = {
    notification: {
      title: "🚀 إشعار تجريبي",
      body: `مرحباً ${uid}! هذا اختبار من سيرفر Artika`,
    },
    tokens,
  };

  try {
    const result = await messaging.sendEachForMulticast(message);
    res.json({ ok: true, result });
  } catch (err) {
    console.error("❌ خطأ أثناء الإرسال:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

const port = process.env.PORT || 8080;
app.listen(port, () => console.log(`✅ FCM server listening on http://localhost:${port}`));
