import http from "node:http";
import { WebSocketServer } from "ws";
import { deliverDueReminders, ensureSchema, heartbeatAllWorlds, setSetting } from "@cp/core";
import { handleBrowser } from "./browser";
import { connectedDevices, deliverToDevices, handleDevice } from "./device";
import { handleDeviceLive, liveEngine } from "./live";
import { handleAgentApi } from "./agentApi";
import { allFirmware, firmwareFile } from "./firmware";
import { handleActivate, handleOta } from "./ota";
import { sttAvailable } from "./stt";
import { ttsAvailable } from "./tts";

const PORT = Number(process.env.PORT || 8787);

const readBody = (req: http.IncomingMessage) =>
  new Promise<string>((resolve) => {
    let s = "";
    req.on("data", (c) => (s += c));
    req.on("end", () => resolve(s));
  });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  res.setHeader("Access-Control-Allow-Origin", "*");
  try {
    if (url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, stt: sttAvailable(), tts: ttsAvailable(), llm: !!process.env.ANTHROPIC_API_KEY }));
    }
    if (url.pathname.startsWith("/firmware/") && req.method === "GET") {
      const file = firmwareFile(url.pathname.slice("/firmware/".length));
      if (!file) {
        res.writeHead(404);
        return res.end("not found");
      }
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": file.length });
      return res.end(file);
    }
    if (url.pathname.replace(/\/$/, "") === "/xiaozhi/ota/activate" && req.method === "POST") {
      await readBody(req);
      return await handleActivate(req, res);
    }
    if (url.pathname.replace(/\/$/, "") === "/xiaozhi/ota" && (req.method === "POST" || req.method === "GET")) {
      const body = req.method === "POST" ? await readBody(req) : "";
      return await handleOta(req, res, body);
    }
    if (url.pathname.startsWith("/internal/")) {
      return await handleAgentApi(req, res, url, req.method === "POST" ? await readBody(req) : "");
    }
    res.writeHead(404);
    res.end("not found");
  } catch (e) {
    console.error(e);
    res.writeHead(500);
    res.end("error");
  }
});

const wssBrowser = new WebSocketServer({ noServer: true });
const wssDevice = new WebSocketServer({ noServer: true });
wssBrowser.on("connection", (ws) => handleBrowser(ws));
// VOICE_ENGINE=gpt-live のときは、聞きながら話す音声モデルにつなぐ（試し用）
wssDevice.on("connection", (ws, req) => (liveEngine() ? handleDeviceLive(ws, req) : handleDevice(ws, req)));

server.on("upgrade", (req, socket, head) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname.replace(/\/$/, "");
  if (path === "/browser") {
    wssBrowser.handleUpgrade(req, socket, head, (ws) => wssBrowser.emit("connection", ws, req));
  } else if (path === "/xiaozhi/v1") {
    wssDevice.handleUpgrade(req, socket, head, (ws) => wssDevice.emit("connection", ws, req));
  } else {
    socket.destroy();
  }
});

ensureSchema()
  .then(() => {
    server.listen(PORT, () => console.log(`voice server :${PORT} stt=${sttAvailable()} tts=${ttsAvailable()}`));
    // 話しかけられていない間も、30分ごとにキャラを起こす（heartbeat）
    const tick = () => heartbeatAllWorlds().catch((e) => console.error("heartbeatAllWorlds", e));
    setTimeout(tick, 10000);
    setInterval(tick, 30 * 60 * 1000);
    // 頼まれた時刻になった「知らせて」を、1分ごとに確かめて届ける
    setInterval(() => deliverDueReminders().catch((e) => console.error("deliverDueReminders", e)), 60 * 1000);
    // ハルからの話しかけ・頼まれた知らせを、つながっている本体に声で届ける。本体への指示（更新）も送る
    setInterval(() => deliverToDevices().catch((e) => console.error("deliverToDevices", e)), 5 * 1000);
    // 配っている最新のファームを、web から見えるように設定に書く
    // ボードごとの版を { ボード: 版 } で持つ
    const fws = allFirmware();
    setSetting("firmwareLatest", Object.fromEntries(fws.map((f) => [f.board, f.version]))).catch((e) =>
      console.error("firmwareLatest", e),
    );
    console.log(`devices connected: ${connectedDevices.size}, firmware: ${fws.map((f) => `${f.board}@${f.version}`).join(", ") || "none"}`);
  })
  .catch((e) => {
    console.error("DB の準備に失敗", e);
    process.exit(1);
  });
