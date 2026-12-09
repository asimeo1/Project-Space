import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { SAFE_REQUEST_ID_RE } from "@retro-social/db";

export interface RequestWithId extends Request {
  requestId?: string;
}

export class RequestIdMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.header("x-request-id")?.trim();
    const requestId = incoming && SAFE_REQUEST_ID_RE.test(incoming) ? incoming : randomUUID();
    res.setHeader("x-request-id", requestId);
    (req as RequestWithId).requestId = requestId;
    next();
  }
}
