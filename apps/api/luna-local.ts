// Imported only by the loopback Worker. Exercise the same encoded Responses request.
import { interpret } from "@kaimemo/domain";
import { model } from "./luna-provider";
import { lunaRoutes } from "./luna";
export const localLuna = lunaRoutes((env) =>
  !env.AI &&
  env.LOCAL_TEST_JWK &&
  env.GOOGLE_CLIENT_ID === "local-test" &&
  env.AI_PROVIDER === "synthetic"
    ? {
        gateway: "local-simulation",
        text: 32000,
        image: 64000,
        async dispatch(id, req, options) {
          if (
            id !== model ||
            options.gateway.id !== "local-simulation" ||
            options.gateway.collectLog !== false ||
            !options.gateway.skipCache ||
            req.reasoning.effort !== "medium" ||
            req.store !== false ||
            !req.text.format.strict
          )
            throw Error("unexpected gateway");
          const content = req.input[0].content[0];
          if (content.type === "input_text" && content.text === JSON.stringify(["合計999999円"]))
            return new Response(null, { status: 429 });
          const result =
            req.text.format.name === "receipt_regions"
              ? {
                  count: 3,
                  uncertain: false,
                  boxes: [0, 296, 592].map((x) => ({
                    tl: { x: x + 144, y: 16 },
                    tr: { x: x + 381, y: 106 },
                    br: { x: x + 265, y: 984 },
                    bl: { x: x + 28, y: 894 },
                  })),
                }
              : req.text.format.name === "flyer"
                ? {
                    products: [
                      {
                        name: "ヨーグルト",
                        shop: "みどりマート",
                        maker: "北の牧場",
                        size: 350,
                        unit: "g",
                        count: 1,
                        yen: 148,
                        tax: "税込",
                        start: "",
                        end: "",
                        terms: "条件なし",
                        weekday: "毎日",
                      },
                    ],
                  }
                : interpret(
                    content.type === "input_text"
                      ? JSON.parse(content.text ?? "")
                      : [
                          "みどりマート",
                          "2026/12/26 16:32",
                          "牛乳500ml2個400円",
                          "値引20円",
                          "内税8%",
                          "洗剤1個200円",
                          "外税10%",
                          "合計600円",
                        ],
                  );
          return Response.json({
            model: "gpt-6-luna",
            store: false,
            service_tier: "default",
            tools: [],
            status: "completed",
            error: null,
            incomplete_details: null,
            usage: { input_tokens: 500, output_tokens: 200, total_tokens: 700 },
            output: [
              {
                type: "message",
                role: "assistant",
                status: "completed",
                content: [{ type: "output_text", text: JSON.stringify(result) }],
              },
            ],
          });
        },
      }
    : undefined,
);
