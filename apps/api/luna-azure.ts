import { z } from "zod";
import { model, outputLimit, reasoningEffort, type Dispatch } from "./luna-provider";

export const azureModel = "gpt-6-luna";
export const apiVersion = "2025-04-01-preview";
const chat = z.object({
  object: z.literal("chat.completion"),
  model: z.enum([azureModel, "gpt-6-luna-2026-09-22"]),
  error: z.null().optional(),
  store: z.literal(false).optional(),
  service_tier: z.literal("default").nullish(),
  choices: z.tuple([
    z.object({
      index: z.literal(0),
      finish_reason: z.literal("stop"),
      message: z.object({
        role: z.literal("assistant"),
        content: z.string().min(1).max(24000),
        refusal: z.null().optional(),
        tool_calls: z.never().optional(),
        function_call: z.never().optional(),
      }),
    }),
  ]),
  usage: z.object({
    prompt_tokens: z.int().positive(),
    completion_tokens: z.int().positive().max(outputLimit),
    total_tokens: z.int().positive(),
  }),
});
export function decodeChat(raw: unknown) {
  const { choices, usage } = chat.parse(raw);
  return {
    json: choices[0].message.content,
    input: usage.prompt_tokens,
    output: usage.completion_tokens,
    total: usage.total_tokens,
  };
}

// Private server pins only. Never accept an endpoint or headers from an app.
export function azureDispatch(
  pins: { account: string; resource: string; deployment: string },
  token: string,
  transport: typeof fetch,
  explicitCache = false,
): Dispatch {
  const { deployment } = pins;
  const url = `https://gateway.ai.cloudflare.com/v1/${pins.account}/kaimemo/azure-openai/${pins.resource}/${deployment}/chat/completions?api-version=${apiVersion}`;
  return async (id, request, { signal, gateway }) => {
    if (
      id !== model ||
      gateway.id !== "kaimemo" ||
      !gateway.skipCache ||
      gateway.collectLog !== false
    )
      throw Error("gateway");
    const part = request.input[0].content[0];
    const content =
      part.type === "input_image"
        ? { type: "image_url", image_url: { url: part.image_url, detail: "high" } }
        : { type: "text", text: part.text };
    const { name, strict, schema } = request.text.format;
    return transport(url, {
      method: "POST",
      redirect: "manual",
      signal,
      headers: {
        "content-type": "application/json",
        "cf-aig-authorization": `Bearer ${token}`,
        "cf-aig-byok-alias": "default",
        "cf-aig-no-wholesale": "true",
        "cf-aig-collect-log": "false",
        "cf-aig-skip-cache": "true",
        "cf-aig-max-attempts": "1",
      },
      body: JSON.stringify({
        // Gateway model policies also inspect the JSON body.
        model: deployment,
        ...(explicitCache ? { prompt_cache_options: { mode: "explicit" } } : {}),
        messages: [
          { role: "developer", content: request.instructions },
          { role: "user", content: [content] },
        ],
        response_format: { type: "json_schema", json_schema: { name, strict, schema } },
        reasoning_effort: reasoningEffort,
        max_completion_tokens: outputLimit,
        stream: false,
        store: false,
      }),
    });
  };
}
