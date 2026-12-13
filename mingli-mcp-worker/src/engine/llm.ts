export type LlmProvider = "gemini" | "openai" | "anthropic";

export interface LlmConfigInput {
  provider?: LlmProvider;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  inviteCode?: string;
}

export interface WorkerEnv {
  INVITE_CODE?: string; // 逗号分隔支持多个亲友体验码，如 "family888,friend2027"
  GEMINI_API_KEY?: string; // 站长在 Cloudflare 环境变量配置的免费 Gemini Key（供亲友码使用）
  SERVER_LLM_PROVIDER?: LlmProvider;
  SERVER_LLM_API_KEY?: string;
  SERVER_LLM_BASE_URL?: string;
  SERVER_LLM_MODEL?: string;
}

function resolveCredentials(cfg: LlmConfigInput, env: WorkerEnv): {
  provider: LlmProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
} {
  // 1. User supplied their own API Key (BYOK)
  if (cfg.apiKey && cfg.apiKey.trim().length > 5) {
    const provider = cfg.provider ?? "gemini";
    const defaultModel =
      provider === "gemini"
        ? "gemini-3.5-flash-lite"
        : provider === "anthropic"
        ? "claude-3-7-sonnet-latest"
        : "deepseek-chat";
    const defaultBase =
      provider === "gemini"
        ? "https://generativelanguage.googleapis.com/v1beta"
        : provider === "anthropic"
        ? "https://api.anthropic.com/v1"
        : "https://api.deepseek.com/v1";
    return {
      provider,
      apiKey: cfg.apiKey.trim(),
      baseUrl: (cfg.baseUrl?.trim() || defaultBase).replace(/\/+$/, ""),
      model: cfg.model?.trim() || defaultModel,
    };
  }

  // 2. Invite Code check (亲友免 Key 口令)
  if (cfg.inviteCode && cfg.inviteCode.trim()) {
    const validCodes = (env.INVITE_CODE ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (validCodes.length === 0) {
      throw new Error("站长尚未在 Cloudflare 后台配置 INVITE_CODE 亲友体验码环境变量。");
    }
    if (!validCodes.includes(cfg.inviteCode.trim())) {
      throw new Error("亲友体验码不正确，请核对或切换为填写自己的大模型 API Key。");
    }
    const serverKey = (env.GEMINI_API_KEY || env.SERVER_LLM_API_KEY || "").trim();
    if (!serverKey) {
      throw new Error("体验码验证通过，但站长尚未在 Cloudflare 后台配置 GEMINI_API_KEY（或 SERVER_LLM_API_KEY）。");
    }
    const provider = env.SERVER_LLM_PROVIDER ?? "gemini";
    const defaultBase =
      provider === "gemini"
        ? "https://generativelanguage.googleapis.com/v1beta"
        : provider === "anthropic"
        ? "https://api.anthropic.com/v1"
        : "https://api.deepseek.com/v1";
    const defaultModel =
      provider === "gemini" ? "gemini-3.5-flash-lite" : "deepseek-chat";
    return {
      provider,
      apiKey: serverKey,
      baseUrl: (env.SERVER_LLM_BASE_URL?.trim() || defaultBase).replace(/\/+$/, ""),
      model: env.SERVER_LLM_MODEL?.trim() || defaultModel,
    };
  }

  throw new Error("请先在右上角填入你的大模型 API Key，或输入亲友体验码后再发起 AI 深度对话。");
}

export interface LlmCallOptions {
  temperature?: number;
  maxTokens?: number;
}

export async function callLlmCompletion(
  systemPrompt: string,
  messages: { role: "user" | "assistant"; content: string }[],
  cfg: LlmConfigInput,
  env: WorkerEnv,
  options?: LlmCallOptions
): Promise<{ answer: string; modelUsed: string }> {
  const cred = resolveCredentials(cfg, env);
  const temperature = options?.temperature ?? 0.65;
  const maxTokens = options?.maxTokens ?? 2200;

  if (cred.provider === "gemini") {
    const url = `${cred.baseUrl}/models/${encodeURIComponent(cred.model)}:generateContent?key=${encodeURIComponent(
      cred.apiKey
    )}`;
    const contents = messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature, maxOutputTokens: maxTokens },
      }),
    });
    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(`Gemini API 调用失败 (${resp.status})：${errTxt.slice(0, 220)}`);
    }
    const data = (await resp.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text =
      data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ||
      "模型未返回有效文本。";
    return { answer: text, modelUsed: cred.model };
  }

  if (cred.provider === "anthropic") {
    const resp = await fetch(`${cred.baseUrl}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": cred.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: cred.model,
        max_tokens: maxTokens,
        temperature,
        system: systemPrompt,
        messages,
      }),
    });
    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(`Claude API 调用失败 (${resp.status})：${errTxt.slice(0, 220)}`);
    }
    const data = (await resp.json()) as { content?: { text?: string }[] };
    const text = data.content?.map((c) => c.text ?? "").join("") || "模型未返回有效文本。";
    return { answer: text, modelUsed: cred.model };
  }

  // OpenAI-compatible (DeepSeek / OpenAI / SiliconFlow / OpenRouter / Qwen / Kimi)
  const resp = await fetch(`${cred.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cred.apiKey}`,
    },
    body: JSON.stringify({
      model: cred.model,
      temperature,
      max_tokens: maxTokens,
      messages: [{ role: "system", content: systemPrompt }, ...messages],
    }),
  });
  if (!resp.ok) {
    const errTxt = await resp.text();
    throw new Error(`模型 API 调用失败 (${resp.status})：${errTxt.slice(0, 220)}`);
  }
  const data = (await resp.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = data.choices?.[0]?.message?.content || "模型未返回有效文本。";
  return { answer: text, modelUsed: cred.model };
}
