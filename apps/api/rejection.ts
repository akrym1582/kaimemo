import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { errors } from "jose";
import { ZodError } from "zod";
import type { Api } from "./identity";
export const reject: ErrorHandler<Api> = (e, c) =>
  c.json(
    { error: "request rejected" },
    e instanceof HTTPException
      ? e.status
      : e instanceof errors.JOSEError
        ? 401
        : e instanceof ZodError || e instanceof SyntaxError
          ? 400
          : 503,
  );
