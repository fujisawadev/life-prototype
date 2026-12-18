import { DurableObject } from "cloudflare:workers";

const services = {
  web: { port: 3000, health: "/favicon.ico", instance: "basic", inactivityMs: 5 * 60_000 },
  voice: { port: 8787, health: "/health", instance: "lite", inactivityMs: 10 * 60_000 },
};

const containerVariables = [
  "DATABASE_URL", "PGSSL", "ANTHROPIC_API_KEY", "SONIOX_API_KEY", "SONIOX_MODEL",
  "SONIOX_TTS_MODEL", "TTS_CONCURRENCY", "DEVICE_TOKEN", "SESSION_SECRET",
  // 声（ElevenLabs・Fish）と、暮らし・町のスイッチ（2026-12-18、個人の試作と同じ動きにする）
  "ELEVENLABS_API_KEY", "ELEVENLABS_TTS_MODEL", "FISH_API_KEY",
  "SOTTO_ROOM", "SOTTO_TOWN", "SOTTO_DRIVES", "SOTTO_CONCERNS", "SOTTO_REPLY_MODEL",
];

function serviceFor(url) {
  const path = url.pathname.replace(/\/$/, "");
  return path === "/browser" || path === "/health" || path === "/xiaozhi" || path.startsWith("/xiaozhi/") || path.startsWith("/firmware/")
    ? "voice"
    : "web";
}

export class SottoContainer extends DurableObject {
  starting;

  async fetch(request) {
    const origin = new URL(request.url);
    const name = serviceFor(origin);
    if (!this.env.DATABASE_URL || !this.env.SESSION_SECRET || (name === "web" && !this.env.TEAM_PASSCODE)) {
      return new Response("必要なサーバー設定が不足しています。", { status: 503 });
    }
    const container = this.ctx.container;
    const service = services[name];
    this.starting ??= this.start(container, name, origin).finally(() => {
      this.starting = undefined;
    });
    try {
      await this.starting;
    } catch (error) {
      console.error("コンテナを起動できませんでした", name, error);
      return new Response("検証用サーバーを起動できませんでした。", { status: 503 });
    }

    const target = new URL(origin);
    target.protocol = "http:";
    target.host = "container";
    const forwarded = new Request(target, request);
    forwarded.headers.delete("host");
    forwarded.headers.set("x-forwarded-host", origin.host);
    forwarded.headers.set("x-forwarded-proto", origin.protocol.slice(0, -1));
    return container.getTcpPort(service.port).fetch(forwarded);
  }

  async start(container, name, origin) {
    const service = services[name];
    const image = container.images[name];
    if (container.running) {
      // 常駐中も、自動デプロイでイメージが変わったら新しいイメージで起動する。
      const runningImage = (await container.inspect())?.image;
      if (runningImage && runningImage !== image) await container.destroy();
    }
    if (!container.running) {
      const env = Object.fromEntries(
        containerVariables
          .map((key) => [key, this.env[key]])
          .filter(([, value]) => typeof value === "string" && value !== ""),
      );
      if (name === "web") {
        env.TEAM_PASSCODE = this.env.TEAM_PASSCODE;
        const voiceUrl = new URL("/browser", origin);
        voiceUrl.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
        env.VOICE_WS_URL = this.env.VOICE_WS_URL || voiceUrl.href;
      }
      container.start({
        image,
        instance: service.instance,
        enableInternet: true,
        env,
      });
    }

    await container.setInactivityTimeout(service.inactivityMs);
    const port = container.getTcpPort(service.port);
    const deadline = Date.now() + 20_000;
    do {
      try {
        const response = await port.fetch("http://container" + service.health, {
          signal: AbortSignal.timeout(1000),
        });
        await response.body?.cancel();
        if (response.ok) return;
      } catch {
        // 起動中はポートへの接続が失敗するため、期限まで待つ。
      }
      await scheduler.wait(200);
    } while (Date.now() < deadline);
    throw new Error("ヘルスチェックが時間内に成功しませんでした。");
  }
}

export default {
  fetch(request, env) {
    return env.SOTTO.getByName(serviceFor(new URL(request.url))).fetch(request);
  },

  async scheduled(_event, env) {
    // アクセスがない間も voice を動かし続け、停止していれば再起動する。
    const response = await env.SOTTO.getByName("voice").fetch("https://sotto.internal/health");
    await response.body?.cancel();
    if (!response.ok) throw new Error("音声コンテナの稼働確認に失敗しました（" + response.status + "）");
  },
};
