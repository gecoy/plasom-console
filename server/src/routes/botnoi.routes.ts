import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authRequired } from "../middleware/auth";
import {
  getBotnoiBots,
  getProjectBotnoiEventUrl,
  handleBotnoiEvent,
  saveProjectBotnoiToken,
  sendBotnoiProjectReply,
} from "../controllers/botnoi.controller";

export const botnoiRouter = Router();

const botnoiEventLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
});

const botnoiApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

botnoiRouter.post("/events", botnoiEventLimiter, handleBotnoiEvent);
botnoiRouter.get("/bots", authRequired, botnoiApiLimiter, getBotnoiBots);
botnoiRouter.get(
  "/projects/:projectId/event-url",
  authRequired,
  botnoiApiLimiter,
  getProjectBotnoiEventUrl
);
botnoiRouter.put(
  "/projects/:projectId/provider-token",
  authRequired,
  botnoiApiLimiter,
  saveProjectBotnoiToken
);
botnoiRouter.post(
  "/projects/:projectId/reply",
  authRequired,
  botnoiApiLimiter,
  sendBotnoiProjectReply
);

export default botnoiRouter;
